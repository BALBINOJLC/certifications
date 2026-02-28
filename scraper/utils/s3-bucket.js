const path = require('path')
const {
	S3Client,
	PutObjectCommand,
	ListObjectsV2Command,
	DeleteObjectCommand,
	DeleteObjectsCommand,
	GetObjectCommand,
} = require('@aws-sdk/client-s3')

function createS3BucketInstance({
	AWS_ACCESSKEY,
	AWS_SECRET_ACCESS_KEY,
	AWS_BUCKET_REGION,
	AWS_BUCKET_BASE_PATH = '/',
	AWS_BUCKET_NAME,
}) {
	const client = new S3Client({
		credentials: {
			accessKeyId: AWS_ACCESSKEY,
			secretAccessKey: AWS_SECRET_ACCESS_KEY,
		},
		region: AWS_BUCKET_REGION,
	})

	const S3Bucket = {}

	function preparePath(bucketPath) {
		return `${AWS_BUCKET_BASE_PATH}/${bucketPath}`
			.split(path.sep)
			.join('/')
			.replace(/\/+/g, '/')
			.replace(/^\/+/g, '')
			.trim()
	}

	S3Bucket.upload = async (buffer, bucketPath, ContentType) => {
		const command = new PutObjectCommand({
			Bucket: AWS_BUCKET_NAME,
			Key: preparePath(bucketPath),
			Body: buffer,
			ContentType,
		})
		return await client.send(command)
	}

	S3Bucket.delete = async (bucketPath) => {
		if (typeof bucketPath === 'string') {
			//delete único
			let command = new DeleteObjectCommand({
				Bucket: AWS_BUCKET_NAME,
				Key: preparePath(bucketPath),
			})
			return await client.send(command)
		}

		if (Array.isArray(bucketPath) && bucketPath.length) {
			//delete múltiple
			let Objects = bucketPath.map((_bucketPath) => ({
				Key: preparePath(_bucketPath),
			}))

			let command = new DeleteObjectsCommand({
				Bucket: AWS_BUCKET_NAME,
				Delete: { Objects },
			})
			return await client.send(command)
		}
	}

	S3Bucket.emptyDir = async (bucketPath) => {
		if (!bucketPath || bucketPath == '/' || bucketPath == path.sep) return

		let listedObjects

		do {
			listedObjects = await S3Bucket.listObjects(bucketPath)
			if (!listedObjects.Contents?.length) return

			const deleteCommand = new DeleteObjectsCommand({
				Bucket: AWS_BUCKET_NAME,
				Delete: {
					Objects: listedObjects.Contents.map((obj) => {
						return {
							Key: obj.Key,
						}
					}),
				},
			})
			await client.send(deleteCommand)
		} while (listedObjects?.IsTruncated)
	}

	S3Bucket.listObjects = async (prefix, params = {}) => {
		const listCommand = new ListObjectsV2Command({
			Bucket: AWS_BUCKET_NAME,
			Prefix: preparePath(prefix),
			...params,
		})
		return await client.send(listCommand)
	}

	S3Bucket.listObjectsKeysRecursively = async (prefix, callback) => {
		let listedObjects
		let params = {}
		do {
			listedObjects = await S3Bucket.listObjects(prefix, params)
			let keys = listedObjects.Contents.map((obj) => {
				return obj.Key.slice(AWS_BUCKET_BASE_PATH.length + 1)
			})
			await callback(keys)
			if (listedObjects.IsTruncated) {
				params.ContinuationToken = listedObjects.NextContinuationToken
			}
		} while (listedObjects.IsTruncated)
	}

	S3Bucket.getObject = async (bucketPath) => {
		const getObjectCommand = new GetObjectCommand({
			Bucket: AWS_BUCKET_NAME,
			Key: preparePath(bucketPath),
		})
		const response = await client.send(getObjectCommand)
		response.Body.toString()
		return new Promise((resolve, reject) => {
			let chunks = []
			response.Body.on('data', (chunk) => chunks.push(chunk))
			response.Body.once('end', () => resolve(Buffer.concat(chunks)))
			response.Body.once('error', (err) => reject(err))
		})
	}

	return S3Bucket
}

module.exports = {
	createS3BucketInstance,
	s3Bucket: createS3BucketInstance(process.env),
}


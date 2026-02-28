const axios = require('axios')
const database = require('../database')
const ErrorCodes = require('../utils/error-codes')
const IssuerService = require('./issuer-service')
const PARALLEL_DOCUMENTS = 5
const QueueService = {}
let running = false

QueueService.start = async function () {
	if (running) return
	running = true

	console.log('QueueService: starting job processor...')
	let conn
	do {
		conn = await database.pool.getConnection().catch((err) => {
			console.log('QueueService: error getting database connection:', err.message)
			return null
		})
		if (!conn) {
			console.log('QueueService: retry pool.getConnection in 5 seconds...')
			await new Promise((resolve) => setTimeout(resolve, 5000))
		}
	} while (!conn)

	await _run(conn)
	running = false
	conn.release()
	console.log('QueueService: job processor finished, restarting in 2 minutes...')
	setTimeout(() => QueueService.start(), 60000 * 2)
}

let runningItems = []
const _run = async function (conn) {
	do {
		try {
			await new Promise((resolve) => setTimeout(resolve, 1000))

			if (runningItems.length < PARALLEL_DOCUMENTS) {
				let [nextItem] = await _getNextQueueItems(conn)

				if (nextItem) {
					runningItems.push(nextItem.id)
					_runItem(conn, nextItem).then(() => {
						runningItems = runningItems.filter((x) => x != nextItem.id)
					})
				}
			}
		} catch (err) {
			console.log(err)
		}
	} while (runningItems.length)
}

const _runItem = async function (conn, item) {
	const result = await _processItem(item)
		.then((result) => {
			result = result || {}
			result.success = true
			return result
		})
		.catch((err) => {
			return {
				errorCode: err.errorCode || ErrorCodes.UNKNOWN,
				error: err.stack || null,
				displayError: err.displayError || null,
				screenshotUrl: err.screenshotUrl || null,
				pageUrl: err.pageUrl || null,
				htmlUrl: err.htmlUrl || null,
			}
		})

	await _updateQueueItemResult(conn, item.id, result)

	if (item.notification_url) {
		await _notifyResult(item.notification_url, result)
	}
}

const _getNextQueueItems = async function (conn, limit = 1) {
	const idsCondition = runningItems.length ? `AND id NOT IN (${runningItems.join(',')})` : ''
	const [rows] = await conn.query(`
      SELECT id, data, type, notification_url FROM sii_scrapper_queue 
      WHERE result IS NULL ${idsCondition}
      ORDER BY priority DESC, enqueued_at ASC, id ASC
      LIMIT ${limit}
   `)

	return rows.map((item) => {
		return { ...item, data: JSON.parse(item.data) }
	})
}

const _updateQueueItemResult = async function (conn, itemId, result) {
	await conn.query(
		`
      UPDATE sii_scrapper_queue 
      SET result = ?, result_at = NOW()
      WHERE id = ?
   `,
		[JSON.stringify(result), itemId]
	)
}

const _notifyResult = async function (url, result) {
	try {
		await axios.post(url, result)
	} catch (err) {
		console.log(err)
	}
}

const _processItem = async function (item) {
	if (item.type == 'issue_document') {
		return await IssuerService.issueDocument(item.data)
	} else if (item.type == 'issue_sale_receipt') {
		return await IssuerService.issueSaleReceipt(item.data)
	} else if (item.type == 'issue_third_honorarium_receipt') {
		return await IssuerService.issueBillThird(item.data)
	}
}

module.exports = QueueService


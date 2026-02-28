const fs = require('fs-extra')
const path = require('path')
const uuid = require('uuid')
const axios = require('axios')
const cheerio = require('cheerio')
const zlib = require('zlib')

const NODE_ENV = process.env.NODE_ENV || 'development'
const IS_DEV = NODE_ENV === 'development'
const IS_PROD = NODE_ENV === 'production'

const stop = () => {
	devlog('-- STOP --')
	return new Promise(() => {})
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const catchAndRetry = async (retries, sleepMs, fn, shouldRetry = true) => {
	while (retries) {
		try {
			return await fn(retries)
		} catch (err) {
			retries--
			if (!retries) throw err

			if (shouldRetry === true || (await shouldRetry(err))) await sleep(sleepMs)
			else throw err
		}
	}
}

const downloadFileToDisk = async (url, dir) => {
	const response = await axios.get(url, { responseType: 'arraybuffer' })
	const newPath = path.join(dir, uuid.v4() + '.pdf')
	fs.writeFileSync(newPath, new Buffer.from(response.data), 'binary')
	return newPath
}

const parseHtmlTable = (html) => {
	const $ = cheerio.load(html)
	const rows = []

	// Find all table rows
	$('table tr').each((i, row) => {
		const cols = []
		$(row)
			.find('td, th')
			.each((j, cell) => {
				cols.push($(cell).text().trim())
			})
		rows.push(cols)
	})

	return rows
}

const textCleanup = (text, maxChars = null, extremeCleanup = false) => {
	const allowedCharsRe = extremeCleanup ? /[^a-zA-Z0-9-\s]/g : /[^-_()[\]{}*%&/|=ñÑ.,;<>+a-zA-Z0-9\s]/g
	const out = String(text || '')
		.normalize('NFD') // Descomponer caracteres acentuados
		.replace(/[\u0300-\u036f]/g, '') // Remover acentos
		.replace(allowedCharsRe, ' ')
		.replace(/\s+/g, ' ')
		.trim()

	if (maxChars) return out.slice(0, maxChars)
	else return out
}

const devlog = (...args) => {
	if (IS_DEV) {
		console.log('DEV_LOG ----', ...args)
	}
}

const extractZippedFile = async (filepath) => {
	let outputFilepath = filepath
	const fileExtension = path.extname(filepath).toLowerCase()

	if (fileExtension === '.gz') {
		const gunzip = zlib.createGunzip()
		const source = fs.createReadStream(filepath)
		outputFilepath = filepath.replace('.gz', '.csv')
		const destination = fs.createWriteStream(outputFilepath)
		await new Promise((resolve, reject) => {
			source.pipe(gunzip).pipe(destination).on('finish', resolve).on('error', reject)
		})
	} else if (fileExtension === '.zip') {
		const extractDir = path.dirname(filepath)

		const AdmZip = require('adm-zip')
		const zip = new AdmZip(filepath)
		zip.extractAllTo(extractDir, true)

		const files = fs
			.readdirSync(extractDir)
			.filter((file) => file.endsWith('.csv'))
			.map((file) => path.join(extractDir, file))

		if (files.length > 0) {
			outputFilepath = files[0]
		} else {
			throw new Error('No se encontró ningún archivo CSV después de descomprimir')
		}
	}

	return outputFilepath
}

const downloadChecker = (downloadPath) => {
	return new Promise((resolve) => {
		const startTime = Date.now()
		let checkInterval = null
		let failedTimeout = null
		let foundFile = null

		failedTimeout = setTimeout(() => {
			clearInterval(checkInterval)
			resolve(null)
		}, 45000)

		checkInterval = setInterval(() => {
			if (foundFile) {
				let lastSize = foundFile.stat.size
				foundFile.stat = fs.statSync(foundFile.path)
				if (foundFile.stat.size !== lastSize) foundFile.readyCheck = 0
				else foundFile.readyCheck++
				if (foundFile.readyCheck === 3) {
					clearInterval(checkInterval)
					clearTimeout(failedTimeout)
					resolve(foundFile.path)
				}
			} else {
				let files = fs
					.readdirSync(downloadPath)
					.filter((file) => {
						return (
							(file.endsWith('.csv') || file.endsWith('.gz') || file.endsWith('.zip')) &&
							fs.statSync(`${downloadPath}/${file}`).mtimeMs > startTime
						)
					})
					.map((file) => ({
						name: file,
						path: `${downloadPath}/${file}`,
						stat: fs.statSync(`${downloadPath}/${file}`),
						readyCheck: 0,
					}))
					.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)

				if (files.length > 0) {
					foundFile = files[0]
				}
			}
		}, 1000)

		// Timeout después de 30 segundos
	})
}

const clickAndDownloadHelper = async (downloadPathPrefix, page, elmClickSelectorOrFn, onDownloadReady) => {
	let document = null
	const dataDirPath = path.resolve('data')
	const downloadPath = path.join(dataDirPath, `${downloadPathPrefix}_${Date.now()}`)
	fs.ensureDirSync(downloadPath)

	try {
		// Configurar comportamiento de descarga
		const cdpSession = await page.target().createCDPSession()
		await cdpSession.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath })
		const downloadPromise = downloadChecker(downloadPath)

		if (typeof elmClickSelectorOrFn === 'function') {
			await elmClickSelectorOrFn()
		} else {
			await page.evaluate((selector) => {
				document.querySelector(selector).click()
			}, elmClickSelectorOrFn)
		}

		const downloadedFilePath = await downloadPromise
		return await onDownloadReady(downloadedFilePath)
	} finally {
		fs.rmSync(downloadPath, { recursive: true, force: true })
	}
}

const parseCsv = async (filePath) => {
	return new Promise((resolve, reject) => {
		fs.readFile(filePath, 'utf8', (err, data) => {
			if (err) {
				reject(err)
				return
			}

			try {
				// Dividir por líneas y procesar el CSV
				const lines = data.split('\n')
				// Verificar si hay encabezados
				if (lines.length === 0) {
					resolve([])
					return
				}

				const headers = lines[0].split(';').map((h) => h.trim())

				const results = []
				for (let i = 1; i < lines.length; i++) {
					if (lines[i].trim() === '') continue

					const values = lines[i].split(';')
					const row = {}

					headers.forEach((header, index) => {
						row[header] = values[index] ? values[index].trim() : ''
					})

					results.push(row)
				}

				resolve(results)
			} catch (parseError) {
				reject(parseError)
			}
		})
	})
}

const clickBtnByText = async (page, text, contextSelector = '') => {
	let found = await page.evaluate(
		(text, contextSelector) => {
			// eslint-disable-next-line no-undef
			let context = contextSelector ? document.querySelector(contextSelector) : document
			const buttons = Array.from(context.querySelectorAll('button, a'))
			const button = buttons.find((btn) => btn.textContent.toLowerCase().includes(text))
			if (button) {
				button.click()
			}
			return !!button
		},
		text.toLowerCase(),
		contextSelector
	)

	return found
}

const waitForElementWithText = async (page, elementSelector, text, options = {}) => {
	return await page.waitForFunction(
		(elementSelector, text) => {
			// eslint-disable-next-line no-undef
			return Array.from(document.querySelectorAll(elementSelector)).some((x) => {
				return x.textContent.toLowerCase().includes(text)
			})
		},
		options,
		elementSelector,
		text.toLowerCase()
	)
}

const matchSimilarValue = (values, target) => {
	if (!target) return values[0] || ''

	const COMMON_WORDS = new Set([
		'de',
		'la',
		'el',
		'los',
		'las',
		'un',
		'una',
		'unos',
		'unas',
		'y',
		'o',
		'en',
		'a',
		'por',
		'para',
		'con',
		'sin',
		'del',
		'al',
		'que',
		'se',
		'su',
		'es',
		'lo',
	])
	const normalize = (str) =>
		String(str)
			.toLowerCase()
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.replace(/[^\w\s]/g, '')
			.split(/\s+/)
			.filter(Boolean)
			.filter((word) => !COMMON_WORDS.has(word))

	const targetWords = normalize(target)

	let bestMatch = ''
	let bestScore = -1

	for (const value of values) {
		const valueWords = normalize(value)
		let score = 0
		for (const word of targetWords) {
			if (/^\d+$/.test(word)) {
				if (valueWords.some((v) => v == word)) score++
			} else {
				if (valueWords.some((w) => w.includes(word) || word.includes(w))) score++
			}
		}
		if (score > bestScore) {
			bestScore = score
			bestMatch = value
		}
	}

	return bestMatch
}

module.exports = {
	stop,
	sleep,
	catchAndRetry,
	downloadFileToDisk,
	parseHtmlTable,
	textCleanup,
	devlog,
	extractZippedFile,
	downloadChecker,
	clickAndDownloadHelper,
	clickBtnByText,
	waitForElementWithText,
	parseCsv,
	matchSimilarValue,
	IS_DEV,
	IS_PROD,
}


const path = require('path')
const puppeteer = require('puppeteer')
const fs = require('fs')
const objectHash = require('object-hash')
const { IS_PROD } = require('../utils/helpers')

const PupService = {}
const DOWNLOAD_PATH = path.resolve('downloads')
const MAX_CONTEXTS = 10
let _handler = null

PupService.getBrowserHandler = () => {
	_handler ||= {
		browserPromise: puppeteer.launch({
			// executablePath: '/usr/bin/chromium-browser',
			headless: IS_PROD,
			timeout: 5000,
			protocolTimeout: 180000,
			defaultViewport: IS_PROD ? { width: 1280, height: 800 } : undefined,
			args: ['--no-sandbox', '--disable-setuid-sandbox'],
		}),
		contextsCount: 0,
		waitingCount: 0,
	}

	return _handler
}

PupService.contextWrapper = async (logkey, fn) => {
	const handler = PupService.getBrowserHandler()

	if (handler.contextsCount >= MAX_CONTEXTS) {
		handler.waitingCount++
		console.log(`Waiting: ${handler.waitingCount} / ${logkey}`)
		// wait until a contexts ar less than 5
		await new Promise((resolve) => {
			let itv = setInterval(() => {
				if (handler.contextsCount < MAX_CONTEXTS) {
					clearInterval(itv)
					resolve()
				}
			}, 1000)
		})

		handler.waitingCount--
		console.log(`Waiting: ${handler.waitingCount} / ${logkey}`)
		return await PupService.contextWrapper(logkey, fn)
	}

	handler.contextsCount++
	console.log('Open context', handler.contextsCount, logkey)
	const browser = await handler.browserPromise
	const context = await browser.createBrowserContext()

	try {
		return await fn(context)
	} finally {
		await context.close()
		handler.contextsCount--
		console.log('Close context', handler.contextsCount, logkey)
	}
}

PupService.downloadFileWrapper = async (page, expectedExtension, downloadActivatorFn) => {
	const filehash = objectHash({ b: Date.now(), c: Math.random() })
	const tempDir = path.join(DOWNLOAD_PATH, filehash)

	fs.mkdirSync(tempDir)

	const client = await page.target().createCDPSession()
	await client.send('Page.setDownloadBehavior', {
		behavior: 'allow',
		downloadPath: tempDir,
	})

	await downloadActivatorFn()

	const downloadedName = await new Promise((resolve, reject) => {
		let itv, tmt
		itv = setInterval(() => {
			let files = fs.readdirSync(tempDir)
			if (files.length == 1 && files[0].endsWith(`.${expectedExtension}`)) {
				clearInterval(itv)
				clearTimeout(tmt)
				resolve(files[0])
			}
		}, 1000)

		tmt = setTimeout(() => {
			clearInterval(itv)
			reject(new Error('Download file timeout 2 minutes exceeded'))
		}, 120000) // 2 minutes timeout
	})

	const file = path.join(tempDir, downloadedName)
	const deleteFile = () => {
		fs.unlinkSync(file)
		fs.rmdirSync(tempDir)
	}

	return [file, deleteFile]
}

PupService.closeAllPages = async (context) => {
	const pages = await context.pages()
	await Promise.all(pages.map((page) => page.close()))
}

PupService.resetContext = async (context) => {
	await PupService.closeAllPages(context)
	return await context.newPage()
}

module.exports = PupService


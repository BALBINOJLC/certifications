const path = require('path')
const fs = require('fs')

class ScrapperError {
	constructor(errorCode, { stack, error, displayError, noPageInfo = false } = {}) {
		this.name = this.constructor.name
		this.errorCode = errorCode
		this.stack = [error, stack].filter(Boolean).join(' | ')
		this.displayError = displayError
		this.noPageInfo = noPageInfo
	}

	get isScrapperError() {
		return true
	}

	async withPageInfo(puppeteerPage, pageIdentifier) {
		if (this.noPageInfo) return this

		let timestamp = Date.now()
		this.screenshotUrl = await ScrapperError._createScreenshot(
			puppeteerPage,
			pageIdentifier,
			timestamp
		).catch(() => null)
		this.htmlUrl = await ScrapperError._createHtml(puppeteerPage, pageIdentifier, timestamp).catch(
			() => null
		)
		this.pageUrl = await puppeteerPage.url()
		return this
	}

	static async _createScreenshot(page, pageIdentifier, timestamp) {
		const filename = `${pageIdentifier}_${timestamp}.png`
		const screenshotFile = path.resolve('public', 'screenshots', filename)
		await page.screenshot({ path: screenshotFile, fullPage: true })
		return `${process.env.APP_URL}/screenshots/${filename}`
	}

	static async _createHtml(page, pageIdentifier, timestamp) {
		const filename = `${pageIdentifier}_${timestamp}.html`
		const htmlFile = path.resolve('public', 'html', filename)
		const html = await page.content()
		const escapedHtml = html
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#039;')
		const fileContent = `<html><body><pre>${escapedHtml}</pre></body></html>`
		fs.writeFileSync(htmlFile, fileContent)
		return `${process.env.APP_URL}/html/${filename}`
	}

	static cleanupOldFiles() {
		const screenshotsDir = path.resolve('public', 'screenshots')
		const htmlDir = path.resolve('public', 'html')
		const dirs = [screenshotsDir, htmlDir]
		const now = Date.now()
		const days = 30
		dirs.forEach((dir) => {
			fs.readdirSync(dir).forEach((file) => {
				const filePath = path.resolve(dir, file)
				const stat = fs.statSync(filePath)
				if (now - stat.mtimeMs > days * 24 * 60 * 60 * 1000) {
					fs.unlinkSync(filePath)
				}
			})
		})
	}
}

module.exports = ScrapperError


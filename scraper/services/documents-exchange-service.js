const moment = require('moment')
const database = require('../database')
const { sleep } = require('../utils/helpers')
const PupService = require('./pup-service')
const SiiAuthService = require('./sii-auth-service')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')
const uniq = require('lodash/uniq')
const document = null

const DocumentsExchangeService = {}

DocumentsExchangeService.getReceivedDocumentsExchangeStatus = async function (
	rut,
	certPfxFile,
	certPfxPass,
	documents
) {
	return await SiiAuthService.certLoginWrapper('exchange', certPfxFile, certPfxPass, async (context) => {
		const page = await context.newPage()
		try {
			await page.goto('https://www4.sii.cl/registrorechazodtej6ui/#/consultadtecedible')
			// todo
		} catch (err) {
			const scrapperError = err.isScrapperError
				? err
				: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

			err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
			throw await scrapperError.withPageInfo(page, `get_received_documents_exchange_status_${rut}`)
		}
	})
}

module.exports = DocumentsExchangeService


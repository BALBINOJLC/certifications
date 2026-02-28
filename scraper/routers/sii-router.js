const { Router } = require('express')
const ErrorCodes = require('../utils/error-codes')
const SiiService = require('../services/sii-service')
const { decrypt } = require('../utils/crypto')
const log = require('../utils/log')
const SiiAuthService = require('../services/sii-auth-service')
const FoliosService = require('../services/folios-service')
const QueueService = require('../services/queue-service')
const DocumentCollectorService = require('../services/documents-collector-service')
const certificationService = require('../services/certificationService')
const OnboardingService = require('../services/onboarding-service')
const DocumentsExchangeService = require('../services/documents-exchange-service')
const zlib = require('zlib')
const { splitRut } = require('../utils/rut-helpers')
const IssuerService = require('../services/issuer-service')

const responseWrapper = (fn) => {
	return async (req, res) => {
		try {
			const data = await fn(req)
			res.send({ data })
		} catch (err) {
			res.send({
				errorCode: err.errorCode || ErrorCodes.UNKNOWN,
				error: err.stack || null,
				displayError: err.displayError || null,
				screenshotUrl: err.screenshotUrl || null,
				pageUrl: err.pageUrl || null,
				htmlUrl: err.htmlUrl || null,
			})
		}
	}
}

const siiRouter = Router()
siiRouter.get('/', (req, res) => res.send('Working!'))

siiRouter.post(
	'/authorizedTaxpayer',
	responseWrapper(async (req) => {
		const { rut, dv } = req.body
		return await SiiService.hasInvoiceActive(rut, dv)
	})
)

siiRouter.post(
	'/authorizedInvoiceEmiter',
	responseWrapper(async (req) => {
		try {
			let { rutLogin, passLogin, rut_emp, div_emp } = req.body
			const isAuthorized = await SiiService.authorizedInvoiceEmiter(
				decrypt(rutLogin),
				decrypt(passLogin),
				rut_emp,
				div_emp
			)
			return isAuthorized
		} catch (err) {
			let { rutLogin, passLogin, rut_emp, div_emp } = req.body
			log({
				rutLogin: decrypt(rutLogin),
				passLogin: decrypt(passLogin),
				rut_emp,
				div_emp,
				error: err.stack,
			})
			throw err
		}
	})
)

siiRouter.post(
	'/authorizedInvoiceEmiterThirHonorarium',
	responseWrapper(async (req) => {
		try {
			let { rutLogin, passLogin, rut_emp, div_emp } = req.body
			const isAuthorized = await SiiService.authorizedThirHonorariumEmiter(
				decrypt(rutLogin),
				decrypt(passLogin),
				rut_emp,
				div_emp
			)
			return isAuthorized
		} catch (err) {
			let { rutLogin, passLogin, rut_emp, div_emp } = req.body
			log({
				rutLogin: decrypt(rutLogin),
				passLogin: decrypt(passLogin),
				rut_emp,
				div_emp,
				error: err.stack,
			})
			throw err
		}
	})
)

siiRouter.post(
	'/sendAdministrativeRequest',
	responseWrapper(async (req) => {
		try {
			let { rutLogin, passLogin, rutPerson, phone, mail, fileDni, file3230, file2117, testing } = req.body
			return await SiiService.sendAdministrativeRequest(
				decrypt(rutLogin),
				decrypt(passLogin),
				rutPerson,
				mail,
				phone,
				{ fileDni, file3230, file2117 },
				testing
			)
		} catch (err) {
			let { rutLogin, passLogin, rutPerson, phone, mail, fileDni, file3230, file2117, testing } = req.body
			log({
				rutLogin: decrypt(rutLogin),
				passLogin: decrypt(passLogin),
				rutPerson,
				mail,
				phone,
				files: { fileDni, file3230, file2117 },
				testing,
				error: err.stack,
			})
			throw err
		}
	})
)

siiRouter.post(
	'/checkAdministrativeRequestStatus',
	responseWrapper(async (req) => {
		try {
			let { rutLogin, passLogin, code } = req.body
			return await SiiService.checkAdministrativeRequestStatus(decrypt(rutLogin), decrypt(passLogin), code)
		} catch (err) {
			let { rutLogin, passLogin } = req.body
			log({ rutLogin: decrypt(rutLogin), passLogin: decrypt(passLogin), error: err.stack })
			throw err
		}
	})
)

siiRouter.post(
	'/checkLogin',
	responseWrapper(async (req) => {
		try {
			let { rutLogin, passLogin } = req.body
			const isAuthorized = await SiiAuthService.checkLogin(decrypt(rutLogin), decrypt(passLogin))
			return isAuthorized
		} catch (err) {
			let { rutLogin, passLogin } = req.body
			log({ rutLogin: decrypt(rutLogin), passLogin: decrypt(passLogin), error: err.stack })
		}
	})
)

siiRouter.post(
	'/get-max-folio-number',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, typeDte, env = 'prod' } = req.body

		const [rutNumber, dv] = splitRut(rut)

		return await FoliosService.getMaxFolioNumber({
			certFile,
			certPass,
			docType: typeDte,
			rut: rutNumber,
			dv,
			env,
		})
	})
)

siiRouter.post(
	'/getFoliosInitialDate',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, docType } = req.body
		const date = await FoliosService.getFoliosInitialDate({ rut, certFile, certPass, docType })
		return date
	})
)

siiRouter.post(
	'/obtainFolios',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, docType, lastFolio } = req.body
		const xmlBase64 = await FoliosService.obtainFolios({ rut, certFile, certPass, docType, lastFolio })
		return xmlBase64
	})
)

siiRouter.post(
	'/createFolios',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, docType } = req.body
		const xmlBase64 = await FoliosService.createFolios({ rut, certFile, certPass, docType })
		return xmlBase64
	})
)

siiRouter.post('/queue/start', async (req, res) => {
	QueueService.start().catch((err) => {
		console.log(err)
	})
	res.send()
})

siiRouter.post(
	'/collect-documents',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, rutLogin, passLogin, receivedOnly, fromMonth, toMonth } = req.body

		if (rutLogin && passLogin) {
			rutLogin = decrypt(rutLogin)
			passLogin = decrypt(passLogin)
		}

		const { received, issued } = await DocumentCollectorService.collectAllForSeveralMonths({
			rut,
			fromMonth,
			toMonth,
			certFile,
			certPass,
			rutLogin,
			passLogin,
			receivedOnly,
		})

		return { received, issued }
	})
)

/* CERTIFICATIONS */

/* INSCRIPTION */
siiRouter.post(
	'/createInscription',
	responseWrapper(async (req) => {
		let { rutEnterprise, certFile, certPass } = req.body
		const dv = rutEnterprise.slice(-1)
		const rutNumber = rutEnterprise.slice(0, -1)
		const result = await certificationService.createInscription({
			certFile,
			certPass,
			rut: rutNumber,
			dv,
		})
		return result
	})
)

/* LIBROS */
siiRouter.post(
	'/verificationsBooks',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass } = req.body
		const result = await certificationService.verificationsBooks({
			rut,
			certFile,
			certPass,
		})
		return result
	})
)
/* FOLIOS */
siiRouter.post(
	'/annulateFolios',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, dte_contents, environment } = req.body
		await certificationService.annulateFolios({
			rut,
			certFile,
			certPass,
			dte_contents,
			environment,
		})
		return true
	})
)

siiRouter.post(
	'/annulateFoliosCertifications',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, dte_contents, docType } = req.body
		await certificationService.annulateFoliosCertifications({
			rut,
			certFile,
			certPass,
			dte_contents,
			certification: true,
			docType,
		})
		return true
	})
)

siiRouter.post(
	'/obtainFoliosCertifications',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, dte_contents, dtesType, actionType } = req.body
		const xmlBase64 = await certificationService.createFoliosCertification(
			certFile,
			certPass,
			rut,
			dte_contents,
			dtesType,
			actionType
		)
		return xmlBase64
	})
)
/* END FOLIOS */

/* DATE ENTERPRISE */
siiRouter.post(
	'/hasEnterpriseActive',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass } = req.body
		const xmlBase64 = await certificationService.hasEnterpriseActive({ rut, certFile, certPass })
		return xmlBase64
	})
)
/* END DATE ENTERPRISE */

/* OBTAIN TXT */
siiRouter.post(
	'/obtainTxtFdc',
	responseWrapper(async (req) => {
		let { rut, certFile, certPass, typeSet } = req.body
		const xmlBase64 = await certificationService.obtainTxtFdc(rut, certFile, certPass, typeSet)
		return xmlBase64
	})
)

siiRouter.post(
	'/normalizeTxtFileSetBasic',
	responseWrapper(async () => {
		const path = './data/txt-set-fdc77391967-4/SIISetDePruebas773919674.txt'
		const xmlBase64 = await certificationService.normalizeTxtFileSetBasic(path)
		return xmlBase64
	})
)

siiRouter.post(
	'/normalizeTxtFileSetExentaAutomate',
	responseWrapper(async () => {
		const path = './data/SIISetDePruebas779446913.txt'
		const xmlBase64 = await certificationService.normalizeTxtFileSetExentaAutomate(path)
		return xmlBase64
	})
)

siiRouter.post(
	'/normalizeTxtFileSetGdAutomate',
	responseWrapper(async () => {
		const path = './services/temp/gd.txt'
		const xmlBase64 = await certificationService.normalizeTxtFileSetGdAutomate(path)
		return xmlBase64
	})
)
/* END OBTAIN TXT */

/* ACTIVE ENTERPRISE */
siiRouter.post(
	'/getEnterpriseActive',
	responseWrapper(async (req) => {
		const { rut, dv } = req.body
		return await SiiService.hasInvoiceActive(rut, dv, false)
	})
)

siiRouter.post(
	'/getEnterpriseActiveCertification',
	responseWrapper(async (req) => {
		const { rut, dv, certFile, certPass } = req.body
		return await SiiService.hasInvoiceActiveCertification(rut, dv, certFile, certPass)
	})
)
/* END ACTIVE ENTERPRISE */

/* DECLARATIONS SET FOR TRACKID */

siiRouter.post(
	'/declareAdvanceFdcSet',
	responseWrapper(async (req) => {
		const { rut, trackId, certPfxFile, certPfxPass } = req.body
		const dv = rut.slice(-1)
		const rutNumber = rut.slice(0, -1)
		return await certificationService.declareAdvanceFdcSet(rutNumber, dv, trackId, certPfxFile, certPfxPass)
	})
)

siiRouter.post(
	'/declareAdvanceBasicSet',
	responseWrapper(async (req) => {
		const { rut, tracksId, certPfxFile, certPfxPass } = req.body
		const dv = rut.slice(-1)
		const rutNumber = rut.slice(0, -1)
		return await certificationService.declareAdvanceBasicSet(
			rutNumber,
			dv,
			tracksId,
			certPfxFile,
			certPfxPass
		)
	})
)

siiRouter.post(
	'/processButtonAdvanceSecondSet',
	responseWrapper(async (req) => {
		const { rut, trackId, certPfxFile, certPfxPass } = req.body
		const dv = rut.slice(-1)
		const rutNumber = rut.slice(0, -1)
		return await certificationService.declareButtonForConfirmation(
			rutNumber,
			dv,
			trackId,
			certPfxFile,
			certPfxPass,
			true
		)
	})
)

/* END DECLARATIONS SET FOR TRACKID */

/* INTERCHANGE */
siiRouter.post(
	'/requestInterchangeSet',
	responseWrapper(async (req) => {
		const { rut, certFile, certPass } = req.body

		return await certificationService.requestInterchangeSet(rut, certFile, certPass)
	})
)

siiRouter.post(
	'/uploadInterchangeSet',
	responseWrapper(async (req) => {
		const { rut, certFile, certPass, interchange_files } = req.body

		return await certificationService.uploadInterchangeSet(rut, certFile, certPass, interchange_files)
	})
)

/*UPLOAD DOCUMENTS*/
siiRouter.post(
	'/uploadPrintedSamples',
	responseWrapper(async (req) => {
		let { rut, certPfxFile, certPfxPass, rutsupplier, dvsupplier, pdfArrays } = req.body
		const dv = rut.slice(-1)
		const rutNumber = rut.slice(0, -1)

		const decompressed = zlib.gunzipSync(Buffer.from(pdfArrays, 'base64')).toString()
		const pdfArraysData = JSON.parse(decompressed)

		const xmlBase64 = await certificationService.uploadPdfDeclarations(
			certPfxFile,
			certPfxPass,
			rutNumber,
			dv,
			rutsupplier,
			dvsupplier,
			pdfArraysData
		)
		return xmlBase64
	})
)

/*DECLARATIONS*/
siiRouter.post(
	'/declaringCertification',
	responseWrapper(async (req) => {
		let { rut, certPfxFile, certPfxPass, typeSet } = req.body

		const dv = rut.slice(-1)
		const rutNumber = rut.slice(0, -1)
		const xmlBase64 = await certificationService.declarationsCertification(
			certPfxFile,
			certPfxPass,
			rutNumber,
			dv,
			typeSet
		)
		return xmlBase64
	})
)
/* END CERTIFICATIONS */

/* ONBOARDING*/

siiRouter.post(
	'/getValidationsOnboarding',
	responseWrapper(async (req) => {
		const { rut, certPfxFile, certPfxPass } = req.body
		return await OnboardingService.getValidationsOnboarding(rut, certPfxFile, certPfxPass)
	})
)

/* BOLETAS ELECTRONICAS */

siiRouter.post(
	'/requestElectronicBillSet',
	responseWrapper(async (req) => {
		const { rutEnterprise, certFile, certPass } = req.body
		return await certificationService.requestElectronicBillSet({ rutEnterprise, certFile, certPass })
	})
)

siiRouter.post(
	'/sendElectronicBillSet',
	responseWrapper(async (req) => {
		const { rut, dv, certFile, certPass, fileTestBilling } = req.body
		return await certificationService.sendElectronicBillSet({
			rut,
			dv,
			certFile,
			certPass,
			fileTestBilling,
		})
	})
)

siiRouter.post(
	'/declareSetElectronicBill',
	responseWrapper(async (req) => {
		const { rut, certPfxFile, certPfxPass, trackId } = req.body
		return await certificationService.declareSetElectronicBill(rut, certPfxFile, certPfxPass, trackId)
	})
)

siiRouter.post(
	'/completedDeclarationsBilling',
	responseWrapper(async (req) => {
		const { rut, certPfxFile, certPfxPass } = req.body
		return await certificationService.declareCompletedBilling(rut, certPfxFile, certPfxPass)
	})
)

/* EXCHANGE BOX */

siiRouter.post(
	'/exchangeBox',
	responseWrapper(async (req) => {
		const { rut, certPfxFile, certPfxPass } = req.body
		const [rutNumber, dv] = splitRut(rut)
		return await OnboardingService.exchangeBox(rutNumber, dv, certPfxFile, certPfxPass)
	})
)

siiRouter.post(
	'/emailExchangeBox',
	responseWrapper(async (req) => {
		const { ruts, certPfxFile, certPfxPass } = req.body
		return await OnboardingService.exchangeBoxEmailInterchange(ruts, certPfxFile, certPfxPass)
	})
)

/* DOCUMENTS EXCHANGE STATUS */

siiRouter.post(
	'/getReceivedDocumentsExchangeStatus',
	responseWrapper(async (req) => {
		const { rut, certPfxFile, certPfxPass, documents } = req.body
		return await DocumentsExchangeService.getReceivedDocumentsExchangeStatus(
			rut,
			certPfxFile,
			certPfxPass,
			documents
		)
	})
)

siiRouter.post(
	'/sendingTestBillThird',
	responseWrapper(async (req) => {
		return await IssuerService.issueBillThird(req.body, 1)
	})
)

// TEST FOLIOS

siiRouter.post(
	'/getThirdPartyTaxSituation',
	responseWrapper(async (req) => {
		let { rut, recaptchaToken } = req.body
		const result = await SiiService.getThirdPartyTaxSituation(rut, recaptchaToken)
		return result
	})
)

siiRouter.post(
	'/annulateThirdHonorariumReceipt',
	responseWrapper(async (req) => {
		let { company_username, certPfxPass, folio } = req.body
		const result = await SiiService.annulateThirdHonorariumReceipt(
			company_username,
			decrypt(certPfxPass),
			folio
		)
		return result
	})
)

module.exports = siiRouter


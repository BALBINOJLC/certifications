const fs = require('fs')
const { sleep, catchAndRetry } = require('../utils/helpers')
const uniq = require('lodash/uniq')
const PupService = require('./pup-service')
const SiiAuthService = require('./sii-auth-service')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')
const { splitRut } = require('../utils/rut-helpers')
const moment = require('moment')

const document = null
const FoliosService = {}

const _createFolios = async ({
	context,
	rut,
	docType,
	foliosQty = null,
	alertMessages = [],
	isLastAttempt,
}) => {
	const page = await PupService.resetContext(context)
	page.on('dialog', async (dialog) => {
		alertMessages.push(dialog.message())
		await dialog.accept()
	})

	try {
		await page.goto('https://palena.sii.cl/cvc_cgi/dte/of_solicita_folios', {
			waitUntil: 'networkidle0',
			timeout: 30000,
		})

		// Wait and fill form fields
		await page.waitForSelector('input[name="RUT_EMP"]')
		await page.waitForSelector('input[name="DV_EMP"]')
		const [rutNumber, rutDv] = splitRut(rut)
		await page.type('input[name="RUT_EMP"]', rutNumber)
		await page.type('input[name="DV_EMP"]', rutDv)

		// Use correct selector for Continue button
		await page.waitForSelector('input[name="ACEPTAR"][value="Continuar"]')
		await page.click('input[name="ACEPTAR"][value="Continuar"]')
		// TERMINA EL PRIMER FORMULARIO

		// Wait for folios request form to be available
		await page.waitForSelector('select[name="COD_DOCTO"]')
		await page.waitForSelector('input[name="CANT_DOCTOS"]')

		// Get available options for debugging
		const opcionesDisponibles = await page.evaluate(() => {
			const selector = document.querySelector('select[name="COD_DOCTO"]')
			const options = Array.from(selector.options)
			return options.map((option) => ({
				value: option.value,
				text: option.text,
			}))
		})

		// Validate if document code exists in selector
		const codigoExiste = opcionesDisponibles.some((option) => option.value === String(docType))
		if (!codigoExiste) {
			throw new Error(
				`El código de documento ${docType} no está disponible para selección. Opciones disponibles: ${JSON.stringify(
					opcionesDisponibles
				)}`
			)
		}

		await page.select('select[name="COD_DOCTO"]', String(docType))

		// Wait for new form to load and both inputs to appear
		await page.waitForSelector('input[name="CANT_DOCTOS"]')

		sleep(1000) // Wait a bit to ensure the input is ready

		const maxFoliosQty = docType == 39 ? 1000 : 150
		// Get maximum authorized value
		if (foliosQty === null) {
			foliosQty = await page.evaluate(() => {
				return document.querySelector('input[name="MAX_AUTOR"]')?.value
			})
			foliosQty ||= maxFoliosQty
		}

		if (!Number(foliosQty)) {
			throw new Error('No hay cantidad de folios disponibles autorizados')
		}

		// Enter maximum allowed folios
		foliosQty = Math.min(Number(foliosQty), maxFoliosQty)
		await page.evaluate(() => {
			const input = document.querySelector('input[name="CANT_DOCTOS"]')
			if (input) input.value = ''
		})
		await page.type('input[name="CANT_DOCTOS"]', String(foliosQty))

		// Click "ACEPTAR" button and wait for navigation
		await page.click('input[name="ACEPTAR"]')
		await sleep(2000)
		//wait to input[name="CANT_DOCTOS"] to disappear
		// await page.waitForFunction(() => !document.querySelector('input[name="CANT_DOCTOS"]'))

		// Wait for "Get Folios" button to be available and click
		await page.waitForSelector('input[name="ACEPTAR"][type="submit"]')
		await page.click('input[name="ACEPTAR"][type="submit"]')

		let raceResult = await Promise.race([
			page
				.waitForFunction(() => document.body.innerText.includes('No registra timbraje anterior'))
				.then(() => 'first_time')
				.catch(() => 'unknown_error'),
			page
				.waitForFunction(() =>
					document.body.innerText.includes(
						'La cantidad de documentos a timbrar debe ser menor o igual al máximo autorizado.'
					)
				)
				.then(() => 'max_error')
				.catch(() => 'unknown_error'),
			page
				.waitForSelector('input[name="ACEPTAR"][type="submit"][value="AQUI"]')
				.then(() => 'success')
				.catch(() => 'unknown_error'),
		])

		if (raceResult == 'unknown_error') throw new Error()
		if (raceResult == 'max_error') {
			return await _createFolios({
				context,
				rut,
				docType,
				foliosQty: Math.floor((Number(foliosQty) / 3) * 2),
				alertMessages,
				isLastAttempt,
			})
		}
		if (raceResult == 'first_time') {
			await page.click('input[name="ACEPTAR"][type="submit"]')
			await page.waitForSelector('input[name="ACEPTAR"][type="submit"][value="AQUI"]')
		}

		const [downloadedFile, deleteFile] = await PupService.downloadFileWrapper(page, 'xml', async () => {
			await page.click('input[name="ACEPTAR"][type="submit"][value="AQUI"]')
		})

		// extract base64 content from downloaded file
		const xmlBase64 = fs.readFileSync(downloadedFile).toString('base64')
		// const xmlBase64 = Buffer.from(xmlContent, 'latin1').toString('base64')
		deleteFile()

		return xmlBase64
	} catch (err) {
		if (isLastAttempt === false) throw new Error()

		const scrapperError = err.isScrapperError
			? err
			: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

		err.displayError = uniq([err.displayError, ...alertMessages].filter(Boolean)).join(' | ')
		throw await scrapperError.withPageInfo(page, `create_folios_${rut}_${docType}`)
	}
}

FoliosService.createFolios = async ({ certFile, certPass, rut, docType }) => {
	return await SiiAuthService.certLoginWrapper('createFolios', certFile, certPass, async (context) => {
		return await _createFolios({ context, rut, docType })
	})
}

const _obtainFolios = async ({
	context,
	rut,
	docType,
	lastFolio,
	returnInitialDate = false,
	alertMessages = [],
	isLastAttempt,
}) => {
	const page = await PupService.resetContext(context)
	page.on('dialog', async (dialog) => {
		alertMessages.push(dialog.message())
		await dialog.accept()
	})

	try {
		await page.goto('https://palena.sii.cl/cvc_cgi/dte/rf_reobtencion1_folios', {
			waitUntil: 'networkidle0',
			timeout: 30000,
		})
		// Wait and fill form fields
		await page.waitForSelector('input[name="RUT_EMP"]')
		await page.waitForSelector('input[name="DV_EMP"]')
		const [rutNumber, rutDv] = splitRut(rut)
		await page.type('input[name="RUT_EMP"]', rutNumber)
		await page.type('input[name="DV_EMP"]', rutDv)

		await page.waitForSelector('select[name="COD_DOCTO"]')
		// Select document type without waiting for navigation
		await page.select('select[name="COD_DOCTO"]', String(docType))

		// Ensure form is complete
		await page.waitForFunction(() => {
			const rutInput = document.querySelector('input[name="RUT_EMP"]').value
			const dvInput = document.querySelector('input[name="DV_EMP"]').value
			const docSelect = document.querySelector('select[name="COD_DOCTO"]').value
			return rutInput && dvInput && docSelect
		})

		// Wait for form and button to be available
		await page.waitForSelector('form[name="form1"]')
		await page.waitForSelector('input[name="ACEPTAR"][type="submit"][value="Consultar"]')

		// Click button and wait for navigation
		await Promise.all([
			page.waitForNavigation({
				waitUntil: ['load', 'networkidle0', 'domcontentloaded'],
			}),
			page.click('input[name="ACEPTAR"][type="submit"][value="Consultar"]'),
		])

		let raceResult = await Promise.race([
			page
				.waitForSelector('table[border="1"]')
				.then(() => 'success')
				.catch(() => 'unknown_error'),
			page
				.waitForFunction(() => {
					return document.body.innerText.includes('No registra timbrajes para el documento')
				})
				.then(() => 'no_folios')
				.catch(() => 'unknown_error'),
		])

		if (raceResult == 'unknown_error') throw new Error()
		if (raceResult == 'no_folios') throw 'create_folios'

		let rowIdx = 0
		let foliosData = []
		let firstPage = true
		do {
			// Get table data and find most relevant record
			foliosData = await page.evaluate(() => {
				const rows = Array.from(document.querySelectorAll('table[border="1"] tr')).slice(1) // Ignore header
				return rows.map((row) => {
					const cells = Array.from(row.querySelectorAll('td'))
					const form = row.querySelector('form')
					return {
						fecha: cells[0]?.textContent.trim(),
						cantidad: parseInt(cells[1]?.textContent.trim()),
						folioInicial: cells[2]?.textContent.trim(),
						folioFinal: cells[3]?.textContent.trim(),
						formName: form?.getAttribute('name'),
					}
				})
			})

			if (!foliosData.length) throw 'create_folios'

			if (firstPage) {
				const lastDate = moment(foliosData[0].fecha, 'DD-MM-YYYY')
				const limitDate = moment().subtract(6, 'months')
				if (lastDate.isSameOrBefore(limitDate, 'day')) {
					throw 'create_folios'
				}
			}

			if (lastFolio) {
				rowIdx = foliosData.findIndex((x) => x.folioInicial == lastFolio + 1)
				if (rowIdx == -1) {
					if (firstPage) {
						throw 'create_folios'
					} else {
						// click on <input type="button" name="NEXT" value="Ver Siguiente" onclick="cambiapag(2);">
						await page.click('input[name="NEXT"]')
						// wait for reload page
						await page.waitForNavigation({
							waitUntil: ['load', 'networkidle0', 'domcontentloaded'],
						})
					}
				}
			}
			firstPage = false
		} while (rowIdx == -1)

		if (returnInitialDate) {
			const firstDate = foliosData.find((x) => x.folioInicial == '1')?.fecha
			if (!firstDate) return '1900-01-01' // Default date if no initial folio found
			return moment(firstDate, 'DD-MM-YYYY').format('YYYY-MM-DD')
		}

		// Click the corresponding Reobtener button
		await Promise.all([
			page.waitForNavigation({
				waitUntil: ['load', 'networkidle0', 'domcontentloaded'],
			}),
			page.evaluate((formName) => {
				document[formName].submit()
			}, foliosData[rowIdx].formName),
		])

		// Después de la navegación del form anterior, esperar el botón de Solicitar Folios
		await page.waitForSelector('input[name="ACEPTAR"][type="submit"][value="Solicitar Folios"]')

		// Hacer clic en Solicitar Folios y esperar la navegación
		await Promise.all([
			page.waitForNavigation({
				waitUntil: ['load', 'networkidle0', 'domcontentloaded'],
			}),
			page.click('input[name="ACEPTAR"][type="submit"][value="Solicitar Folios"]'),
		])

		// Esperar a que aparezca el botón "AQUI"
		await page.waitForSelector('input[name="ACEPTAR"][type="submit"][value="AQUI"]')

		const [downloadedFile, deleteFile] = await PupService.downloadFileWrapper(page, 'xml', async () => {
			await page.click('input[name="ACEPTAR"][type="submit"][value="AQUI"]')
		})

		// extract base64 content from downloaded file
		const xmlBase64 = fs.readFileSync(downloadedFile).toString('base64')
		// const xmlBase64 = Buffer.from(xmlContent, 'latin1').toString('base64')
		deleteFile()

		return xmlBase64
	} catch (err) {
		if (returnInitialDate) {
			return null
		}

		if (err === 'create_folios') {
			return await _createFolios({ context, rut, docType, alertMessages, isLastAttempt })
		}

		if (isLastAttempt === false) throw new Error()

		const scrapperError = err.isScrapperError
			? err
			: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

		err.displayError = uniq([err.displayError, ...alertMessages].filter(Boolean)).join(' | ')
		throw await scrapperError.withPageInfo(page, `obtain_folios_${rut}_${docType}`)
	}
}

FoliosService.obtainFolios = async ({ certFile, certPass, rut, docType, lastFolio }) => {
	return await catchAndRetry(3, 10000, async (retries) => {
		const isLastAttempt = retries === 1
		return await SiiAuthService.certLoginWrapper('obtainFolios', certFile, certPass, async (context) => {
			return await _obtainFolios({ context, rut, docType, lastFolio, isLastAttempt })
		})
	})
}

FoliosService.getFoliosInitialDate = async ({ certFile, certPass, rut, docType }) => {
	return await SiiAuthService.certLoginWrapper(
		'getFoliosInitialDate',
		certFile,
		certPass,
		async (context) => {
			return await _obtainFolios({ context, rut, docType, returnInitialDate: true })
		}
	)
}

FoliosService.getMaxFolioNumber = async ({ certFile, certPass, docType, rut, dv, env }) => {
	return await SiiAuthService.certLoginWrapper('getMaxFolioNumber', certFile, certPass, async (context) => {
		const page = await PupService.resetContext(context)
		page.on('dialog', async (dialog) => {
			await dialog.accept()
		})

		try {
			let url = 'https://palena.sii.cl/cvc_cgi/dte/rf_reobtencion1_folios'
			if (env !== 'prod') {
				url = 'https://maullin.sii.cl/cvc_cgi/dte/rf_reobtencion1_folios'
			}
			await page.goto(url, {
				waitUntil: 'networkidle0',
				timeout: 30000,
			})
			await page.waitForSelector('input[name="RUT_EMP"]')
			await page.type('input[name="RUT_EMP"]', rut)
			await page.type('input[name="DV_EMP"]', dv)
			await page.waitForSelector('select[name="COD_DOCTO"]')
			await page.select('select[name="COD_DOCTO"]', String(docType))
			await page.waitForSelector('input[name="ACEPTAR"][type="submit"][value="Consultar"]')
			await page.click('input[name="ACEPTAR"][type="submit"][value="Consultar"]')
			await page.waitForSelector('table[border="1"]')
			const folioFinal = await page.evaluate(() => {
				const primeraFila = document.querySelector('table[border="1"] tr:nth-child(2)')
				if (!primeraFila) return null
				const celdas = primeraFila.querySelectorAll('td')
				if (celdas.length < 4) return null
				const folioFinal = celdas[3].textContent.trim()
				return parseInt(folioFinal)
			})

			return folioFinal || 0
		} catch (err) {
			const scrapperError = err.isScrapperError
				? err
				: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

			err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
			throw await scrapperError.withPageInfo(page, `get_number_range_folios_elderly_${rut}_${docType}`)
		}
	})
}

module.exports = FoliosService


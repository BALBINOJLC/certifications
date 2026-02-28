const { splitRut } = require('../utils/rut-helpers')
const {
	devlog,
	sleep,
	catchAndRetry,
	stop,
	extractZippedFile,
	clickBtnByText,
	waitForElementWithText,
	parseCsv,
	clickAndDownloadHelper,
} = require('../utils/helpers')
const PupService = require('./pup-service')
const SiiAuthService = require('./sii-auth-service')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')

const DocumentCollectorService = {}

// para resolver problemas de eslint con puppeteer
const document = null
const window = null

async function _raceWithErrorModal(page, ...promises) {
	return await Promise.race([
		...promises,
		page
			.waitForFunction(() => {
				return !!document.querySelector('#alert-modal.in')
			})
			.then(() => 'error_modal')
			.catch(() => false),
	])
}

async function _waitForTableFilters(page, _attempts = 3) {
	let loaded = false
	do {
		loaded = await _raceWithErrorModal(
			page,
			page
				.waitForSelector('select[ng-model="rut"] option[ng-repeat]')
				.then(() => true)
				.catch(() => false)
		)
		if (loaded === 'error_modal' || loaded === false) {
			if (--_attempts <= 0) {
				throw new Error('No se pudo cargar la tabla de documentos luego de 3 intentos')
			}
			await sleep(1000)
			await page.reload()
		}
	} while (loaded !== true)
}

async function _applyTableFilters(page, rut, month, year, waitForLoad, _attempt = 0) {
	const [rutNum, rutDv] = splitRut(rut)

	await page.waitForSelector('form[name="formContribuyente"]', { timeout: 10000 })
	await _waitForTableFilters(page)

	await page.evaluate(
		(params) => {
			const selectRut = document.querySelector('select[ng-model="rut"]')
			const options = Array.from(selectRut.options)
			const optionToSelect = options.find(
				(option) => option.textContent.trim().replace('-', '') === params.rutBuscado
			)

			if (optionToSelect) {
				selectRut.value = optionToSelect.value
				selectRut.dispatchEvent(new Event('change', { bubbles: true }))
			} else {
				throw new Error(`No se encontró la empresa con RUT ${params.rutBuscado}`)
			}

			const selectMes = document.querySelector('select[ng-model="periodoMes"]')
			selectMes.value = params.month.padStart(2, '0')
			selectMes.dispatchEvent(new Event('change', { bubbles: true }))
			const selectAnho = document.querySelector('select[ng-model="periodoAnho"]')
			selectAnho.value = params.year.toString()
			selectAnho.dispatchEvent(new Event('change', { bubbles: true }))

			const scope = window.angular.element(document.querySelector('[ng-submit]')).scope()

			scope.$apply(() => {
				scope.rut = selectRut.value
				scope.periodoMes = selectMes.value
				scope.periodoAnho = selectAnho.value
				scope.consultarFiltro(scope.rut, scope.periodoMes, scope.periodoAnho)
			})
		},
		{ rutBuscado: `${rutNum}${rutDv}`, month, year }
	)

	let raceResult = await _raceWithErrorModal(
		page,
		waitForElementWithText(
			page,
			':not(.ng-hide)[ng-show]',
			'no hay documentos registrados para el periodo seleccionado'
		)
			.then(() => 'no_data')
			.catch(() => false),
		waitForLoad()
			.then(() => true)
			.catch(() => false)
	)

	if (raceResult === 'error_modal' || raceResult === false) {
		if (_attempt > 3) throw new Error('No se pudo cargar la tabla de documentos luego de 3 intentos')
		// reload page
		await page.reload()
		return await _applyTableFilters(page, rut, month, year, waitForLoad, _attempt + 1)
	} else {
		return raceResult
	}
}

async function _waitLoadingDialog(page) {
	await sleep(1000)
	await page.waitForFunction(() => {
		// esperamos a que #esperaDialog ya no tenga la clase 'in'
		return !document.querySelector('#esperaDialog.in')
	})
	await sleep(1000)
}

async function _initDocumentsPage({ page, rut, month, year, type }) {
	await _applyTableFilters(page, rut, month, year, async () => {
		await page.waitForSelector('div[ng-show="(datos)"]')
		await page.waitForSelector(`a[href="#${type}/"]`)
	})

	await sleep(1000)
	await catchAndRetry(3, 1000, async () => {
		await page.click(`a[href="#${type}/"]`)
		const text = type === 'compra' ? 'RESUMEN REGISTRO DE COMPRAS' : 'RESUMEN REGISTRO DE VENTAS'
		await waitForElementWithText(page, 'h5', text, { timeout: 120000 })
	})

	await _waitLoadingDialog(page)

	const loadTableResult = await Promise.race([
		waitForElementWithText(page, 'h3.panel-title', 'Resúmenes por tipo de documento')
			.then(() => {
				return Promise.race([
					waitForElementWithText(page, 'table.ng-scope', 'Tipo Documento')
						.then(() => true)
						.catch(() => false),
					waitForElementWithText(page, 'p.ng-scope', 'Sin información')
						.then(() => 'no_data')
						.catch(() => false),
				])
			})
			.catch(() => false),
		waitForElementWithText(page, 'div.alert.ng-scope', 'No hay información de')
			.then(() => 'no_data')
			.catch(() => false),
	])

	if (loadTableResult === false) throw new Error('Error al cargar la tabla')
	if (loadTableResult === 'no_data') return false
	return true
}

async function _extractDocumentsForMonth({
	rut,
	month,
	year,
	page,
	type,
	receivedCollector,
	issuedCollector,
}) {
	// type = 'compra' | 'venta'
	let initialized = await _initDocumentsPage({ page, rut, month, year, type })
	if (!initialized) return

	const hasReceipts =
		type == 'venta' &&
		(await page.evaluate(() => {
			return Array.from(
				document.querySelectorAll('table.ng-scope tbody tr[ng-repeat="row in resumenRegistro"]')
			).some((tr) => {
				const text = tr.querySelector('td a').textContent.toLowerCase().trim()
				return text.includes('(39)') || text.includes('(41)')
			})
		}))

	const docTypes = await page.evaluate(() => {
		// catch rows from tr[ng-repeat="row in resumenRegistro"]
		const trRows = Array.from(
			document.querySelectorAll('table.ng-scope tbody tr[ng-repeat="row in resumenRegistro"]')
		)
		return trRows
			.map((tr) => {
				return tr.querySelector('td a')?.getAttribute('href').split('/')[1]
			})
			.map((x) => parseInt(x || 0))
			.filter((x) => !!x && !isNaN(x) && [33, 34, 46, 56, 61].includes(x)) // exclude boletas
	})

	for (const docType of docTypes) {
		await page.evaluate((docType) => {
			var injector = window.angular.element(document).injector()
			var $state = injector.get('$state')
			var $rootScope = injector.get('$rootScope')

			$state.go('detalle', { tipoDoc: docType })
			$rootScope.$apply()
		}, docType)
		await _waitLoadingDialog(page)
		// wait for div.dataTables_scroll
		await page.waitForSelector('div.dataTables_scroll')
		const items = await page.evaluate(() => {
			return window.angular.element(document.querySelector('div.dataTables_scroll')).scope().detalles
		})

		for (const item of items) {
			/*
         {
            "dhdrCodigo": 8579172658,
            "dcvCodigo": 907053407,
            "dcvEstadoContab": null,
            "detCodigo": 9815194864,
            "detTipoDoc": 33,
            "detRutDoc": 77907897,
            "detDvDoc": "3",
            "detRznSoc": "ELABORACIÓN DE PIENSOS PREPARADOS PARA ANIMALES EMMANUEL BECQUART E.I.R.L.",
            "detNroDoc": 7184,
            "detFchDoc": "31/12/2025",
            "detFecAcuse": null,
            "detFecReclamado": null,
            "detFecRecepcion": "31/12/2025 10:01:52",
            "detMntExe": 0,
            "detMntNeto": 29990,
            "detMntActFijo": null,
            "detMntIVAActFijo": null,
            "detMntIVANoRec": null,
            "detMntCodNoRec": null,
            "detMntSinCredito": null,
            "detMntIVA": 5698,
            "detMntTotal": 35688,
            "detTasaImp": "19",
            "detAnulado": null,
            "detIVARetTotal": 0,
            "detIVARetParcial": 0,
            "detIVANoRetenido": 0,
            "detIVAPropio": 0,
            "detIVATerceros": 0,
            "detIVAUsoComun": null,
            "detLiqRutEmisor": 0,
            "detLiqDvEmisor": null,
            "detLiqValComNeto": 0,
            "detLiqValComExe": 0,
            "detLiqValComIVA": 0,
            "detIVAFueraPlazo": 0,
            "detTipoDocRef": 0,
            "detFolioDocRef": null,
            "detExpNumId": null,
            "detExpNacionalidad": null,
            "detCredEc": 0,
            "detLey18211": 0,
            "detDepEnvase": 0,
            "detIndSinCosto": 1,
            "detIndServicio": 0,
            "detMntNoFact": 0,
            "detMntPeriodo": 0,
            "detPsjNac": 0,
            "detPsjInt": 0,
            "detNumInt": null,
            "detCdgSIISucur": 0,
            "detEmisorNota": 0,
            "detTabPuros": null,
            "detTabCigarrillos": null,
            "detTabElaborado": null,
            "detImpVehiculo": null,
            "detTpoImp": null,
            "detTipoTransaccion": null,
            "detEventoReceptor": "P",
            "detEventoReceptorLeyenda": "Forma de pago contado",
            "cambiarTipoTran": false,
            "detPcarga": 202512,
            "descTipoTransaccion": "Del Giro",
            "totalDtoiMontoImp": 0,
            "totalDinrMontoIVANoR": null,
            "emisorAgresivo": false,
            "fechaActivacionAnotacion": null,
            "$$hashKey": "object:8797"
         }
         */
			const payload = {
				typeCode: parseInt(docType),
				rut: `${item.detRutDoc}-${item.detDvDoc}`,
				name: item.detRznSoc,
				// city: null,
				// address: null,
				// comuna: null,
				// giro: null,
				folio: item.detNroDoc,
				documentDate: _formatDate(item.detFchDoc),
				net: item.detMntNeto,
				exempt: item.detMntExe,
				iva: item.detMntIVA,
				total: item.detMntTotal,
				// details: [],
				// references: [{typeCode, folio}, ...],
				// paymentMethod: null,
			}

			if (docType == 33 || docType == 34) {
				payload.paymentMethod =
					item.detEventoReceptorLeyenda == 'Forma de pago contado' ? 'contado' : 'credito'
			}

			let collector = null
			if (docType == 46) {
				collector = type == 'compra' ? issuedCollector : receivedCollector
			} else if (docType == 61 || docType == 56) {
				if (item.detTipoDocRef && item.detFolioDocRef) {
					payload.references = [
						{
							typeCode: item.detTipoDocRef,
							folio: item.detFolioDocRef,
						},
					]
					if (item.detTipoDocRef == 46) {
						collector = type == 'compra' ? issuedCollector : receivedCollector
					} else {
						collector = type == 'compra' ? receivedCollector : issuedCollector
					}
				}
			} else {
				collector = type == 'compra' ? receivedCollector : issuedCollector
			}

			collector?.push(payload)
		}
	}

	if (hasReceipts) {
		let initialized = await _initDocumentsPage({ page, rut, month, year, type })
		if (!initialized) return
		await _downloadAndExtractReceipts({ page, issuedCollector })
	}
}

async function _downloadAndExtractReceipts({ page, issuedCollector }) {
	// Verificar si existe el botón de descarga de boletas
	try {
		await waitForElementWithText(page, 'button[ng-click]', 'Descargar Boletas Electronicas', {
			timeout: 10000,
		})
	} catch (e) {
		// devlog('No se encontró el botón para descargar boletas electrónicas')
		return
	}

	await clickBtnByText(page, 'Descargar Boletas Electronicas')
	// devlog('Clic en botón de descarga de boletas realizado')

	let clickResult = await Promise.race([
		waitForElementWithText(page, '#alert-modal.in', 'no hay boletas para descargar')
			.then(() => false)
			.catch(() => false),
		waitForElementWithText(page, '.modal-footer button', 'Confirmar')
			.then(() => true)
			.catch(() => false),
	])

	if (!clickResult) return

	await clickBtnByText(page, 'Confirmar', '.modal-footer')

	// Esperar a que se cargue la página de descargas diferidas
	await waitForElementWithText(page, 'button', 'Refrescar', { timeout: 10000 })

	// Hacer clic en el botón Refrescar
	await clickBtnByText(page, 'Refrescar')

	// Esperar y verificar si aparece el botón de descarga (puede requerir múltiples intentos)
	let btnFound = false
	let attempts = 0
	const maxAttempts = 10

	while (!btnFound && attempts < maxAttempts) {
		// Esperar un poco antes de verificar
		await page.waitForSelector('table.table-sm tbody tr[ng-repeat]')

		btnFound = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('table.table-sm tbody tr[ng-repeat]')).some((x) => {
				let textContent = String(x.textContent?.toLowerCase() || '')
				let btn =
					textContent.includes('terminada') &&
					textContent.includes('39,41') &&
					x.querySelector('button[ng-click*="bajarArchivo"]')

				if (btn) btn.setAttribute('custom', 'download-btn')
				return !!btn
			})
		})

		if (!btnFound) {
			await sleep(2000)
			await clickBtnByText(page, 'Refrescar')
		}

		attempts++
	}

	if (!btnFound) {
		devlog('No se encontró el botón de descarga después de varios intentos')
		return
	}

	await clickAndDownloadHelper(
		'collector_receipts',
		page,
		async () => {
			await page.evaluate(() => {
				document.querySelector('[custom="download-btn"]').click()
			})
		},
		async (filePath) => {
			if (!filePath) return
			const csvFilePath = await extractZippedFile(filePath)
			const rows = await parseCsv(csvFilePath)
			rows.forEach((row) => {
				// row example
				// {
				//    "Tipo Doc": "39",
				//    "RUT Receptor": "66666666-6",
				//    "Fecha Docto": "30/04/2025",
				//    "Fecha Venc.": "",
				//    "Indicador Servicio": "3",
				//    "Folio": "128",
				//    "Monto Neto": "12168",
				//    "Monto IVA": "2312",
				//    "Monto Exento": "0",
				//    "Monto Total": "14480"
				//  }
				issuedCollector.push({
					typeCode: parseInt(row['Tipo Doc']),
					rut: row['RUT Receptor'],
					documentDate: _formatDate(row['Fecha Docto']),
					folio: parseInt(row['Folio']),
					net: _toNumber(row['Monto Neto']),
					iva: _toNumber(row['Monto IVA']),
					exempt: _toNumber(row['Monto Exento']),
					total: _toNumber(row['Monto Total']),
				})
			})
		}
	)
}

DocumentCollectorService.collectAllForSeveralMonths = async function ({
	rut,
	fromMonth,
	toMonth,
	certFile,
	certPass,
	rutLogin,
	passLogin,
}) {
	const processMonthYear = []
	const receivedCollector = []
	const issuedCollector = []

	// fromMonth and toMonth are in format 'YYYY-MM'
	const [fromYear, fromMth] = fromMonth.split('-').map((x) => parseInt(x))
	const [toYear, toMth] = toMonth.split('-').map((x) => parseInt(x))

	let year = fromYear
	let month = fromMth

	while (year < toYear || (year === toYear && month <= toMth)) {
		processMonthYear.push({
			month: month.toString().padStart(2, '0'),
			year: year,
		})
		month++
		if (month > 12) {
			month = 1
			year++
		}
	}

	const credentials = { certFile, certPass, rutLogin, passLogin }
	await SiiAuthService.loginAnyWrapper('collector', credentials, async (context) => {
		const page = await context.newPage()
		await page.goto('https://www4.sii.cl/consdcvinternetui/#/index', {
			waitUntil: 'networkidle0',
		})

		let processingMonthYear = null
		try {
			for (const monthYear of processMonthYear) {
				processingMonthYear = monthYear
				for (const type of ['compra', 'venta']) {
					await _extractDocumentsForMonth({
						rut,
						month: monthYear.month,
						year: monthYear.year,
						page,
						type,
						receivedCollector,
						issuedCollector,
					})
				}
			}
		} catch (err) {
			devlog(err)
			let scErr = new ScrapperError(ErrorCodes.UNKNOWN, {
				stack: err.stack,
				displayError: 'Error al recolectar documentos',
			})
			throw await scErr.withPageInfo(
				page,
				`extractDocuments_${rut}_${processingMonthYear.month}_${processingMonthYear.year}`
			)
		} finally {
			await page.close()
		}
	})

	return {
		received: receivedCollector,
		issued: issuedCollector,
	}
}

// local helpers-----------------------------------------------------------------------
const _toNumber = (str) => {
	if (!str) return null
	str = str.trim().replace(/\./g, '')
	str = str.replace(/,/g, '.')
	return parseFloat(str)
}

const _formatDate = (date) => {
	if (!date) return null
	const [day, month, year] = date.trim().split('/')
	return `${year}-${month}-${day}`
}

module.exports = DocumentCollectorService


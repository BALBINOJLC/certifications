const PupService = require('./pup-service')
const { splitRut } = require('../utils/rut-helpers')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')
const { s3Bucket } = require('../utils/s3-bucket')
const { retryIt } = require('../utils/helpers')
const fs = require('fs/promises')
const fsSync = require('fs')
const xml2js = require('xml2js')
const document = null
const certificationService = {}
const uniq = require('lodash/uniq')
const path = require('path')
const SiiAuthService = require('./sii-auth-service')
const fsNotPromise = require('fs')
const moment = require('moment-timezone')

const convertXmlToBase64Automate = async (xmlPath) => {
	try {
		if (!xmlPath) {
			return null
		}

		return fsSync.readFileSync(xmlPath).toString('base64')
	} catch (err) {
		throw new Error(`Error al convertir XML a base64: ${err.message}`)
	}
}

const createOrObtainFoliosGeneral = async (context, rut, dte_contents, dtesType, actionType) => {
	const folios = {}
	const xmlPaths = []
	const [rutNumber, rutDv] = splitRut(rut)

	// Si no viene dtesType, usar todos los tipos por defecto
	const documentTypes = dtesType && dtesType.length > 0 ? dtesType : [33, 34, 39, 46, 52, 56, 61]

	// Iterar sobre los tipos de DTE
	for (const docType of documentTypes) {
		let xmlPath
		if (dtesType.length > 0 && actionType === 'validations_sending_sets_and_generating_pdf') {
			xmlPath = await certificationService.scraperSiiObtainFolios(
				context,
				rutNumber,
				rutDv,
				String(docType),
				[],
				dte_contents
			)
		} else {
			xmlPath = await certificationService.obtainFolios(
				context,
				rutNumber + '-' + rutDv,
				String(docType),
				false,
				[],
				dte_contents
			)
		}

		xmlPaths.push(xmlPath)

		// Construir el objeto de folios para este tipo de documento
		folios[docType] = {
			NroFolio: await obtainInitialFolio(xmlPath),
			xmlBase64: await convertXmlToBase64Automate(xmlPath),
			initialFolio: await obtainInitialFolio(xmlPath),
			endFolio: await obtainEndFolio(xmlPath),
		}
	}

	// Limpiar archivos temporales
	for (const xmlPath of xmlPaths) {
		if (xmlPath && fsSync.existsSync(xmlPath)) {
			fsSync.unlinkSync(xmlPath)
			fsSync.rmdirSync(path.dirname(xmlPath))
		}
	}

	return [folios]
}

certificationService.obtainFolios = async (
	context,
	rut,
	docType,

	returnInitialDate = false,
	alertMessages = [],
	dte_contents
) => {
	const page = await context.newPage()
	page.on('dialog', async (dialog) => {
		alertMessages.push(dialog.message())
		await dialog.accept()
	})
	const [rutNumber, rutDv] = splitRut(rut)
	try {
		await page.goto('https://maullin.sii.cl/cvc_cgi/dte/rf_reobtencion1_folios', {
			waitUntil: 'networkidle0',
			timeout: 30000,
		})
		// Wait and fill form fields
		await page.waitForSelector('input[name="RUT_EMP"]')
		await page.waitForSelector('input[name="DV_EMP"]')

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
		const xmlBase64 = fsSync.readFileSync(downloadedFile).toString('base64')
		// const xmlBase64 = Buffer.from(xmlContent, 'latin1').toString('base64')
		/* 	deleteFile() */

		return downloadedFile
	} catch (err) {
		if (returnInitialDate) {
			return null
		}

		if (err === 'create_folios') {
			return await certificationService.scraperSiiObtainFolios(
				context,
				rutNumber,
				rutDv,
				docType,
				alertMessages,
				dte_contents
			)
		}

		const scrapperError = err.isScrapperError
			? err
			: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

		err.displayError = uniq([err.displayError, ...alertMessages].filter(Boolean)).join(' | ')
		throw await scrapperError.withPageInfo(page, `obtain_folios_${rut}_${docType}`)
	}
}

certificationService.scraperSiiObtainFolios = async (
	context,
	rut,
	dv,
	typeDocument,
	alertMessages = [],
	dte_contents
) => {
	const page = await PupService.resetContext(context)
	try {
		const url = 'https://maullin.sii.cl/cvc_cgi/dte/of_solicita_folios'
		await page.goto(url, {
			waitUntil: 'networkidle0',
			timeout: 30000,
		})

		page.on('dialog', async (dialog) => {
			alertMessages.push(dialog.message())
			await dialog.accept()
		})
		// Wait and fill form fields
		await page.waitForSelector('input[name="RUT_EMP"]')
		await page.waitForSelector('input[name="DV_EMP"]')
		await page.type('input[name="RUT_EMP"]', rut)
		await page.type('input[name="DV_EMP"]', dv)

		// Use correct selector for Continue button
		await page.waitForSelector('input[name="ACEPTAR"][value="Continuar"]')
		await page.click('input[name="ACEPTAR"][value="Continuar"]')

		const raceResult = await Promise.race([
			page
				.waitForFunction(() => {
					return document.body.innerText.includes(
						'usted no está autorizado por la empresa para ingresar a esta opción'
					)
				})
				.then(() => 'not_authorized')
				.catch(() => false),
			page
				.waitForSelector('select[name="COD_DOCTO"]')
				.then(() => 'success')
				.catch(() => false),
		])

		if (raceResult === false)
			throw new Error('Tiempo de espera excedido al cargar la página de solicitud de folios.')
		if (raceResult === 'not_authorized') {
			throw new Error('No está autorizado por la empresa para ingresar a esta opción')
		}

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
		const codigoExiste = await page.evaluate((codigo) => {
			const selector = document.querySelector('select[name="COD_DOCTO"]')
			const options = Array.from(selector.options)
			/* 	const valores = options.map((opt) => opt.value) */
			return options.some((option) => option.value === codigo)
		}, typeDocument)

		if (!codigoExiste) {
			let opcionesDisponiblesStr = opcionesDisponibles
				.map((opt) => `${opt.value} (${opt.text})`)
				.join(' | ')
			throw new Error(
				`El código de documento ${typeDocument} no está disponible para selección. Opciones disponibles: ${opcionesDisponiblesStr}. Mensaje de alerta: ${alertMessages.join(' | ') || '-'}`
			)
		}

		// Select document type and wait for navigation
		await Promise.all([
			page.waitForNavigation({ waitUntil: 'networkidle0' }),
			page.select('select[name="COD_DOCTO"]', typeDocument),
		])

		// Wait for new form to load and both inputs to appear
		await page.waitForSelector('input[name="CANT_DOCTOS"]')
		let maxAutorizado = 20
		if (typeDocument !== '34' && typeDocument !== '52' && typeDocument !== '39') {
			await page
				.waitForSelector('input[name="MAX_AUTOR"]')
				.then(async () => {
					maxAutorizado = await page.$eval('input[name="MAX_AUTOR"]', (el) => el.value)
				})
				.catch(() => null)
		}
		if (maxAutorizado == 1) {
			throw 'max_folio_1'
		}

		// Enter maximum allowed folios
		await page.type('input[name="CANT_DOCTOS"]', String(Number(maxAutorizado) - 1))

		// Click "ACEPTAR" button and wait for navigation
		await Promise.all([
			page.waitForNavigation({ waitUntil: 'networkidle0' }),
			page.click('input[name="ACEPTAR"]'),
		])

		let resultRace = await Promise.race([
			page
				.waitForSelector('input[name="ACEPTAR"][type="submit"][value="Obtener Folios"]')
				.then(() => 'Obtener Folios')
				.catch(() => false),
			page
				.waitForSelector('input[name="ACEPTAR"][type="submit"][value="Confirmar Folio Inicial"]')
				.then(() => 'Confirmar Folio Inicial')
				.catch(() => false),
		])

		if (resultRace === 'Confirmar Folio Inicial') {
			await Promise.all([
				page.waitForNavigation({ waitUntil: 'networkidle0' }),
				page.click('input[name="ACEPTAR"][type="submit"][value="Confirmar Folio Inicial"]'),
			])
		}

		await Promise.all([
			page.waitForNavigation({ waitUntil: 'networkidle0' }),
			page.click('input[name="ACEPTAR"][type="submit"][value="Obtener Folios"]'),
		])

		// Wait for "Get Folios" button to be available and click

		// Wait for "AQUI" button to appear on new page
		await page.waitForSelector('input[name="ACEPTAR"][type="submit"][value="AQUI"]')

		// Configure download client
		const downloadPath = './data/' + rut + typeDocument + Date.now()
		if (!fsNotPromise.existsSync(downloadPath)) {
			fsNotPromise.mkdirSync(downloadPath, { recursive: true })
		}

		const cdpSession = await page.target().createCDPSession()
		await cdpSession.send('Page.setDownloadBehavior', {
			behavior: 'allow',
			downloadPath: downloadPath,
		})

		// Configure download promise
		const downloadPromise = new Promise((resolve) => {
			const checkDownload = setInterval(async () => {
				const files = fsNotPromise.readdirSync(downloadPath)
				const xmlFile = files.find((file) => file.endsWith('.xml'))
				if (xmlFile) {
					clearInterval(checkDownload)
					resolve(`${downloadPath}/${xmlFile}`)
				}
			}, 1000)

			setTimeout(() => {
				clearInterval(checkDownload)
				resolve(null)
			}, 30000)
		})

		// Click "AQUI" button and wait for download
		const xmlPath = await Promise.all([
			downloadPromise,
			page.click('input[name="ACEPTAR"][type="submit"][value="AQUI"]'),
		]).then(([filePath]) => filePath)

		if (!xmlPath) {
			throw new Error('No se pudo descargar el archivo XML después de 30 segundos')
		}

		return xmlPath
	} catch (err) {
		// console.log(err)
		if (err === 'max_folio_1') {
			// anular folios
			const rutNormal = rut + '-' + dv
			const annulateFolios = await certificationService.annulateFoliosTotals(
				context,
				rutNormal,
				dte_contents,
				typeDocument
			)
			if (annulateFolios) {
				return await certificationService.scraperSiiObtainFolios(
					context,
					rut,
					dv,
					typeDocument,
					alertMessages,
					dte_contents
				)
			}
		}
		const scrapperError = err.isScrapperError
			? err
			: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

		err.displayError = uniq([err.displayError, ...alertMessages].filter(Boolean)).join(' | ')
		throw await scrapperError.withPageInfo(page, `create_folios_${rut}_${typeDocument}`)
	}
}

const obtainInitialFolio = async (xmlPath) => {
	try {
		if (!xmlPath) {
			return null
		}
		const xmlContent = fsSync.readFileSync(xmlPath, 'utf-8')
		const parser = new xml2js.Parser()

		const result = await parser.parseStringPromise(xmlContent)
		const folioInicial = result.AUTORIZACION.CAF[0].DA[0].RNG[0].D[0]
		return parseInt(folioInicial)
	} catch (err) {
		console.error(`Error al leer el folio inicial de ${xmlPath}:`, err)
		return err
	}
}

const obtainEndFolio = async (xmlPath) => {
	try {
		if (!xmlPath) {
			return null
		}
		const xmlContent = fsSync.readFileSync(xmlPath, 'utf-8')
		const parser = new xml2js.Parser()

		const result = await parser.parseStringPromise(xmlContent)
		const folioFinal = result.AUTORIZACION.CAF[0].DA[0].RNG[0].H[0]
		return parseInt(folioFinal)
	} catch (err) {
		console.error(`Error al leer el folio inicial de ${xmlPath}:`, err)
		return err
	}
}
const cleanTextForFdc = (text) => {
	// Remover 'preciso' y comillas
	text = text.replace(/^preciso\s*['""]?/, '').replace(/['""]?$/, '')

	// Normalizar todos los tipos de espacios y caracteres especiales
	text = text
		// Manejar caracteres escapados
		.replace(/\\t/g, '\t')
		.replace(/\\r\\n/g, '\n')
		.replace(/\\n/g, '\n')
		.replace(/\\r/g, '\n')

		// Normalizar diferentes tipos de espacios Unicode
		.replace(/\u00A0/g, ' ') // Espacio no rompible
		.replace(/[\u2002-\u2005]/g, ' ') // Espacios tipográficos

		// Normalizar saltos de línea
		.replace(/\r\n/g, '\n')
		.replace(/\r/g, '\n')

		// Normalizar múltiples espacios y tabulaciones
		.replace(/\t+/g, '\t')
		.replace(/ +/g, ' ')

		// Limpiar líneas vacías múltiples
		.replace(/\n\s*\n+/g, '\n')
		.trim()

	return text
}
const normalizeTxtFileSetFdcAutomate = async (txtPath) => {
	try {
		let txtContent = fsSync.readFileSync(txtPath, 'utf8')
		txtContent = cleanTextForFdc(txtContent)
		const espacios = `[\\s\\t\\u00A0\\u2002-\\u2005]*`
		const numeroAtencion = txtContent.match(new RegExp(`NUMERO DE ATENCION:${espacios}(\\d+)`))?.[1]

		const detalleDte = {
			46: [],
			61: [],
			56: [],
		}

		// Procesar Factura de Compra (46)
		const facturaMatch = txtContent.match(
			new RegExp(
				`FACTURA DE COMPRA ELECTRONICA.*?ITEM${espacios}\\t+${espacios}CANTIDAD${espacios}\\t+${espacios}PRECIO UNITARIO(.*?)(?=CASO|$)`,
				's'
			)
		)

		if (facturaMatch) {
			const contenidoFactura = facturaMatch[1]
			const lineasProductos =
				contenidoFactura.match(
					new RegExp(
						`Producto ${espacios}\\d+${espacios}\\t+${espacios}\\d+${espacios}\\t+${espacios}\\d+`,
						'g'
					)
				) || []

			detalleDte[46] = lineasProductos.map((linea) => {
				const [, cantidad, precio] = linea.match(
					new RegExp(
						`Producto${espacios}\\d+${espacios}\\t+${espacios}(\\d+)${espacios}\\t+${espacios}(\\d+)`
					)
				)
				return {
					QtyItem: parseInt(cantidad),
					PrcItem: parseInt(precio),
				}
			})
		}

		// Procesar Nota de Crédito (61)
		const ncMatch = txtContent.match(
			new RegExp(
				`NOTA DE CREDITO ELECTRONICA.*?ITEM${espacios}\\t+${espacios}CANTIDAD${espacios}\\t(.*?)(?:LOS PRECIOS|CASO)`,
				's'
			)
		)

		if (ncMatch) {
			const contenidoNC = ncMatch[1]
			const lineasProductos =
				contenidoNC.match(new RegExp(`Producto${espacios}\\d+${espacios}\\t+${espacios}\\d+`, 'g')) || []

			detalleDte[61] = lineasProductos.map((linea) => {
				const cantidad = linea.match(new RegExp(`\\t+${espacios}(\\d+)`))[1]
				return {
					QtyItem: parseInt(cantidad),
				}
			})

			detalleDte[56] = detalleDte[61].map((item) => ({
				QtyItem: item.QtyItem,
			}))
		}

		const resultado = {
			success: true,
			detalleDte: detalleDte,
			caseTest: numeroAtencion,
		}

		return resultado
	} catch (error) {
		console.error('Error al normalizar el archivo:', error)

		// Intentar eliminar el archivo incluso si hubo error en el procesamiento
		try {
			fs.unlinkSync(txtPath)
			console.log(`Archivo eliminado después de error: ${txtPath}`)
		} catch (deleteError) {
			console.error(`Error al eliminar el archivo ${txtPath}:`, deleteError)
		}

		return {
			success: false,
			error: error.message,
		}
	}
}

certificationService.normalizeTxtFileSetExentaAutomate = async (txtPath) => {
	let txtContent = fsSync.readFileSync(txtPath, 'utf8')
	txtContent = limpiarTexto(txtContent)
	const espacios = `[\\s\\t\\u00A0\\u2002-\\u2005]*`

	// Extraer el número de atención
	const numeroAtencion = txtContent.match(new RegExp(`NUMERO DE ATENCI�N:${espacios}(\\d+)`))?.[1]

	const detalleDte = {
		34: [], // Factura No Afecta o Exenta Electrónica
		61: [], // Nota de Crédito
		56: [], // Nota de Débito
	}

	// Procesar casos individuales
	const casos = txtContent.split(/CASO\s+\d+-\d+/)

	casos.forEach((caso) => {
		// Identificar tipo de documento
		const tipoDoc = caso.match(/DOCUMENTO\s+(.*?)(?=\n)/)?.[1]?.trim()

		if (tipoDoc) {
			// Procesar Factura No Afecta o Exenta Electrónica (34)
			if (tipoDoc.includes('FACTURA NO AFECTA O EXENTA ELECTRONICA')) {
				const lineas = caso.split('\n').filter((l) => l.trim())
				const productos = []

				for (const linea of lineas) {
					const matches = linea.match(/(\d+).*?(\d+)/)
					if (matches && !linea.includes('ITEM') && !linea.includes('DOCUMENTO')) {
						productos.push({
							QtyItem: parseInt(matches[1]),
							PrcItem: parseInt(matches[2]),
						})
					}
				}

				if (productos.length > 0) {
					detalleDte[34].push(productos)
				}
			}
		}
	})

	// Procesar Nota de Crédito (61) - procesar por casos individuales
	const casosNC = txtContent.split(/CASO\s+\d+-\d+/)
	casosNC.forEach((caso) => {
		if (
			caso.includes('\nRAZON REFERENCIA\tMODIFICA MONTO\nITEM\tVALOR UNITARIO\nHORAS PROGRAMADOR') ||
			caso.includes(
				'\nRAZON REFERENCIA\tMODIFICA MONTO\nITEM\tVALOR UNITARIO\nCAPACITACION USO CIGUE�ALES'
			)
		) {
			const lineas = caso.split('\n')
			const productos = []

			for (const linea of lineas) {
				const match = linea.match(/(\d+)/)
				if (linea.includes('HORAS PROGRAMADOR') || linea.includes('CAPACITACION USO CIGUE�ALES')) {
					productos.push({
						PrcItem: parseInt(match[1]),
					})
				}
			}

			if (productos.length > 0) {
				detalleDte[61].push(productos)
			}
		}
	})

	// Procesar Nota de Débito (56) - solo el caso que tiene ITEM y VALOR UNITARIO
	const casosND = txtContent.split(/CASO\s+\d+-\d+/)
	casosND.forEach((caso) => {
		if (caso.includes('\nRAZON REFERENCIA\tMODIFICA MONTO\nITEM\tVALOR UNITARIO\nCAPACITACION USO PLC')) {
			// Normalizar saltos de línea
			const lineas = caso.replace(/\\n/g, '\n').split('\n')
			let foundHeader = false
			const productos = []

			for (const linea of lineas) {
				if (!foundHeader) {
					// Buscar el encabezado
					if (linea.includes('VALOR UNITARIO')) {
						foundHeader = true
					}
					continue
				}
				// Después del encabezado, buscar la(s) línea(s) con monto(s)
				const match = linea.match(/(\d+)/)
				if (match) {
					productos.push({ PrcItem: parseInt(match[1]) })
				}
			}

			if (productos.length > 0) {
				detalleDte[56] = [productos]
			}
		}
	})

	const resultado = {
		success: true,
		detalleDte: detalleDte,
		caseTest: numeroAtencion,
	}

	return resultado
}

// ... existing code ...

certificationService.normalizeTxtFileSetGdAutomate = async (txtPath) => {
	let txtContent = fsSync.readFileSync(txtPath, 'utf8')
	txtContent = limpiarTexto(txtContent)
	const espacios = `[\\s\\t\\u00A0\\u2002-\\u2005]*`

	// Extraer el número de atención
	const numeroAtencion = txtContent.match(new RegExp(`NUMERO DE ATENCI�N:${espacios}(\\d+)`))?.[1]

	// Estructura para almacenar los casos de Guía de Despacho
	const detalleDte = {
		52: [], // Guía de Despacho Electrónica
	}

	// Procesar casos individuales - usar una expresión que capture el número de caso
	const casosMatches = txtContent.matchAll(/CASO\s+(\d+-\d+)\s*\n={10,}\s*\n(.*?)(?=CASO\s+\d+-\d+|$)/gs)

	for (const match of casosMatches) {
		const numeroCaso = match[1]
		const caso = match[2]

		if (!caso.trim()) continue

		// Identificar tipo de documento
		const tipoDoc = caso.match(/DOCUMENTO\s+(.*?)(?=\n)/)?.[1]?.trim()

		if (tipoDoc && tipoDoc.includes('GUIA DE DESPACHO')) {
			// Extraer motivo del traslado
			const motivo = caso.match(/MOTIVO:\s*(.*?)(?=\n)/)?.[1]?.trim()

			// Extraer tipo de traslado (si existe)
			const trasladoPor = caso.match(/TRASLADO POR:\s*(.*?)(?=\n)/)?.[1]?.trim()

			// Procesar items - buscar la sección de items específicamente
			const productos = []

			// Buscar la línea que contiene "ITEM" y "CANTIDAD"
			const lineas = caso.split('\n')
			let encontroHeaderItems = false

			for (const linea of lineas) {
				// Buscar el header de items
				if (linea.includes('ITEM') && linea.includes('CANTIDAD')) {
					encontroHeaderItems = true
					continue
				}

				// Si encontramos el header, procesar las líneas siguientes
				if (encontroHeaderItems && linea.trim()) {
					// Buscar patrones de items con cantidad y precio
					const matchConPrecio = linea.match(/ITEM\s+(\d+)\s+(\d+)\s+(\d+)/)
					const matchSinPrecio = linea.match(/ITEM\s+(\d+)\s+(\d+)/)

					if (matchConPrecio) {
						// Caso con cantidad y precio unitario
						productos.push({
							QtyItem: parseInt(matchConPrecio[2]),
							PrcItem: parseInt(matchConPrecio[3]),
						})
					} else if (matchSinPrecio) {
						// Caso solo con cantidad (sin precio unitario)
						productos.push({
							QtyItem: parseInt(matchSinPrecio[2]),
						})
					}
				}
			}

			if (productos.length > 0) {
				detalleDte[52].push({
					numeroCaso: numeroCaso,
					motivo: motivo,
					trasladoPor: trasladoPor,
					productos: productos,
				})
			}
		}
	}

	const resultado = {
		success: true,
		detalleDte: detalleDte,
		caseTest: numeroAtencion,
	}

	return resultado
}

// ... existing code ...

certificationService.normalizeTxtFileSetBasic = async (txtPath) => {
	let txtContent = fsSync.readFileSync(txtPath, 'utf8')
	txtContent = limpiarTexto(txtContent)
	const espacios = `[\\s\\t\\u00A0\\u2002-\\u2005]*`

	// Extraer el número de atención
	const numeroAtencion = txtContent.match(new RegExp(`NUMERO DE ATENCION:${espacios}(\\d+)`))?.[1]

	const detalleDte = {
		33: [], // Factura Electrónica
		61: [], // Nota de Crédito
		56: [], // Nota de Débito
		libroCompra: [],
	}

	// Procesar casos individuales
	const casos = txtContent.split(/CASO\s+\d+-\d+/)

	casos.forEach((caso) => {
		// Identificar tipo de documento
		const tipoDoc = caso.match(/DOCUMENTO\s+(.*?)(?=\n)/)?.[1]?.trim()

		if (tipoDoc) {
			// Procesar Factura Electrónica (33)
			const items = caso.match(/ITEM.*?CANTIDAD.*?PRECIO UNITARIO(.*?)(?=CASO|$)/s)?.[1]
			if (items) {
				const lineas = items.split('\n').filter((l) => l.trim())
				const productos = lineas
					.map((linea) => {
						// Modificamos la expresión regular para capturar también el descuento
						const matches = linea.match(/(\d+)\s+(\d+)(?:\s+(\d+)%)?/)
						if (matches) {
							return {
								QtyItem: parseInt(matches[1]),
								PrcItem: parseInt(matches[2]),
								// Si hay descuento, lo agregamos, si no, será 0
								DscItem: matches[3] ? parseInt(matches[3]) : 0,
							}
						}
						return null
					})
					.filter((item) => item)

				detalleDte[33].push({
					items: productos,
					// Mantenemos el descuento global si existe
					descuentos: caso.includes('DESCUENTO GLOBAL')
						? parseInt(caso.match(/DESCUENTO GLOBAL.*?(\d+)%/)?.[1])
						: 0,
				})
			}
		}
	})

	// Procesar Nota de Crédito (61)
	// Procesar Nota de Crédito (61)
	const ncMatch = txtContent.match(
		new RegExp(`NOTA DE CREDITO ELECTRONICA.*?ITEM${espacios}\\t+${espacios}CANTIDAD(.*?)(?=CASO|$)`, 's')
	)

	if (ncMatch) {
		const contenidoNC = ncMatch[1]
		const lineasProductos =
			contenidoNC.match(new RegExp(`.*?AFECTO${espacios}\\t+${espacios}\\d+`, 'g')) || []

		detalleDte[61] = lineasProductos.map((linea) => {
			const cantidad = linea.match(new RegExp(`\\t+${espacios}(\\d+)`))[1]
			return {
				QtyItem: parseInt(cantidad),
			}
		})
	}

	// Procesar Nota de Débito (56)
	const ndMatch = txtContent.match(new RegExp(`NOTA DE DEBITO ELECTRONICA.*?REFERENCIA(.*?)(?=CASO|$)`, 's'))

	if (ndMatch) {
		detalleDte[56] = [
			{
				referencia: ndMatch[1].trim(),
			},
		]
	}

	const libroComprasMatch = txtContent.match(
		new RegExp(`SET LIBRO DE COMPRAS.*?MONTO EXENTO\\s+MONTO AFECTO\\n={10,}\\n(.*?)(?=\\n={10,}|$)`, 's')
	)

	if (libroComprasMatch) {
		const contenidoLibro = libroComprasMatch[1]
		// Dividir por líneas y agrupar de a 3 (tipo/folio, observaciones, montos)
		const lineas = contenidoLibro.split('\n').filter((l) => l.trim())
		const documentosPorTipo = {
			facturaElectronica: [],
			factura: [],
			notaCredito: [],
			facturaCompra: [],
		}

		for (let i = 0; i < lineas.length; i += 3) {
			if (i + 2 < lineas.length) {
				// Primera línea: tipo y folio
				const tipoFolioMatch = lineas[i].match(/([A-Z\s]+[A-Z])\s+(\d+)/)
				// Segunda línea: observaciones
				const observaciones = lineas[i + 1].trim()
				// Tercera línea: montos (exento y afecto)
				const montosMatch = lineas[i + 2].trim().match(/(\d+)?\s*(\d+)?/)

				if (tipoFolioMatch) {
					const tipoDoc = tipoFolioMatch[1].trim()
					const documento = {
						folio: parseInt(tipoFolioMatch[2]),
						observaciones: observaciones,
						montoExento: montosMatch && montosMatch[1] ? parseInt(montosMatch[1]) : 0,
						montoAfecto: montosMatch && montosMatch[2] ? parseInt(montosMatch[2]) : 0,
					}

					// Clasificar según el tipo de documento
					if (tipoDoc.includes('FACTURA ELECTRONICA')) {
						documentosPorTipo.facturaElectronica.push(documento)
					} else if (tipoDoc === 'FACTURA') {
						documentosPorTipo.factura.push(documento)
					} else if (tipoDoc.includes('NOTA DE CREDITO')) {
						documentosPorTipo.notaCredito.push(documento)
					} else if (tipoDoc.includes('FACTURA DE COMPRA')) {
						documentosPorTipo.facturaCompra.push(documento)
					}
				}
			}
		}

		detalleDte.libroCompra = {
			numeroAtencion: txtContent.match(/LIBRO DE COMPRAS.*?NUMERO DE ATENCION:\s*(\d+)/)?.[1],
			facturaElectronica: documentosPorTipo.facturaElectronica,
			factura: documentosPorTipo.factura,
			notaCredito: documentosPorTipo.notaCredito,
			facturaCompra: documentosPorTipo.facturaCompra,
		}
	}

	const resultado = {
		detalleDte,
		caseTest: numeroAtencion,
	}
	return resultado
}
const limpiarTexto = (texto) => {
	// Remover 'preciso' y comillas
	texto = texto.replace(/^preciso\s*['""]?/, '').replace(/['""]?$/, '')

	// Normalizar todos los tipos de espacios y caracteres especiales
	texto = texto
		// Manejar caracteres escapados
		.replace(/\\t/g, '\t')
		.replace(/\\r\\n/g, '\n')
		.replace(/\\n/g, '\n')
		.replace(/\\r/g, '\n')

		// Normalizar diferentes tipos de espacios Unicode
		.replace(/\u00A0/g, ' ') // Espacio no rompible
		.replace(/[\u2002-\u2005]/g, ' ') // Espacios tipográficos

		// Normalizar saltos de línea
		.replace(/\r\n/g, '\n')
		.replace(/\r/g, '\n')

		// Normalizar múltiples espacios y tabulaciones
		.replace(/\t+/g, '\t')
		.replace(/ +/g, ' ')

		// Limpiar líneas vacías múltiples
		.replace(/\n\s*\n+/g, '\n')
		.trim()

	return texto
}

const obtainSetsTestCertificationAutomate = async (
	certificateObject,
	rut,
	dv,
	typeSet,
	alertMessages = []
) => {
	return await SiiAuthService.certLoginWrapper(
		'certification',
		certificateObject.file,
		certificateObject.pass,
		async (context) => {
			let page = await PupService.resetContext(context)
			try {
				const url = 'https://maullin.sii.cl/cvc_cgi/dte/pe_generar'
				await page.goto(url, {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})
				page.on('dialog', async (dialog) => {
					alertMessages.push(dialog.message())
					await dialog.accept()
				})
				await page.waitForSelector('input[name="RUT_EMP"]')
				await page.type('input[name="RUT_EMP"]', rut)
				await page.type('input[name="DV_EMP"]', dv)
				await new Promise((resolve) => setTimeout(resolve, 1000))

				await Promise.all([
					page.click('input[name="ACEPTAR"]'),
					page.waitForNavigation({ waitUntil: 'networkidle0' }),
				])
				await new Promise((resolve) => setTimeout(resolve, 1000))

				if (typeSet === 'FDC') {
					await page.evaluate(() => {
						document.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false))
						const checkbox = document.querySelector(`input[name="SET72"]`)
						if (checkbox) checkbox.checked = true
					})
				}

				if (typeSet === 'BASIC') {
					await page.evaluate(() => {
						document.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false))
						const checkbox = document.querySelector(`input[name="SET01"]`)
						if (checkbox) checkbox.checked = true
					})
				}

				if (typeSet === 'FDC') {
					await page.evaluate(() => {
						document.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false))
						const checkbox = document.querySelector(`input[name="SET72"]`)
						if (checkbox) checkbox.checked = true
					})
				}

				if (typeSet === 'EXC') {
					await page.evaluate(() => {
						document.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false))
						const checkbox = document.querySelector(`input[name="SET06"]`)
						if (checkbox) checkbox.checked = true
					})
				}

				if (typeSet === 'GD') {
					await page.evaluate(() => {
						document.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false))
						const checkbox = document.querySelector(`input[name="SET03"]`)
						if (checkbox) checkbox.checked = true
					})
				}

				const downloadPath = './data/txt-set-fdc' + rut + '-' + dv
				if (!fsSync.existsSync(downloadPath)) {
					fsSync.mkdirSync(downloadPath, { recursive: true })
				}

				fsSync.readdirSync(downloadPath).forEach((file) => {
					if (file.endsWith('.txt')) {
						fsSync.unlinkSync(`${downloadPath}/${file}`)
					}
				})

				const cdpSession = await page.target().createCDPSession()
				await cdpSession.send('Page.setDownloadBehavior', {
					behavior: 'allow',
					downloadPath: downloadPath,
				})

				const downloadPromise = new Promise((resolve) => {
					let lastModifiedTime = Date.now()

					const checkDownload = setInterval(async () => {
						const files = fsSync
							.readdirSync(downloadPath)
							.filter((file) => file.endsWith('.txt'))
							.map((file) => ({
								name: file,
								path: `${downloadPath}/${file}`,
								mtime: fsSync.statSync(`${downloadPath}/${file}`).mtimeMs,
							}))
							.filter((file) => file.mtime > lastModifiedTime)
							.sort((a, b) => b.mtime - a.mtime)

						if (files.length > 0) {
							clearInterval(checkDownload)
							resolve(files[0].path)
						}
					}, 1000)

					setTimeout(() => {
						clearInterval(checkDownload)
						resolve(null)
					}, 30000)
				})

				const txtPath = await Promise.all([
					downloadPromise,
					page.click('input[value="Bajar Nuevo Set"]'),
				]).then(([filePath]) => filePath)

				let txtNormalized

				if (typeSet === 'FDC') {
					txtNormalized = await normalizeTxtFileSetFdcAutomate(txtPath)
					if (fsSync.existsSync(txtPath)) {
						fsSync.unlinkSync(txtPath)
					}
				}

				if (typeSet == 'BASIC') {
					txtNormalized = await certificationService.normalizeTxtFileSetBasic(txtPath)
					if (fsSync.existsSync(txtPath)) {
						fsSync.unlinkSync(txtPath)
					}
				}

				if (typeSet === 'EXC') {
					txtNormalized = await certificationService.normalizeTxtFileSetExentaAutomate(txtPath)
					if (fsSync.existsSync(txtPath)) {
						fsSync.unlinkSync(txtPath)
					}
				}

				if (typeSet === 'GD') {
					txtNormalized = await certificationService.normalizeTxtFileSetGdAutomate(txtPath)
					if (fsSync.existsSync(txtPath)) {
						/* fsSync.unlinkSync(txtPath) */
					}
				}

				return txtNormalized
			} catch (error) {
				const scrapperError = error.isScrapperError
					? error
					: new ScrapperError(ErrorCodes.UNKNOWN, { stack: error.stack })

				error.displayError = uniq([error.displayError].filter(Boolean)).join(' | ')
				throw await scrapperError.withPageInfo(page, `create_folios_${rut}_${typeSet}`)
			}
		}
	)
}

const getPdfConverterPath = async (pdfBase64, fileName = null) => {
	// Si no te pasan un nombre, generamos uno único
	if (!fileName) {
		fileName = `pdf_${Date.now()}.pdf`
	}
	const pdfPath = path.join('./data', fileName)

	// Decodificamos el base64 y lo guardamos como archivo PDF
	const buffer = Buffer.from(pdfBase64, 'base64')
	fsSync.writeFileSync(pdfPath, buffer)
	console.log('SE CREO EL ARCHIVO PDF', pdfPath)
	return pdfPath
}

//Subida de muestras impresa
const uploadPrintedSamples = async (context, rut, dv, rutsupplier, dvsupplier, pdfsArray) => {
	let page = null
	try {
		page = await PupService.resetContext(context)
		const url = 'https://www4.sii.cl/pdfdteInternet/'
		await page.goto(url, {
			waitUntil: 'networkidle0',
			timeout: 30000,
		})

		// Esperar a que los campos estén disponibles
		await page.waitForSelector('#x-auto-45-input') // Primer RUT
		await page.waitForSelector('#x-auto-48-input') // Primer DV
		await page.waitForSelector('#x-auto-56-input') // Segundo RUT
		await page.waitForSelector('#x-auto-59-input') // Segundo DV

		// Rellenar RUT y DV de la empresa
		await page.type('#x-auto-45-input', rut)
		await page.type('#x-auto-48-input', dv)

		// Pequeña pausa antes de hacer click
		await new Promise((resolve) => setTimeout(resolve, 3000))

		// Click en el botón "Rut"
		await page.evaluate(() => {
			const buttons = Array.from(document.querySelectorAll('button, input[type="button"]'))
			const rutButton = buttons.find(
				(button) => button.textContent?.includes('Rut') || button.value?.includes('Rut')
			)
			if (rutButton) rutButton.click()
		})

		// Esperar un momento para que se procese el primer click
		await new Promise((resolve) => setTimeout(resolve, 3000))

		const buttonYes = await page.evaluate(() => {
			const buttons = Array.from(document.querySelectorAll('button.x-btn-text'))
			const siButton = buttons.find((button) => button.textContent.trim() === 'Sí')
			if (siButton) siButton.click()
		})

		await new Promise((resolve) => setTimeout(resolve, 3000))
		if (buttonYes) {
			// Esperar un momento para que se procese la confirmación
			await new Promise((resolve) => setTimeout(resolve, 3000))
		}

		// Rellenar RUT y DV del proveedor
		await page.type('#x-auto-56-input', rutsupplier)
		await page.type('#x-auto-59-input', dvsupplier)

		// Pequeña pausa antes de hacer click
		await new Promise((resolve) => setTimeout(resolve, 3000))

		// Click en el botón "Consultar"
		await page.evaluate(() => {
			const buttons = Array.from(document.querySelectorAll('button, input[type="button"]'))
			const consultarButton = buttons.find(
				(button) => button.textContent?.includes('Consultar') || button.value?.includes('Consultar')
			)
			if (consultarButton) consultarButton.click()
		})

		await new Promise((resolve) => setTimeout(resolve, 3000))

		const crearExists = await page.evaluate(() => {
			const buttons = Array.from(document.querySelectorAll('button.x-btn-text'))
			const crearButton = buttons.find((button) => button.textContent.includes('Crear'))
			if (crearButton) {
				crearButton.click()
				return true
			}
			return false
		})

		if (!crearExists) {
			await new Promise((resolve) => setTimeout(resolve, 3000))
		}

		// Buscar el input file que aparece después de hacer clic
		const fileInput = await page.$('input[type="file"].gwt-FileUpload')
		if (fileInput) {
			await page.waitForSelector('.x-grid3-body')

			// Evalúa en el navegador
			const allChecked = await page.evaluate(() => {
				// Selecciona todas las filas de la tabla
				const rows = document.querySelectorAll('.x-grid3-row')
				for (const row of rows) {
					// Selecciona todas las celdas que contienen los checks (puedes ajustar el selector si cambia)
					const checkCells = row.querySelectorAll(
						'td .x-grid3-cell-inner span[style*="background-image"]'
					)
					// Si no hay 4 checks (Timbre, Caf, Ted, Validacion), retorna false
					if (checkCells.length < 4) return false
					// Verifica que todos los checks sean el "ok"
					for (const cell of checkCells) {
						if (!cell.style.backgroundImage.includes('result-ok.gif')) {
							return false
						}
					}
				}
				return true
			})

			if (allChecked) {
				await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('button.x-btn-text'))
					const enviarButton = buttons.find((button) => button.textContent.trim() === 'Enviar al SII')
					if (enviarButton) {
						enviarButton.click()
						console.log('Se hizo clic en Enviar al SII')
					} else {
						console.error('No se encontró el botón Enviar al SII')
					}
				})
				await new Promise((resolve) => setTimeout(resolve, 2000))
				return {
					success: true,
					message: 'Todos los documentos están validados correctamente.',
				}
			}
			await new Promise((resolve) => setTimeout(resolve, 5000))
			// Subir los archivos
			let pdfPathsDelete = []
			for (const pdfKey of pdfsArray) {
				try {
					const pdfPath = await getPdfConverterPath(pdfKey)
					// Hacer clic en seleccionar archivos para cada archivo
					await new Promise((resolve) => setTimeout(resolve, 6000))
					await page.evaluate(() => {
						const seleccionarDiv = document.querySelector('div[style*="seleccionar-archivos-2.png"]')
						if (seleccionarDiv) {
							seleccionarDiv.click()
						}
					})

					// Esperar un momento antes de subir el archivo
					await new Promise((resolve) => setTimeout(resolve, 1000))

					// Subir el archivo
					const fileInput = await page.$('input[type="file"].gwt-FileUpload')
					if (fileInput) {
						await new Promise((resolve) => setTimeout(resolve, 2000))
						await fileInput.uploadFile(pdfPath)
						// Esperar 1 segundo entre cada archivo
						await new Promise((resolve) => setTimeout(resolve, 2000))
						console.log(`Archivo ${pdfPath} procesado`)
					}
					pdfPathsDelete.push(pdfPath)
				} catch (error) {
					console.error(`Error al subir ${pdfKey}: ${error.message}`)
					throw error
				}
			}

			// Esperar un momento después de cargar todos los archivos
			await new Promise((resolve) => setTimeout(resolve, 15000))

			// Hacer clic en el botón "Enviar al SII"
			await page.evaluate(() => {
				// Buscar el botón usando un selector más específico
				const enviarButton = document.querySelector('button.x-btn-text[style*="width: 83px"]')
				if (enviarButton) {
					console.log('Botón Enviar al SII encontrado')
					enviarButton.click()
					console.log('Se hizo clic en Enviar al SII')
				} else {
					// Si no lo encuentra, intentar con el texto
					const buttons = Array.from(document.querySelectorAll('button.x-btn-text'))
					const enviarButton = buttons.find(
						(button) =>
							button.textContent.trim() === 'Enviar al SII' ||
							button.textContent.includes('Enviar al SII')
					)
					if (enviarButton) {
						console.log('Botón Enviar al SII encontrado por texto')
						enviarButton.click()
						console.log('Se hizo clic en Enviar al SII')
					} else {
						console.error('No se encontró el botón Enviar al SII')
						// Imprimir todos los botones disponibles para debug
						const allButtons = Array.from(document.querySelectorAll('button.x-btn-text'))
						console.log(
							'Botones disponibles:',
							allButtons.map((btn) => btn.textContent.trim())
						)
					}
				}
			})
			// Esperar un momento después del clic
			await new Promise((resolve) => setTimeout(resolve, 2000))

			// Verificar si el clic tuvo efecto

			for (const pdfPath of pdfPathsDelete) {
				if (fsSync.existsSync(pdfPath)) {
					fsSync.unlinkSync(pdfPath)
					console.log(`Archivo temporal eliminado: ${pdfPath}`)
				}
			}
		}

		//Vamos a buscar
		return {
			success: true,
			message: 'Prueba mandada correctamente',
		}
	} catch (error) {
		const scrapperError = error.isScrapperError
			? error
			: new ScrapperError(ErrorCodes.UNKNOWN, { stack: error.stack })

		error.displayError = uniq([error.displayError].filter(Boolean)).join(' | ')
		throw await scrapperError.withPageInfo(page, `upload_printed_samples_${rut}-${dv}`)
	}
}

/* END FUNCTIONS */

/**** INSCRIPTION ****/
certificationService.createInscription = async ({ certFile, certPass, rut, dv }) => {
	let alertMessages = []
	return await SiiAuthService.certLoginWrapper('certification', certFile, certPass, async (context) => {
		const page = await PupService.resetContext(context)
		//Logica se inscripción de facturas en el mercado
		try {
			await page.goto('https://maullin.sii.cl/cvc_cgi/dte/pe_ingrut', {
				waitUntil: 'networkidle0',
				timeout: 30000,
			})

			page.on('dialog', async (dialog) => {
				alertMessages.push(dialog.message())
				await dialog.accept()
			})

			await page.waitForSelector('input[name="RUT_EMP"]')
			await page.waitForSelector('input[name="DV_EMP"]')
			await page.type('input[name="RUT_EMP"]', rut)
			await page.type('input[name="DV_EMP"]', dv)

			await page.waitForSelector('input[name="ACEPTAR"][value="Ingresar"]')
			await page.click('input[name="ACEPTAR"][value="Ingresar"]')

			await new Promise((resolve) => setTimeout(resolve, 5000))
			const pageContent = await page.evaluate(() => document.body.innerText)
			if (pageContent.includes('Sr. Contribuyente:')) {
				await page.waitForSelector('input[name="ACEPTAR"][value="Continuar"]')
				await page.click('input[name="ACEPTAR"][value="Continuar"]')
				await page.waitForNavigation({ waitUntil: 'networkidle0' })
			}
			await new Promise((resolve) => setTimeout(resolve, 5000))
			//rut_administrator y dv_administrator
			const adminRutInfo = await page.evaluate(() => {
				// Intentar múltiples selectores
				const selectors = ['#conAutenticaDatos', '[id*="conAutentica"]', '.autentica-datos']

				let rutElement = null
				for (const selector of selectors) {
					rutElement = document.querySelector(selector)
					if (rutElement) break
				}

				if (rutElement) {
					const rutText = rutElement.textContent
					// Múltiples patrones de regex para diferentes formatos
					const patterns = [
						/Rut:\s*(\d+)\s*-\s*([0-9K]{1})/,
						/RUT:\s*(\d+)\s*-\s*([0-9K]{1})/,
						/(\d{7,8})\s*-\s*([0-9K]{1})/,
					]

					for (const pattern of patterns) {
						const rutMatch = rutText.match(pattern)
						if (rutMatch) {
							return {
								rut: rutMatch[1],
								dv: rutMatch[2],
							}
						}
					}
				}

				// Log para debugging
				console.log('Elementos encontrados:', document.querySelectorAll('[id*="conAutentica"]'))
				console.log('Texto del body:', document.body.innerText.substring(0, 500))

				return null
			})
			const yaestainscrito = await page.evaluate(() => {
				const textContent = document.body.textContent
				return textContent.includes(
					'El rut que desea inscribir en postulación DTE actualmente se encuentra registrado en el'
				)
			})

			if (!adminRutInfo) {
				throw new Error('No se pudo obtener el RUT del administrador')
			}
			if (!yaestainscrito) {
				await new Promise((resolve) => setTimeout(resolve, 5000))
				await page.waitForSelector('form[name="form1"][action="/cvc_cgi/dte/pe_confirma"]', {
					timeout: 5000,
				})
				await page.evaluate(
					({ adminRut, adminDv }) => {
						const esfacCheckbox = document.querySelector('input[name="ESFAC"]')
						const esbolCheckbox = document.querySelector('input[name="ESBOL"]')

						if (esfacCheckbox) esfacCheckbox.checked = true
						if (esbolCheckbox) esbolCheckbox.checked = true

						// Rellenar campos del formulario
						const rutUsu = document.querySelector('input[name="RUT_USU"]')
						const dvUsu = document.querySelector('input[name="DV_USU"]')
						const mailSup = document.querySelector('input[name="MAIL_SUP"]')
						const mailSii = document.querySelector('input[name="MAIL_SII"]')
						const mailDte = document.querySelector('input[name="MAIL_DTE"]')
						const url = document.querySelector('input[name="URL"]')
						const nomSw = document.querySelector('input[name="NOM_SW"]')

						// Rellenar RUT Usuario-Administrador con el RUT extraído del encabezado
						if (rutUsu) rutUsu.value = adminRut
						if (dvUsu) dvUsu.value = adminDv

						// Rellenar mails (todos con el mismo valor)
						const defaultMail = 'sii@wasabil.com'
						if (mailSup) mailSup.value = defaultMail
						if (mailSii) mailSii.value = defaultMail
						if (mailDte) mailDte.value = defaultMail

						// Rellenar URL y Nombre del Software
						if (url) url.value = 'www.wasabil.com'
						if (nomSw) nomSw.value = 'WASABIL'
					},
					{ adminRut: adminRutInfo.rut, adminDv: adminRutInfo.dv }
				)
				await new Promise((resolve) => setTimeout(resolve, 1000))

				console.log('Contenido de la página:', pageContent)

				// Verificar que estamos en la página correcta
				if (!pageContent.includes('POSTULACIÓN FACTURA ELECTRÓNICA / BOLETA ELECTRÓNICA')) {
					throw new Error('No estamos en la página correcta de postulación')
				}

				// Verificar que el botón existe y está visible
				const buttonExists = await page.evaluate(() => {
					const button = document.querySelector(
						'input[name="GRABAR"][type="SUBMIT"][value="Confirmar Datos"]'
					)
					if (!button) return false

					const style = window.getComputedStyle(button)
					return (
						style && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
					)
				})

				if (!buttonExists) {
					throw new Error('El botón "Confirmar Datos" no está visible o no existe')
				}
				await Promise.all([
					page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
					page.click('input[name="GRABAR"][type="SUBMIT"][value="Confirmar Datos"]'),
				])

				await new Promise((resolve) => setTimeout(resolve, 5000))

				await Promise.all([
					page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
					page.click('input[name="CONF"][type="submit"][value="Confirmar Postulación"]'),
				])
			} else {
				await new Promise((resolve) => setTimeout(resolve, 5000))
			}

			await page.goto('https://maullin.sii.cl/cvc_cgi/dte/ad_empresa1', {
				waitUntil: 'networkidle0',
				timeout: 30000,
			})

			await page.waitForSelector('input[name="RUT_EMP"]')
			await page.waitForSelector('input[name="DV_EMP"]')
			await page.type('input[name="RUT_EMP"]', rut)
			await page.type('input[name="DV_EMP"]', dv)
			await page.waitForSelector('input[name="ACEPTAR"][value="Ingresar"]')
			await page.click('input[name="ACEPTAR"][value="Ingresar"]')
			await page.waitForNavigation({ waitUntil: 'networkidle0' })

			await new Promise((resolve) => setTimeout(resolve, 3000))
			await Promise.all([
				page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 5000 }),
				page.click('input[name="MOD_USU"][type="button"][value="Modificar Usuarios"]'),
			])
			const userFound = await page.evaluate((adminRut) => {
				const rows = document.querySelectorAll('table[border="1"] tr')
				for (const row of rows) {
					const rutCell = row.querySelector('td[align="right"]')
					if (rutCell && rutCell.textContent.trim().includes(adminRut)) {
						const selectButton = row.querySelector('input[type="button"][value="Sel..."]')
						if (selectButton) {
							selectButton.click()
							return true
						}
					}
				}
				return false
			}, adminRutInfo.rut)
			if (!userFound) {
				throw new Error(`No se encontró el usuario con RUT ${adminRutInfo.rut}`)
			}
			await page.waitForSelector('form[name="form1"][action="/cvc_cgi/dte/eu_graba_usuario"]', {
				timeout: 10000,
			})
			await page.evaluate(() => {
				const checkboxes = document.querySelectorAll('input[type="checkbox"]:not([disabled])')
				checkboxes.forEach((checkbox) => {
					checkbox.checked = true
				})
				const submitButton = document.querySelector(
					'input[name="GRABAR"][type="submit"][value="Grabar Cambios"]'
				)
				if (submitButton) {
					submitButton.click()
				}
			})

			// Esperar la navegación después de grabar los cambios
			await page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 })

			return {
				success: true,
				message: 'Inscripción de facturas en el mercado completada',
				status: 'WEITTEN',
			}
		} catch (err) {
			const scrapperError = err.isScrapperError
				? err
				: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

			err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
			throw await scrapperError.withPageInfo(page, `inscription_invoices_market_${rut}`)
		}
	})
}

/**** LIBROS ****/
certificationService.verificationsBooks = async ({ certFile, certPass, rut }) => {
	return await SiiAuthService.certLoginWrapper('certification', certFile, certPass, async (context) => {
		const page = await PupService.resetContext(context)
		//Logica se inscripción de facturas en el mercado

		try {
			await page.goto('https://www4.sii.cl/cvc_cgi/dte/af_anular1', {
				waitUntil: 'networkidle0',
				timeout: 30000,
			})

			return {
				success: true,
				message: 'Inscripción de facturas en el mercado completada',
			}
		} catch (err) {
			const scrapperError = err.isScrapperError
				? err
				: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

			err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
			throw await scrapperError.withPageInfo(page, `inscription_invoices_market_${rut}`)
		}
	})
}

/**** FOLIOS ****/

certificationService.annulateFolios = async ({ certFile, certPass, rut, dte_contents, environment }) => {
	await SiiAuthService.certLoginWrapper('certification', certFile, certPass, async (context) => {
		try {
			const filteredDteContents = Object.fromEntries(
				Object.entries(dte_contents).filter(([e, value]) => Array.isArray(value) && value.length > 0)
			)
			for (const [typeDte, numbersAnnulateFolios] of Object.entries(filteredDteContents)) {
				//Debemos armar los rangos de folios
				const tableOfFoliosRange = await certificationService.getTableOfFolioRange(
					context,
					rut,
					typeDte,
					environment
				)

				const rangeOfFolios = certificationService.assembleRangeOfFolios(
					numbersAnnulateFolios,
					tableOfFoliosRange
				)

				for (const folio of rangeOfFolios) {
					await certificationService.annulateFoliosAutomate(
						context,
						rut,
						folio.from,
						folio.to,
						typeDte,
						environment
					)
				}
			}
		} catch (err) {
			const scrapperError = err.isScrapperError
				? err
				: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

			err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
			// get context current page
			const page = await context
				.pages()
				.then((pages) => pages[pages.length - 1])
				.catch(() => null)
			if (page) throw await scrapperError.withPageInfo(page, `inscription_invoices_market_${rut}`)
			else throw scrapperError
		}
	})
}

certificationService.annulateFoliosCertifications = async ({
	certFile,
	certPass,
	rut,
	dte_contents,
	environment,
	docType,
}) => {
	await PupService.contextWrapper('certification', async (context) => {
		await SiiAuthService.certLoginWrapper(context, certFile, certPass, async () => {
			try {
				const filteredDteContents = Object.fromEntries(
					Object.entries(dte_contents).filter(([e, value]) => Array.isArray(value) && value.length > 0)
				)
				for (const [typeDte, numbersAnnulateFolios] of Object.entries(filteredDteContents)) {
					//Debemos armar los rangos de folios

					if (typeDte === docType) {
						const tableOfFoliosRange = await certificationService.getTableOfFolioRange(
							context,
							rut,
							typeDte,
							environment
						)

						const rangeOfFolios = certificationService.assembleRangeOfFolios(
							numbersAnnulateFolios,
							tableOfFoliosRange
						)

						for (const folio of rangeOfFolios) {
							await certificationService.annulateFoliosAutomate(
								context,
								rut,
								folio.from,
								folio.to,
								typeDte,
								environment
							)
						}
					}
				}
				return true
			} catch (err) {
				const scrapperError = err.isScrapperError
					? err
					: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

				err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
				// get context current page
				const page = await context
					.pages()
					.then((pages) => pages[pages.length - 1])
					.catch(() => null)
				if (page) throw await scrapperError.withPageInfo(page, `inscription_invoices_market_${rut}`)
				else throw scrapperError
			}
		})
	})
}

certificationService.annulateFoliosTotals = async (context, rut, dte_contents, typeDocument) => {
	try {
		const filteredDteContents = Object.fromEntries(
			Object.entries(dte_contents).filter(([e, value]) => Array.isArray(value) && value.length > 0)
		)
		for (const [typeDte, numbersAnnulateFolios] of Object.entries(filteredDteContents)) {
			//Debemos armar los rangos de folios
			if (typeDte === typeDocument) {
				const tableOfFoliosRange = await certificationService.getTableOfFolioRange(
					context,
					rut,
					typeDte,
					'certifications'
				)

				const rangeOfFolios = certificationService.assembleRangeOfFolios(
					numbersAnnulateFolios,
					tableOfFoliosRange
				)

				for (const folio of rangeOfFolios) {
					await certificationService.annulateFoliosAutomate(
						context,
						rut,
						folio.from,
						folio.to,
						typeDte,
						'certifications'
					)
				}
			}
		}
		return true
	} catch (err) {
		const scrapperError = err.isScrapperError
			? err
			: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

		err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
		// get context current page
		const page = await context
			.pages()
			.then((pages) => pages[pages.length - 1])
			.catch(() => null)
		if (page) throw await scrapperError.withPageInfo(page, `inscription_invoices_market_${rut}`)
		else throw scrapperError
	}
}

certificationService.annulateFoliosAutomate = async (
	context,
	rutEmisor,
	folioFrom,
	folioTo,
	typeDte,
	environment
) => {
	let page = null
	try {
		const rutEmisorArray = rutEmisor.split('-')
		const rutEmisorNumber = rutEmisorArray[0]
		const rutEmisorDV = rutEmisorArray[1]
		page = await PupService.resetContext(context)
		let url = null
		if (environment === 'production') {
			url = 'https://palena.sii.cl/cvc_cgi/dte/af_anular1'
		} else {
			url = 'https://maullin.sii.cl/cvc_cgi/dte/af_anular1'
		}
		await page.goto(url, {
			waitUntil: 'networkidle0',
			timeout: 30000,
		})
		await page.waitForSelector('input[name="RUT_EMP"]')
		await page.waitForSelector('input[name="DV_EMP"]')
		await page.type('input[name="RUT_EMP"]', rutEmisorNumber)
		await page.type('input[name="DV_EMP"]', rutEmisorDV)
		await page.waitForSelector('select[name="COD_DOCTO"]')
		let tipoDte = typeDte
		const documentoValido = await page.evaluate((tipoDte) => {
			const selector = document.querySelector('select[name="COD_DOCTO"]')
			const options = Array.from(selector.options)
			return options.some((option) => option.value === tipoDte.toString())
		}, tipoDte)
		if (!documentoValido) {
			throw new Error(`Tipo de documento ${tipoDte} no válido`)
		}
		await page.select('select[name="COD_DOCTO"]', tipoDte.toString())
		await Promise.all([
			page.waitForNavigation({ waitUntil: 'networkidle0' }),
			page.click('input[name="ACEPTAR"][value="Consultar"]'),
		])

		await page.waitForSelector('table[border="1"]')
		const rangoEncontrado = await page.evaluate((folioABuscar) => {
			const filas = document.querySelectorAll('table[border="1"] tr')

			// Empezar desde 1 para saltar el encabezado
			for (let i = 1; i < filas.length; i++) {
				const celdas = filas[i].querySelectorAll('td')
				const folioInicial = parseInt(celdas[2].textContent.trim())
				const folioFinal = parseInt(celdas[3].textContent.trim())

				if (folioABuscar >= folioInicial && folioABuscar <= folioFinal) {
					return {
						index: i,
						folioInicial,
						folioFinal,
						formularioNombre: `frm${i}`,
					}
				}
			}
			return null
		}, parseInt(folioFrom))

		if (!rangoEncontrado) {
			throw new Error(`No se encontró un rango que contenga el folio ${folioFrom}`)
		}

		await Promise.all([
			page.waitForNavigation({ waitUntil: 'networkidle0' }),
			page.evaluate((formName) => {
				document.querySelector(`form[name="${formName}"]`).submit()
			}, rangoEncontrado.formularioNombre),
		])

		await page.waitForSelector('input[name="FOLIO_INI_A"]')
		await page.waitForSelector('input[name="FOLIO_FIN_A"]')
		await page.waitForSelector('input[name="MOTIVO"]')

		await page.evaluate(() => {
			document.querySelector('input[name="FOLIO_INI_A"]').value = ''
		}, folioFrom)
		await page.type('input[name="FOLIO_INI_A"]', folioFrom.toString())

		await page.evaluate(() => {
			document.querySelector('input[name="FOLIO_FIN_A"]').value = ''
		}, folioFrom)
		await page.type('input[name="FOLIO_FIN_A"]', folioTo.toString())

		await page.type('input[name="MOTIVO"]', 'FOLIO NO UTILIZADO')

		await page.waitForSelector('input[name="ACEPTAR"][value="Anular Folios"]')

		page.on('dialog', async (dialog) => {
			console.log('Dialog message:', dialog.message())
			await dialog.accept()
		})

		await Promise.all([
			page.waitForNavigation({ waitUntil: 'networkidle0' }),
			page.click('input[name="ACEPTAR"][value="Anular Folios"]'),
		])

		const resultado = await page.evaluate(() => {
			const mensajes = document.querySelectorAll('font.texto')
			return Array.from(mensajes)
				.map((el) => el.textContent.trim())
				.join(' ')
		})

		return {
			success: true,
			message: 'Proceso de anulación completado',
			folioFrom: folioFrom,
			folioTo: folioTo,
			resultado: resultado,
		}
	} catch (err) {
		const scrapperError = err.isScrapperError
			? err
			: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

		err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
		throw await scrapperError.withPageInfo(page, `anular_folios_certificacion_${rutEmisor}`)
	}
}
certificationService.getTableOfFolioRange = async (context, rut, typeDte, environment) => {
	let page = null
	const rutEmisorArray = rut.split('-')
	const rutEmisorNumber = rutEmisorArray[0]
	const rutEmisorDV = rutEmisorArray[1]
	page = await PupService.resetContext(context)
	let url = null
	if (environment === 'production') {
		url = 'https://palena.sii.cl/cvc_cgi/dte/af_anular1'
	} else {
		url = 'https://maullin.sii.cl/cvc_cgi/dte/af_anular1'
	}
	await page.goto(url, {
		waitUntil: 'networkidle0',
		timeout: 30000,
	})
	await page.waitForSelector('input[name="RUT_EMP"]')
	await page.waitForSelector('input[name="DV_EMP"]')
	await page.type('input[name="RUT_EMP"]', rutEmisorNumber)
	await page.type('input[name="DV_EMP"]', rutEmisorDV)
	await page.waitForSelector('select[name="COD_DOCTO"]')
	let tipoDte = typeDte

	const documentoValido = await page.evaluate((tipoDte) => {
		const selector = document.querySelector('select[name="COD_DOCTO"]')
		const options = Array.from(selector.options)
		return options.some((option) => option.value === tipoDte.toString())
	}, tipoDte)
	if (!documentoValido) {
		throw new Error(`Tipo de documento ${tipoDte} no válido`)
	}
	await page.select('select[name="COD_DOCTO"]', tipoDte.toString())
	await Promise.all([
		page.waitForNavigation({ waitUntil: 'networkidle0' }),
		page.click('input[name="ACEPTAR"][value="Consultar"]'),
	])

	await page.waitForSelector('table[border="1"]')
	const rangosDisponibles = await page.evaluate(() => {
		const filas = document.querySelectorAll('table[border="1"] tr')
		const rangos = []

		// Empezar desde 1 para saltar el encabezado
		for (let i = 1; i < filas.length; i++) {
			const celdas = filas[i].querySelectorAll('td')
			const folioInicial = parseInt(celdas[2].textContent.trim())
			const folioFinal = parseInt(celdas[3].textContent.trim())

			rangos.push({
				index: i,
				folioInicial,
				folioFinal,
				formularioNombre: `frm${i}`,
				totalFolios: folioFinal - folioInicial + 1,
			})
		}
		return rangos
	})
	return rangosDisponibles
}
certificationService.assembleRangeOfFolios = (numbersAnnulateFolios, tableOfFoliosRange) => {
	// Ordenamos los números de folios a anular
	const sortedFolios = [...numbersAnnulateFolios].sort((a, b) => a - b)

	// Array para almacenar los rangos finales
	let rangeOfFolios = []

	// Para cada rango en la tabla
	for (const tableRange of tableOfFoliosRange) {
		// Filtramos los folios que están dentro de este rango de la tabla
		const foliosInRange = sortedFolios.filter(
			(folio) => folio >= tableRange.folioInicial && folio <= tableRange.folioFinal
		)

		if (foliosInRange.length === 0) continue

		// Encontramos los rangos continuos dentro de este rango de la tabla
		let currentRange = {
			from: foliosInRange[0],
			to: foliosInRange[0],
			formularioNombre: tableRange.formularioNombre, // Guardamos el nombre del formulario
		}

		for (let i = 1; i < foliosInRange.length; i++) {
			// Si el folio actual es consecutivo con el anterior
			if (foliosInRange[i] === foliosInRange[i - 1] + 1) {
				currentRange.to = foliosInRange[i]
			} else {
				// Si no es consecutivo, guardamos el rango actual y empezamos uno nuevo
				rangeOfFolios.push({ ...currentRange })
				currentRange = {
					from: foliosInRange[i],
					to: foliosInRange[i],
					formularioNombre: tableRange.formularioNombre,
				}
			}
		}

		// Guardamos el último rango
		rangeOfFolios.push(currentRange)
	}

	return rangeOfFolios
}

certificationService.createFoliosCertification = async (
	certFile,
	certPass,
	rut,
	dte_contents,
	dtesType,
	actionType
) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certFile, certPass, async () => {
			const obtainFoliosAutomate = await createOrObtainFoliosGeneral(
				context,
				rut,
				dte_contents,
				dtesType,
				actionType
			)
			return obtainFoliosAutomate
		})
	})
}

/**** DATE ENTERPRISE ****/
certificationService.hasEnterpriseActive = async (rut_emp, div_emp) => {
	const response = await hasInvoiceActive(rut_emp, div_emp)
	return response
}
const hasInvoiceActive = async (rut_emp, div_emp) => {
	const [rutNumber, rutDv] = splitRut(`${rut_emp}-${div_emp}`)
	const response = await retryIt(3, 3000, () => {
		return fetch(`https://palena.sii.cl/cvc/dte/ee_empresas_dte`, {
			headers: {
				Referer: 'https://palena.sii.cl/cvc/dte/ee_empresas_dte.html',
				'Referrer-Policy': 'strict-origin-when-cross-origin',
			},
			body: `RUT_EMP=${rutNumber}&DV_EMP=${rutDv}&ACEPTAR=Consultar`,
			method: 'POST',
		})
	})

	const text = await response.text()
	const trSplit = text.split('<tr>')

	const nro_resolucion =
		trSplit
			.find((line) => line.includes('Resoluci'))
			?.split('font')
			.at(-2)
			?.match(/\d+/)?.[0] || null

	const fecha_resolucion =
		trSplit
			.find((line) => line.includes('Fecha Resoluci'))
			?.split('font')
			.at(-2)
			?.match(/\d{2}-\d{2}-\d{4}/)?.[0]
			.split('-')
			.reverse()
			.join('-') || null

	const fdcLine = trSplit.find((line) => line.includes('FACTURA COMPRA ELECTRONICA') && line.includes('46'))

	let enabled = false
	let date = null

	if (fdcLine) {
		let regex = /(\d{2}-\d{2}-\d{4})/ // Expresión regular para encontrar una fecha en formato DD-MM-YYYY
		let match = fdcLine.match(regex)
		if (match) date = match[0].split('-').reverse().join('-')
		enabled = true
	}

	return { date, enabled, nro_resolucion, fecha_resolucion }
}

/**** OBTAIN TXT ****/
certificationService.obtainTxtFdc = async (rut, certFile, certPass, typeSet) => {
	const certificateObject = {
		file: certFile,
		pass: certPass,
	}
	const rutEmisorResult = rut.split('-')
	const rutEmisorNumber = rutEmisorResult[0]
	const rutEmisorDV = rutEmisorResult[1]
	/* const data = await normalizeTxtFileSetFdcAutomate('./data/SIISetDePruebas773919674.txt') */

	const data = await obtainSetsTestCertificationAutomate(
		certificateObject,
		rutEmisorNumber,
		rutEmisorDV,
		typeSet
	)

	return data
}

/*** INTERCHANGE ***/
certificationService.requestInterchangeSet = async (rut, certFile, certPass) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certFile, certPass, async () => {
			const page = await context.newPage()
			try {
				await page.goto('https://www4.sii.cl/pfeInternet/#menu', {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})
				await page.waitForSelector('a[href="javascript:openForm(\'opt-ingresoEmpresa\');"]', {
					timeout: 10000,
				})
				await page.click('a[href="javascript:openForm(\'opt-ingresoEmpresa\');"]')
				await new Promise((resolve) => setTimeout(resolve, 2000))
				await page.waitForSelector('input.gwt-TextBox[maxlength="10"]', { timeout: 10000 })
				await page.type('input.gwt-TextBox[maxlength="10"]', rut)
				await new Promise((resolve) => setTimeout(resolve, 1000))
				await page.waitForFunction(
					() => {
						const buttons = Array.from(document.querySelectorAll('button.gwt-Button'))
						return buttons.some((button) => button.textContent.includes('Confirmar Empresa'))
					},
					{ timeout: 10000 }
				)
				await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('button.gwt-Button'))
					const confirmButton = buttons.find((button) =>
						button.textContent.includes('Confirmar Empresa')
					)
					if (confirmButton) {
						confirmButton.click()
					}
				})
				await page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 })
				await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('button.gwt-Button'))
					const confirmButton = buttons.find((button) =>
						button.textContent.includes('Confirmar Empresa')
					)
					if (confirmButton) {
						confirmButton.click()
					}
				})
				await page.waitForFunction(
					() => {
						const buttons = Array.from(document.querySelectorAll('button.gwt-Button'))
						return buttons.some((button) => button.textContent.includes('Solicitar Archivo XML'))
					},
					{ timeout: 10000 }
				)

				await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('button.gwt-Button'))
					const solicitButton = buttons.find((button) =>
						button.textContent.includes('Solicitar Archivo XML')
					)
					if (solicitButton) {
						solicitButton.click()
					}
				})

				await page.waitForFunction(
					() => {
						const downloadLinks = Array.from(document.querySelectorAll('.linkDownloadFile'))
						return downloadLinks.some((link) => link.textContent.includes('Archivo de XML'))
					},
					{ timeout: 10000 }
				)
				const downloadPath = `./data/${rut}/interchange_upload_${Date.now()}`
				if (!fsNotPromise.existsSync(downloadPath)) {
					fsNotPromise.mkdirSync(downloadPath, { recursive: true })
				}
				const cdpSession = await page.target().createCDPSession()
				await cdpSession.send('Page.setDownloadBehavior', {
					behavior: 'allow',
					downloadPath: downloadPath,
				})
				await page.evaluate(() => {
					const downloadLinks = Array.from(document.querySelectorAll('.linkDownloadFile'))
					const xmlLink = downloadLinks.find((link) => link.textContent.includes('Archivo de XML'))
					if (xmlLink) {
						xmlLink.click()
					}
				})
				await new Promise((resolve) => setTimeout(resolve, 5000))
				const files = fsNotPromise.readdirSync(downloadPath)
				const xmlFile = files.find((file) => file.endsWith('.xml'))
				if (!xmlFile) {
					throw new Error('No se encontró el archivo XML descargado')
				}
				const filePath = path.join(downloadPath, xmlFile)
				const fileBuffer = fsNotPromise.readFileSync(filePath)
				const base64Content = fileBuffer.toString('base64')
				fsNotPromise.unlinkSync(filePath)

				return {
					name: xmlFile,
					base64Content: base64Content,
				}
			} catch (err) {
				let scErr = new ScrapperError(ErrorCodes.UNKNOWN, {
					stack: err.stack,
					displayError: 'Error al solicitar el set de intercambio',
				})
				throw await scErr.withPageInfo(page, `requestInterchangeSet_${rut}`)
			}
		})
	})
}

certificationService.uploadInterchangeSet = async (rut, certFile, certPass, interchange_set) => {
	const xmlFolderPath = `./data/${rut}/archivos.xml`
	if (!fsNotPromise.existsSync(xmlFolderPath)) {
		fsNotPromise.mkdirSync(xmlFolderPath, { recursive: true })
	}

	const xmlFiles = {}

	// Función para extraer solo el nombre del archivo .xml
	const extractXmlFilename = (fullPath) => {
		const parts = fullPath.split('/')
		const filename = parts[parts.length - 1] // Obtiene el último elemento
		return filename.endsWith('.xml') ? filename : `${filename}.xml`
	}

	// Convertir recibo
	if (interchange_set.recibo) {
		const reciboBuffer = Buffer.from(interchange_set.recibo.base64, 'base64')
		const reciboFilename = extractXmlFilename(interchange_set.recibo.name)
		const reciboPath = `${xmlFolderPath}/${reciboFilename}`
		fsNotPromise.writeFileSync(reciboPath, reciboBuffer)
		xmlFiles.recibo = reciboPath
		console.log('Archivo recibo guardado en:', reciboPath)
	}

	// Convertir recepcion
	if (interchange_set.recepcion) {
		const recepcionBuffer = Buffer.from(interchange_set.recepcion.base64, 'base64')
		const recepcionFilename = extractXmlFilename(interchange_set.recepcion.name)
		const recepcionPath = `${xmlFolderPath}/${recepcionFilename}`
		fsNotPromise.writeFileSync(recepcionPath, recepcionBuffer)
		xmlFiles.recepcion = recepcionPath
		console.log('Archivo recepcion guardado en:', recepcionPath)
	}

	// Convertir resultado
	if (interchange_set.resultado) {
		const resultadoBuffer = Buffer.from(interchange_set.resultado.base64, 'base64')
		const resultadoFilename = extractXmlFilename(interchange_set.resultado.name)
		const resultadoPath = `${xmlFolderPath}/${resultadoFilename}`
		fsNotPromise.writeFileSync(resultadoPath, resultadoBuffer)
		xmlFiles.resultado = resultadoPath
		console.log('Archivo resultado guardado en:', resultadoPath)
	}

	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certFile, certPass, async () => {
			let page = await context.newPage()
			try {
				// Navegar una sola vez a la página principal
				await page.goto('https://www4.sii.cl/pfeInternet/#menu', {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})
				// Esperar un momento y luego recargar usando JavaScript
				await new Promise((resolve) => setTimeout(resolve, 2000))
				await page.evaluate(() => {
					window.location.reload(true) // El true fuerza un reload desde el servidor, no desde caché
				})
				await new Promise((resolve) => setTimeout(resolve, 10000))
				await page.waitForSelector('a[href="javascript:openForm(\'opt-ingresoEmpresaUp\');"]', {
					timeout: 10000,
				})
				await page.click('a[href="javascript:openForm(\'opt-ingresoEmpresaUp\');"]')
				await new Promise((resolve) => setTimeout(resolve, 2000))
				await page.waitForSelector('input.gwt-TextBox[maxlength="10"]', { timeout: 10000 })
				await page.type('input.gwt-TextBox[maxlength="10"]', rut)
				await new Promise((resolve) => setTimeout(resolve, 1000))
				await page.waitForFunction(
					() => {
						const buttons = Array.from(document.querySelectorAll('button.gwt-Button'))
						return buttons.some((button) => button.textContent.includes('Confirmar Empresa'))
					},
					{ timeout: 10000 }
				)
				await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('button.gwt-Button'))
					const confirmButton = buttons.find((button) =>
						button.textContent.includes('Confirmar Empresa')
					)
					if (confirmButton) {
						confirmButton.click()
					}
				})
				await page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 })

				// Esperar a que la página cargue completamente
				await new Promise((resolve) => setTimeout(resolve, 3000))

				// Identificar qué archivos necesitan ser subidos basándose en la estructura de la página
				const availableSlots = await page.evaluate(() => {
					const slots = []
					const rows = Array.from(document.querySelectorAll('tr'))
					const takenTypes = new Set()

					for (let i = 0; i < rows.length; i++) {
						const labelCell = rows[i].querySelector('.filter-label')
						if (!labelCell) continue

						const labelText = labelCell.textContent.trim()
						const widgetRow = rows[i + 1]
						if (!widgetRow) continue

						const widgetCell = widgetRow.querySelector('.filter-widget')
						if (!widgetCell) continue

						const isProcessed = widgetCell.textContent.includes('procesado con exito anteriormente')
						const fileInput = widgetCell.querySelector('input.gwt-FileUpload')
						const uploadButton = widgetCell.querySelector('button.button-little')

						const registerSlot = (type) => {
							if (takenTypes.has(type)) return
							if (!fileInput) return

							const marker = `wasabil-slot-${type}-${slots.length}`
							widgetCell.setAttribute('data-wasab-slot-container', marker)
							fileInput.setAttribute('data-wasab-slot', marker)
							if (uploadButton) uploadButton.setAttribute('data-wasab-button-slot', marker)

							slots.push({
								type,
								label: labelText,
								processed: isProcessed,
								hasInput: true,
								inputSelector: `input.gwt-FileUpload[data-wasab-slot="${marker}"]`,
								buttonSelector: uploadButton
									? `button.button-little[data-wasab-button-slot="${marker}"]`
									: null,
								containerSelector: `[data-wasab-slot-container="${marker}"]`,
							})
							takenTypes.add(type)
						}

						if (labelText.includes('Archivo 1: Respuesta de Intercambio')) {
							registerSlot('recepcion')
						} else if (labelText.includes('Archivo 2: Recibo de Mercaderias')) {
							registerSlot('recibo')
						} else if (labelText.includes('Archivo 3: Resultado Aprobación Comercial de Documento')) {
							registerSlot('resultado')
						}

						if (widgetRow && widgetRow.querySelector('.filter-widget')) {
							i++
						}
					}

					return slots
				})

				console.log('Estados de los archivos:', JSON.stringify(availableSlots, null, 2))

				// Filtrar solo los archivos que necesitan ser subidos (no procesados y con input disponible)
				const filesToUpload = availableSlots.filter((slot) => !slot.processed && slot.hasInput)

				console.log('Archivos a subir:', JSON.stringify(filesToUpload, null, 2))

				for (const slot of filesToUpload) {
					const filePath = xmlFiles[slot.type]

					if (!filePath || !fsNotPromise.existsSync(filePath)) {
						console.log(`Archivo ${slot.type} no encontrado, saltando...`)
						continue
					}

					console.log(`Subiendo ${slot.label} (${slot.type}): ${filePath}`)

					const fileInput = slot.inputSelector ? await page.$(slot.inputSelector) : null
					if (!fileInput) {
						console.log(
							`No se encontró el input para ${slot.type} usando selector ${slot.inputSelector}`
						)
						continue
					}

					await fileInput.uploadFile(filePath)
					await fileInput.dispose()
					console.log(`Archivo ${slot.type} cargado correctamente`)

					await new Promise((resolve) => setTimeout(resolve, 2000))

					if (slot.buttonSelector) {
						const uploadButton = await page.$(slot.buttonSelector)
						if (uploadButton) {
							await uploadButton.click()
							await uploadButton.dispose()
							await new Promise((resolve) => setTimeout(resolve, 5000))
							console.log(`Botón Subir clickeado para ${slot.type}`)
						}
					}

					await page.waitForFunction(
						(selector) => {
							const container = document.querySelector(selector)
							if (!container) return false
							const okImg = Array.from(container.querySelectorAll('img.gwt-Image[src="ok.png"]')).find(
								(img) => img.offsetParent !== null
							)
							return Boolean(okImg)
						},
						{ timeout: 30000 },
						slot.containerSelector
					)
					console.log(`Subida completada para ${slot.type}`)

					try {
						await page.waitForSelector('.gwt-DialogBox', { timeout: 10000 })
						console.log(`Modal de validación detectado para ${slot.type}`)

						const isValidationModal = await page.evaluate(() => {
							const dialog = document.querySelector('.gwt-DialogBox')
							if (!dialog) return false

							const content = dialog.textContent || ''
							return content.includes('Validación archivo') && content.includes('OK')
						})

						if (isValidationModal) {
							await page.evaluate(() => {
								const dialog = document.querySelector('.gwt-DialogBox')
								if (!dialog) return
								const closeButton = dialog.querySelector('button.gwt-Button')
								if (closeButton && closeButton.textContent.includes('Cerrar')) closeButton.click()
							})
							console.log(`Modal de validación cerrado para ${slot.type}`)

							await page.waitForFunction(() => !document.querySelector('.gwt-DialogBox'), {
								timeout: 5000,
							})
						}
					} catch {
						console.log(`No se detectó modal de validación para ${slot.type} o timeout esperando modal`)
					}
				}

				// Limpiar archivos temporales
				Object.values(xmlFiles).forEach((filePath) => {
					if (fsNotPromise.existsSync(filePath)) {
						fsNotPromise.unlinkSync(filePath)
						console.log(`Archivo temporal eliminado: ${filePath}`)
					}
				})

				// Eliminar la carpeta si está vacía

				fsNotPromise.rmdirSync(xmlFolderPath)

				return {
					success: true,
					message: 'Todos los archivos de intercambio han sido subidos exitosamente',
				}
			} catch (err) {
				let scErr = new ScrapperError(ErrorCodes.UNKNOWN, {
					stack: err.stack,
					displayError: 'Error al solicitar el set de intercambio',
				})
				throw await scErr.withPageInfo(page, `requestInterchangeSet_${rut}`)
			}
		})
	})
}

/**** UPLOAD PDF DECLARACTIONS ****/
const getPdfArraysFromKeys = async (keysPdf) => {
	const pdfArrays = {
		basic: [],
		simulated: [],
	}

	try {
		// Obtener PDFs básicos
		for (const key of keysPdf.basic) {
			const result = await s3Bucket.getObject(key)
			const pdfBase64 = result.toString('base64')
			pdfArrays.basic.push(pdfBase64)
		}

		// Obtener PDFs simulados
		for (const key of keysPdf.simulated) {
			const result = await s3Bucket.getObject(key)
			const pdfBase64 = result.toString('base64')
			pdfArrays.simulated.push(pdfBase64)
		}

		return pdfArrays
	} catch (error) {
		console.error('Error al obtener PDFs de S3:', error)
		throw error
	}
}

certificationService.uploadPdfDeclarations = async (
	certificatePath,
	passphrase,
	rut,
	dv,
	rutsupplier,
	dvsupplier,
	pdfsArrayKeys
) => {
	const pdfsArray = await getPdfArraysFromKeys(pdfsArrayKeys)

	const pdfsArrayComplete = [...pdfsArray.basic, ...pdfsArray.simulated]

	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certificatePath, passphrase, async () => {
			const uploadPrintedPdfAutomate = await uploadPrintedSamples(
				context,
				rut,
				dv,
				rutsupplier,
				dvsupplier,
				pdfsArrayComplete
			)
			return uploadPrintedPdfAutomate
		})
	})
}

/**** DECLRARATIONS  ADVANCE ****/
certificationService.declareAdvanceFdcSet = async (
	rut,
	dv,
	trackId,
	certificatePath,
	passphrase,
	declareAdvance = false
) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certificatePath, passphrase, async () => {
			let page = await PupService.resetContext(context)

			try {
				const url = 'https://maullin.sii.cl/cvc_cgi/dte/pe_avance1'
				await page.goto(url, {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})

				// Esperar a que la página esté completamente cargada
				await page.waitForSelector('input[name="RUT_EMP"]', { timeout: 10000 })

				// Rellenar campos
				await page.type('input[name="RUT_EMP"]', rut)
				await page.type('input[name="DV_EMP"]', dv)

				// Esperar un momento antes de hacer click
				await new Promise((resolve) => setTimeout(resolve, 1000))

				// Hacer click y esperar la navegación
				await Promise.all([
					page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
					page.click('input[name="ACEPTAR"]'),
				])

				// Esperar a que la página esté completamente cargada después de la navegación
				await new Promise((resolve) => setTimeout(resolve, 10000))

				// Verificar el contenido de la página
				// const pageContent = await page.evaluate(() => document.body.innerText)

				// Verificar si aparece el texto sobre muestras impresas
				/* if (
				pageContent.includes(
					'Para la siguiente etapa, deben enviar al SII las muestras impresas en formato PDF'
				)
			) {
				return {
					success: true,
					message: 'Debe proceder con el Upload de Muestras Impresas',
					nextStep: 'UPLOAD_MUESTRAS_IMPRESAS',
					data: {
						rut,
						dv,
					},
				}
			} */

				if (declareAdvance) {
					await new Promise((resolve) => setTimeout(resolve, 5000))

					// Verificar el contenido de la página
					const pageContent = await page.evaluate(() => document.body.innerText)
					console.log('Contenido de la página:', pageContent)

					// Intentar diferentes selectores para el botón
					const buttonSelectors = [
						'input[name="ACEPTAR"][type="button"][value="Avanzar Siguiente Paso"]',
						'input[value="Avanzar Siguiente Paso"]',
						'input[name="ACEPTAR"][value="Avanzar Siguiente Paso"]',
						'input[type="button"][value="Avanzar Siguiente Paso"]',
					]

					let buttonFound = false
					for (const selector of buttonSelectors) {
						await page.waitForSelector(selector, { timeout: 5000 })
						await Promise.all([
							page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
							page.click(selector),
						])
						buttonFound = true
						break
					}

					if (!buttonFound) {
						const clicked = await page.evaluate(() => {
							const buttons = Array.from(document.querySelectorAll('input[type="button"]'))
							const avanzarButton = buttons.find(
								(btn) => btn.value === 'Avanzar Siguiente Paso' || btn.value.includes('Avanzar')
							)
							if (avanzarButton) {
								avanzarButton.click()
								return true
							}
							return false
						})

						if (!clicked) {
							throw new Error('No se pudo encontrar el botón "Avanzar Siguiente Paso"')
						}
					}
					return {
						success: true,
					}
				}

				// Verificar si existe el botón de avanzar (indicando que todo está conforme)
				const advanceButtonExists = await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('input[type="button"]'))
					return buttons.some((b) => b.value.includes('Avanzar Siguiente Paso'))
				})

				if (advanceButtonExists) {
					await page.evaluate(() => {
						const btn = Array.from(document.querySelectorAll('input[type="button"]')).find((b) =>
							b.value.includes('Avanzar Siguiente Paso')
						)
						if (btn) btn.click()
					})

					return {
						success: true,
						message: 'El set está REVISADO CONFORME y se avanzó a la siguiente etapa.',
						data: {
							trackId,
							estado: 'REVISADO CONFORME',
						},
					}
				}
				// Si llegamos aquí, procedemos con el formulario de envío
				const today = moment().tz('America/Santiago')
				const formattedDate = today.format('DD-MM-YYYY')

				if (await page.$('input[name="NUM_ENV1"]')) {
					await page.type('input[name="NUM_ENV1"]', String(trackId))
					await page.type('input[name="FEC_ENV1"]', formattedDate)
				}

				// Hacer click y esperar la navegación
				if (await page.$('input[value="Confirmar Revisión"]')) {
					await Promise.all([
						page.click('input[value="Confirmar Revisión"]'),
						page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
					])
				}

				// Esperar a que la página esté completamente cargada
				await new Promise((resolve) => setTimeout(resolve, 2000))

				// Verificar el estado final
				const finalContent = await page.evaluate(() => document.body.innerText)

				if (finalContent.includes('EN REVISION')) {
					return {
						success: false,
						message:
							'El set está EN REVISION. Debes esperar a que el SII lo procese y volver a consultar.',
						data: {
							trackId,
							fecha: formattedDate,
							estado: 'EN REVISION',
						},
					}
				}

				return {
					success: true,
					trackId,
					fecha: formattedDate,
					estado: 'REVISADO Y CONFORME',
				}
			} catch (error) {
				let scErr = new ScrapperError(ErrorCodes.UNKNOWN, {
					stack: error.stack,
					displayError: 'Error al declarar avance FDC Set',
				})
				throw await scErr.withPageInfo(page, `declare_advance_fdc_set_${rut}`)
			} finally {
				await page.close()
			}
		})
	})
}

certificationService.declareButtonForConfirmation = async (
	rut,
	dv,
	trackId,
	certificatePath,
	passphrase,
	declareAdvance = false
) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certificatePath, passphrase, async () => {
			let page = await PupService.resetContext(context)

			try {
				const url = 'https://maullin.sii.cl/cvc_cgi/dte/pe_avance1'
				await page.goto(url, {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})

				// Esperar a que la página esté completamente cargada
				await page.waitForSelector('input[name="RUT_EMP"]', { timeout: 10000 })

				// Rellenar campos
				await page.type('input[name="RUT_EMP"]', rut)
				await page.type('input[name="DV_EMP"]', dv)

				// Esperar un momento antes de hacer click
				await new Promise((resolve) => setTimeout(resolve, 1000))

				// Hacer click y esperar la navegación
				await Promise.all([
					page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
					page.click('input[name="ACEPTAR"]'),
				])

				// Esperar a que la página esté completamente cargada después de la navegación
				await new Promise((resolve) => setTimeout(resolve, 10000))

				// Verificar el contenido de la página
				const pageContent = await page.evaluate(() => document.body.innerText)
				console.log('Contenido de la página:', pageContent)

				// Check for inputs first to see if we need to repeat any set
				const missingSets = await page.evaluate(() => {
					const inputs = Array.from(document.querySelectorAll('input[name^="NUM_ENV"]'))
					const missing = []
					inputs.forEach((input) => {
						const row = input.closest('tr')
						if (row) {
							const labelCell = row.querySelector('td:first-child')
							if (labelCell) {
								const text = labelCell.innerText.trim()
								if (text.includes('SET BASICO')) missing.push('BASIC_SET')
								else if (text.includes('LIBRO DE VENTAS')) missing.push('BOOK_SALES')
								else if (text.includes('LIBRO DE COMPRAS')) missing.push('BOOK_PURCHASE')
								else if (text.includes('SET CASO GENERAL FACTURA COMPRA')) missing.push('FDC_SET')
								else if (text.includes('SET GUIA DE DESPACHO')) missing.push('GD_SET')
								else missing.push(text)
							}
						}
					})
					return missing
				})

				if (missingSets.length > 0) {
					throw new Error(`${missingSets.join(', ')}`)
				}

				// Intentar diferentes selectores para el botón
				const buttonSelectors = [
					'input[name="ACEPTAR"][type="button"][value="Avanzar Siguiente Paso"]',
					'input[value="Avanzar Siguiente Paso"]',
					'input[name="ACEPTAR"][value="Avanzar Siguiente Paso"]',
					'input[type="button"][value="Avanzar Siguiente Paso"]',
				]

				let buttonFound = false
				for (const selector of buttonSelectors) {
					if (await page.$(selector)) {
						await Promise.all([
							page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
							page.click(selector),
						])
						buttonFound = true
						break
					}
				}

				if (!buttonFound) {
					const clicked = await page.evaluate(() => {
						const buttons = Array.from(document.querySelectorAll('input[type="button"]'))
						const avanzarButton = buttons.find(
							(btn) => btn.value === 'Avanzar Siguiente Paso' || btn.value.includes('Avanzar')
						)
						if (avanzarButton) {
							avanzarButton.click()
							return true
						}
						return false
					})

					if (!clicked) {
						throw new Error('No se pudo encontrar el botón "Avanzar Siguiente Paso"')
					}
				}
				return {
					success: true,
				}
			} catch (error) {
				const isCustomError =
					error.message.includes('BASIC_SET') ||
					error.message.includes('BOOK_SALES') ||
					error.message.includes('BOOK_PURCHASE') ||
					error.message.includes('FDC_SET') ||
					error.message.includes('GD_SET')

				let scErr = new ScrapperError(ErrorCodes.UNKNOWN, {
					stack: isCustomError ? error.message : error.stack,
					displayError: isCustomError ? error.message : 'Error al declarar avance FDC Set',
				})
				throw await scErr.withPageInfo(page, `declare_advance_fdc_set_${rut}`)
			} finally {
				await page.close()
			}
		})
	})
}

certificationService.declareAdvanceBasicSet = async (
	rut,
	dv,
	tracksId,
	certificatePath,
	passphrase,
	declareAdvance = false
) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certificatePath, passphrase, async () => {
			let page = await PupService.resetContext(context)

			try {
				const url = 'https://maullin.sii.cl/cvc_cgi/dte/pe_avance1'
				await page.goto(url, {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})

				// Esperar a que la página esté completamente cargada
				await page.waitForSelector('input[name="RUT_EMP"]', { timeout: 10000 })

				// Rellenar campos
				await page.type('input[name="RUT_EMP"]', rut)
				await page.type('input[name="DV_EMP"]', dv)

				// Esperar un momento antes de hacer click
				await new Promise((resolve) => setTimeout(resolve, 1000))

				// Hacer click y esperar la navegación
				await Promise.all([
					page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
					page.click('input[name="ACEPTAR"]'),
				])

				// Esperar a que la página esté completamente cargada después de la navegación
				await new Promise((resolve) => setTimeout(resolve, 10000))

				if (declareAdvance) {
					await new Promise((resolve) => setTimeout(resolve, 5000))

					// Verificar el contenido de la página
					const pageContent = await page.evaluate(() => document.body.innerText)
					console.log('Contenido de la página:', pageContent)

					// Intentar diferentes selectores para el botón
					const buttonSelectors = [
						'input[name="ACEPTAR"][type="button"][value="Avanzar Siguiente Paso"]',
						'input[value="Avanzar Siguiente Paso"]',
						'input[name="ACEPTAR"][value="Avanzar Siguiente Paso"]',
						'input[type="button"][value="Avanzar Siguiente Paso"]',
					]

					let buttonFound = false
					for (const selector of buttonSelectors) {
						await page.waitForSelector(selector, { timeout: 5000 })
						await Promise.all([
							page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
							page.click(selector),
						])
						buttonFound = true
						break
					}

					if (!buttonFound) {
						const clicked = await page.evaluate(() => {
							const buttons = Array.from(document.querySelectorAll('input[type="button"]'))
							const avanzarButton = buttons.find(
								(btn) => btn.value === 'Avanzar Siguiente Paso' || btn.value.includes('Avanzar')
							)
							if (avanzarButton) {
								avanzarButton.click()
								return true
							}
							return false
						})

						if (!clicked) {
							throw new Error('No se pudo encontrar el botón "Avanzar Siguiente Paso"')
						}
					}
					return {
						success: true,
					}
				}

				// Verificar si existe el botón de avanzar (indicando que todo está conforme)
				const advanceButtonExists = await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('input[type="button"]'))
					return buttons.some((b) => b.value.includes('Avanzar Siguiente Paso'))
				})

				if (advanceButtonExists) {
					await page.evaluate(() => {
						const btn = Array.from(document.querySelectorAll('input[type="button"]')).find((b) =>
							b.value.includes('Avanzar Siguiente Paso')
						)
						if (btn) btn.click()
					})

					return {
						success: true,
						message: 'El set está REVISADO CONFORME y se avanzó a la siguiente etapa.',
						data: {
							tracksId,
							estado: 'REVISADO CONFORME',
						},
					}
				}
				// Si llegamos aquí, procedemos con el formulario de envío
				const today = moment().tz('America/Santiago')
				const formattedDate = today.format('DD-MM-YYYY')

				// Rellenar trackId y fecha si los inputs existen (pueden no existir si ya están aprobados)
				if (await page.$('input[name="NUM_ENV1"]')) {
					await page.type('input[name="NUM_ENV1"]', String(tracksId.trackIdBasic))
					await page.type('input[name="FEC_ENV1"]', formattedDate)
				}

				if (await page.$('input[name="NUM_ENV2"]')) {
					await page.type('input[name="NUM_ENV2"]', String(tracksId.bookOfSales))
					await page.type('input[name="FEC_ENV2"]', formattedDate)
				}

				if (await page.$('input[name="NUM_ENV3"]')) {
					await page.type('input[name="NUM_ENV3"]', String(tracksId.bookOfPurchase))
					await page.type('input[name="FEC_ENV3"]', formattedDate)
				}

				// Hacer click y esperar la navegación
				await Promise.all([
					page.click('input[value="Confirmar Revisión"]'),
					page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
				])

				// Esperar a que la página esté completamente cargada
				await new Promise((resolve) => setTimeout(resolve, 2000))

				// Verificar el estado final
				const finalContent = await page.evaluate(() => document.body.innerText)

				if (finalContent.includes('EN REVISION')) {
					return {
						success: false,
						message:
							'El set está EN REVISION. Debes esperar a que el SII lo procese y volver a consultar.',
						data: {
							tracksId,
							fecha: formattedDate,
							estado: 'EN REVISION',
						},
					}
				}

				return {
					success: true,
					tracksId,
					fecha: formattedDate,
					estado: 'REVISADO Y CONFORME',
				}
			} catch (error) {
				let scErr = new ScrapperError(ErrorCodes.UNKNOWN, {
					stack: error.stack,
					displayError: 'Error al declarar avance FDC Set',
				})
				throw await scErr.withPageInfo(page, `declare_advance_fdc_set_${rut}`)
			} finally {
				await page.close()
			}
		})
	})
}

certificationService.declarationsCertification = async (certificatePath, passphrase, rut, dv, typeSet) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certificatePath, passphrase, async () => {
			let page = await PupService.resetContext(context)
			try {
				const url = 'https://maullin.sii.cl/cvc_cgi/dte/pe_avance7'
				await page.goto(url, {
					waitUntil: 'networkidle0',
					timeout: 10000,
				})

				await page.waitForSelector('input[name="RUT_EMP"]')
				await page.type('input[name="RUT_EMP"]', rut)
				await page.type('input[name="DV_EMP"]', dv)
				await page.click('input[name="ACEPTAR"]')

				await new Promise((resolve) => setTimeout(resolve, 15000))

				const autorizacionExists = await page.evaluate(() => {
					const texto = 'está autorizada para operar como emisor de documentos tributarios electrónicos.'
					return document.body.innerText.includes(texto)
				})
				const notRepresentanteLegal = await page.evaluate(() => {
					const texto =
						'como Representante Legal, por lo que no podrá Postular al contribuyente en la Factura Electrónica.'
					return document.body.innerText.includes(texto)
				})

				const authorizationNotCompleted = await page.evaluate(() => {
					const texto = 'DOCUMENTOS IMPRESOS'
					return document.body.innerText.includes(texto)
				})

				const mypymeValidations = await page.evaluate(() => {
					const texto = 'INFORMACION IMPORTANTE PARA EMPRESAS MIPYME'
					return document.body.innerText.includes(texto)
				})

				const notCompleted = await page.evaluate(() => {
					const texto = 'no ha finalizado su certificación'
					return document.body.innerText.includes(texto)
				})

				let notAuthorized = await page.evaluate(() => {
					const texto =
						'como Representante Legal, por lo que no podrá Actualizar los datos del Contribuyente.'
					return document.body.innerText.includes(texto)
				})

				let checkboxes = await page.evaluate(() => {
					const texto =
						'Entiendo que la empresa que represento quedará autorizada en el sistema de factura electrónica una vez realizada esta declaración de cumplimientos de requisitos.'
					return document.body.innerText.includes(texto)
				})
				if (checkboxes) {
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC8"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})

					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC1"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC2"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC3"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC4"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC5"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC6"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC7"][value="S"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
				}

				if (notAuthorized) {
					return {
						success: false,
						message:
							'La empresa no está autorizada para operar como emisor de documentos tributarios electrónicos',
						status: 'La empresa no está autorizada para operar',
					}
				}
				if (autorizacionExists) {
					return {
						success: true,
						message:
							'La empresa está autorizada para operar como emisor de documentos tributarios electrónicos',
						status: 'La empresa está autorizada ',
					}
				}
				if (notRepresentanteLegal) {
					return {
						success: true,
						message:
							'La empresa no es Representante Legal, por lo que no podrá Postular al contribuyente en la Factura Electrónica.',
						status: 'La empresa no es Representante Legal',
					}
				}

				if (authorizationNotCompleted || notCompleted) {
					return {
						success: true,
						message:
							'No ha finalizado su certificación, encontrándose en el paso DOCUMENTOS IMPRESOS, por lo que no podrá efectuar la Declaración de Cumplimiento de Requisitos.',
						status: 'IN_REVIEW',
					}
				}

				if (mypymeValidations) {
					await page.waitForSelector('form[name="form1"][action="/cvc_cgi/dte/pe_avance8"]', {
						timeout: 15000,
					})

					// Verificar múltiples selectores para el botón
					const buttonSelectors = [
						'input[name="Aceptar"][value="Continuar con la Declaración"]',
						'input[value="Continuar con la Declaración"]',
						'input[name="Aceptar"][type="submit"]',
					]

					let buttonFound = false
					for (const selector of buttonSelectors) {
						await page.waitForSelector(selector, { timeout: 5000 })
						await Promise.all([
							page.waitForNavigation({
								waitUntil: 'networkidle0',
								timeout: 20000,
							}),
							page.click(selector),
						])

						buttonFound = true
						break
					}

					if (!buttonFound) {
						const clicked = await page.evaluate(() => {
							const buttons = Array.from(
								document.querySelectorAll('input[type="submit"], input[type="button"]')
							)
							const continuarButton = buttons.find(
								(btn) =>
									btn.value === 'Continuar con la Declaración' || btn.value.includes('Continuar')
							)

							if (continuarButton) {
								continuarButton.click()
								return true
							}
							return false
						})

						if (!clicked) {
							throw new Error(
								'No se pudo encontrar ni hacer clic en el botón "Continuar con la Declaración"'
							)
						}
					}
					await new Promise((resolve) => setTimeout(resolve, 5000))
					const isDeclarationForm = await page.evaluate(() => {
						const form = document.querySelector('form[name="form1"][action="/cvc_cgi/dte/pe_avance9"]')
						return form !== null
					})

					if (isDeclarationForm) {
						// Esperar a que el formulario esté completamente cargado
						await page.waitForSelector('form[name="form1"][action="/cvc_cgi/dte/pe_avance9"]', {
							timeout: 10000,
						})

						// Marcar todos los checkboxes
						await page.evaluate(() => {
							const checkboxes = document.querySelectorAll('input[type="checkbox"]')
							checkboxes.forEach((checkbox) => {
								if (!checkbox.checked) {
									checkbox.checked = true
								}
							})
						})
						// Esperar un momento para que se procesen los cambios
						await new Promise((resolve) => setTimeout(resolve, 2000))

						// Hacer clic en "Confirmar Declaración"
						await Promise.all([
							page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 20000 }),
							page.click('input[name="CONFIRMAR"][value="Confirmar Declaración"]'),
						])
						// Esperar a que la página se procese
						await new Promise((resolve) => setTimeout(resolve, 5000))
					}

					return {
						status: 'COMPLETED',
					}
				}

				await new Promise((resolve) => setTimeout(resolve, 5000))
				if (typeSet === 'FDC') {
					await page.evaluate(() => {
						const check = document.querySelector('input[name="OPC1"][value="46"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
				}

				if (typeSet === 'EXC') {
					await page.evaluate(() => {
						const check = document.querySelector('input[type="checkbox"][value="34"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
				}

				if (typeSet === 'GD') {
					await page.evaluate(() => {
						const check = document.querySelector('input[type="checkbox"][value="52"]')
						if (check && !check.checked) {
							check.checked = true
						}
					})
				}

				// Esperar un pequeño tiempo para asegurar que el check se marque
				await new Promise((resolve) => setTimeout(resolve, 500))

				// Hacer clic en el botón "Confirmar Declaración"
				if (typeSet === 'BASIC') {
					await Promise.all([
						page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
						page.click('input[name="CONFIRMAR"][type="submit"]'),
					])
				} else {
					await Promise.all([
						page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
						page.click('input[name="Confirma"][type="submit"]'),
					])
				}

				return {
					status: 'COMPLETED',
				}
			} catch (error) {
				let scErr = new ScrapperError(ErrorCodes.UNKNOWN, {
					stack: error.stack,
					displayError: 'Error al declarar avance FDC Set',
				})
				throw await scErr.withPageInfo(page, `declare_advance_fdc_set_${rut}`)
			}
		})
	})
}

/** REQUEST SET DE BOLETAS ELECTRONICAS **/
certificationService.requestElectronicBillSet = async ({ certFile, certPass, rutEnterprise }) => {
	let alertMessages = []
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certFile, certPass, async () => {
			const page = await PupService.resetContext(context)
			//Logica se inscripción de facturas en el mercado
			const [rut, dv] = splitRut(rutEnterprise)
			try {
				await page.goto('https://www4.sii.cl/certBolElectDteInternet/?SET=1', {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})

				page.on('dialog', async (dialog) => {
					alertMessages.push(dialog.message())
					await dialog.accept()
				})

				// Esperar a que aparezcan los inputs
				await page.waitForSelector('input[type="text"][maxlength="8"]')
				await page.waitForSelector('input[type="text"][maxlength="1"]')

				// Llenar el RUT
				await page.type('input[type="text"][maxlength="8"]', rut)

				await new Promise((resolve) => setTimeout(resolve, 1000))

				// Llenar el DV
				await page.type('input[type="text"][maxlength="1"]', dv)

				// Buscar y hacer clic en el botón "Confirmar Empresa"
				const confirmarButton = await page.$('input[value="Confirmar Empresa"]')
				if (confirmarButton) {
					await confirmarButton.click()
				} else {
					// Si no encuentra el botón específico, buscar cualquier botón que contenga "Confirmar"
					const buttons = await page.$$('input[type="button"], input[type="submit"], button')
					for (const button of buttons) {
						const value = await page.evaluate((el) => el.value || el.textContent, button)
						if (value && value.toLowerCase().includes('confirmar')) {
							await button.click()
							break
						}
					}
				}

				await new Promise((resolve) => setTimeout(resolve, 1000))
				//
				await page.waitForSelector('input[type="checkbox"][value="on"]')

				// Hacer clic en el checkbox usando evaluate para ser más seguro
				await page.evaluate(() => {
					const checkbox = document.querySelector('input[type="checkbox"][value="on"]')
					if (checkbox && !checkbox.checked) {
						checkbox.click()
					}
				})

				// Rellenar el correo electrónico
				await page.waitForSelector('input[type="text"]')
				const emailInputs = await page.$$('input[type="text"]')
				for (const input of emailInputs) {
					const label = await page.evaluate((el) => {
						const label = el.previousElementSibling || el.parentElement.previousElementSibling
						return label ? label.textContent : ''
					}, input)
					if (label.includes('Correo electrónico Proveedor de Software Boleta Electrónica')) {
						await input.type('sii@wasabil.com')
						break
					}
				}

				// Dar click en "Bajar Nuevo Set"
				const bajarSetButton = await page.$('input[value="Bajar Nuevo Set"]')
				if (bajarSetButton) {
					await bajarSetButton.click()
				} else {
					const buttons = await page.$$('input[type="button"], input[type="submit"], button')
					for (const button of buttons) {
						const value = await page.evaluate((el) => el.value || el.textContent, button)
						if (value && value.toLowerCase().includes('bajar nuevo set')) {
							await button.click()
							break
						}
					}
				}

				await new Promise((resolve) => setTimeout(resolve, 5000))

				return {
					status: 'REQUESTED_SUCCESS',
				}
			} catch (err) {
				const scrapperError = err.isScrapperError
					? err
					: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

				err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
				throw await scrapperError.withPageInfo(page, `inscription_invoices_market_${rut}`)
			}
		})
	})
}

/** ENVIAR SET DE BOLETAS ELECTRONICAS **/
certificationService.sendElectronicBillSet = async ({ rut, dv, certFile, certPass, fileTestBilling }) => {
	let alertMessages = []
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certFile, certPass, async () => {
			const page = await PupService.resetContext(context)

			try {
				await page.goto('https://maullin.sii.cl/cgi_dte/UPL/DTEauth?1', {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})
				page.on('dialog', async (dialog) => {
					alertMessages.push(dialog.message())
					await dialog.accept()
				})
				await page.waitForSelector('form[name="fUpload"]')
				await page.waitForSelector('input[type="FILE"][name="archivo"]')
				await page.waitForSelector('input[name="rutCompany"]')
				await page.waitForSelector('input[name="dvCompany"]')
				await page.type('input[name="rutCompany"]', rut)
				await page.type('input[name="dvCompany"]', dv)
				const xmlBuffer = Buffer.from(fileTestBilling, 'base64')
				const tempXmlPath = `./temp_${Date.now()}.xml`
				fsSync.writeFileSync(tempXmlPath, xmlBuffer)

				try {
					const fileInput = await page.$('input[type="FILE"][name="archivo"]')
					await fileInput.uploadFile(tempXmlPath)
					await new Promise((resolve) => setTimeout(resolve, 2000))
					await page.click('input[type="button"][value="Enviar"]')
					await new Promise((resolve) => setTimeout(resolve, 3000))
					const identificadorEnvio = await page.evaluate(() => {
						const strongs = Array.from(document.querySelectorAll('strong'))

						for (const strong of strongs) {
							const parentText = strong.parentElement?.textContent || ''
							if (parentText.includes('Identificador de envío')) {
								return strong.textContent.trim()
							}
						}
						const pageText = document.body.innerText
						const match = pageText.match(/Identificador de envío\s*:\s*(\d+)/)

						if (match) {
							return match[1]
						}

						return null
					})

					const pageContent = await page.evaluate(() => document.body.innerText)

					if (identificadorEnvio) {
						return identificadorEnvio
					} else {
						return {
							success: false,
							message: 'No se pudo obtener el Identificador de envío',
							pageContent: pageContent,
							alertMessages: alertMessages,
						}
					}
				} finally {
					if (fsSync.existsSync(tempXmlPath)) {
						fsSync.unlinkSync(tempXmlPath)
					}
				}
			} catch (err) {
				const scrapperError = err.isScrapperError
					? err
					: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

				err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
				throw await scrapperError.withPageInfo(page, `send_electronic_bill_set_${rut}`)
			}
		})
	})
}

/**** DECLARAR SET DE BOLETAS ELECTRONICAS ****/
/**** DECLARAR SET DE BOLETAS ELECTRONICAS ****/
certificationService.declareSetElectronicBill = async (rutEnterprise, certPfxFile, certPfxPass, trackId) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certPfxFile, certPfxPass, async () => {
			const page = await PupService.resetContext(context)
			const [rut, dv] = rutEnterprise.split('-')
			try {
				await page.goto('https://www4.sii.cl/certBolElectDteInternet/?SET=2', {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})

				// Esperar a que aparezcan los inputs
				await page.waitForSelector('input[type="text"][maxlength="8"]')
				await page.waitForSelector('input[type="text"][maxlength="1"]')
				await page.type('input[type="text"][maxlength="8"]', rut)
				await new Promise((resolve) => setTimeout(resolve, 1000))
				await page.type('input[type="text"][maxlength="1"]', dv)
				const confirmarButton = await page.$('input[value="Confirmar Empresa"]')
				if (confirmarButton) {
					await confirmarButton.click()
				} else {
					// Si no encuentra el botón específico, buscar cualquier botón que contenga "Confirmar"
					const buttons = await page.$$('input[type="button"], input[type="submit"], button')
					for (const button of buttons) {
						const value = await page.evaluate((el) => el.value || el.textContent, button)
						if (value && value.toLowerCase().includes('confirmar')) {
							await button.click()
							break
						}
					}
				}
				await new Promise((resolve) => setTimeout(resolve, 10000))

				// Esperar a que aparezca el formulario de validación
				await page.waitForSelector('input[type="text"][maxlength="15"]')

				// Ingresar el trackId en el input
				await page.type('input[type="text"][maxlength="15"]', trackId)

				await new Promise((resolve) => setTimeout(resolve, 10000))

				let botonClickeado = false
				let intentos = 0
				const maxIntentos = 5

				while (!botonClickeado && intentos < maxIntentos) {
					intentos++
					console.log(`Intento ${intentos} de hacer clic en "Solicitar validación"`)

					botonClickeado = await page.evaluate(() => {
						const selectors = [
							'button.btn.btn-default',
							'input[type="button"]',
							'button[type="button"]',
						]

						for (const selector of selectors) {
							const buttons = Array.from(document.querySelectorAll(selector))
							const solicitarButton = buttons.find(
								(button) =>
									button.textContent.includes('Solicitar validación') ||
									button.textContent.includes('Solicitar validaón') ||
									button.value === 'Solicitar validación'
							)

							if (solicitarButton) {
								console.log('Botón encontrado:', solicitarButton.textContent || solicitarButton.value)
								solicitarButton.click()
								return true
							}
						}

						// Si no encuentra por texto, buscar por posición (último botón)
						const allButtons = Array.from(document.querySelectorAll('button, input[type="button"]'))
						if (allButtons.length > 0) {
							const lastButton = allButtons[allButtons.length - 1]
							console.log(
								'Haciendo clic en último botón encontrado:',
								lastButton.textContent || lastButton.value
							)
							lastButton.click()
							return true
						}

						return false
					})

					if (!botonClickeado) {
						console.log(`Intento ${intentos} falló, esperando 2 segundos...`)
						await new Promise((resolve) => setTimeout(resolve, 2000))
					}
				}

				if (!botonClickeado) {
					throw new Error('No se pudo hacer clic en "Solicitar validación" después de 5 intentos')
				}
				await new Promise((resolve) => setTimeout(resolve, 5000))
				return true
			} catch (err) {
				const scrapperError = err.isScrapperError
					? err
					: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

				err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
				throw await scrapperError.withPageInfo(page, `inscription_invoices_market_${rut}`)
			}
		})
	})
}

certificationService.declareCompletedBilling = async (rutEnterprise, certPfxFile, certPfxPass) => {
	return await PupService.contextWrapper('certification', async (context) => {
		return await SiiAuthService.certLoginWrapper(context, certPfxFile, certPfxPass, async () => {
			const page = await PupService.resetContext(context)
			const [rut, dv] = rutEnterprise.split('-')
			try {
				await page.goto('https://www4.sii.cl/certBolElectDteInternet/', {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})

				// Esperar a que aparezcan los inputs
				await page.waitForSelector('input[type="text"][maxlength="8"]')
				await page.waitForSelector('input[type="text"][maxlength="1"]')
				await page.type('input[type="text"][maxlength="8"]', rut)
				await new Promise((resolve) => setTimeout(resolve, 1000))
				await page.type('input[type="text"][maxlength="1"]', dv)

				const confirmarButton = await page.$('input[value="Confirmar Empresa"]')
				if (confirmarButton) {
					await confirmarButton.click()
				} else {
					// Si no encuentra el botón específico, buscar cualquier botón que contenga "Confirmar"
					const buttons = await page.$$('input[type="button"], input[type="submit"], button')
					for (const button of buttons) {
						const value = await page.evaluate((el) => el.value || el.textContent, button)
						if (value && value.toLowerCase().includes('confirmar')) {
							await button.click()
							break
						}
					}
				}

				await new Promise((resolve) => setTimeout(resolve, 5000))

				// ELIMINAR ESTA LÍNEA PROBLEMÁTICA:
				// En su lugar, esperar a que aparezcan los checkboxes:
				await page.waitForSelector('input[type="checkbox"][value="on"]', { timeout: 30000 })
				// Marcar todos los checkboxes
				await page.evaluate(() => {
					const checkboxes = document.querySelectorAll('input[type="checkbox"][value="on"]')
					console.log(`Encontrados ${checkboxes.length} checkboxes`)

					checkboxes.forEach((checkbox, index) => {
						checkbox.checked = true
						checkbox.dispatchEvent(new Event('change', { bubbles: true }))
						checkbox.dispatchEvent(new Event('click', { bubbles: true }))
						console.log(`Checkbox ${index + 1} (${checkbox.id}) marcado`)
					})
				})
				// Rellenar el formulario de forma más específica
				await page.evaluate(
					({ rut, dv }) => {
						// 1. Link de Consulta de Boleta Electrónica
						console.log('RUT y DV proveedor rellenados:', rut, dv)
						const linkInput = document.querySelector('input[type="text"][maxlength="100"]')
						if (linkInput) linkInput.value = 'www.sii.cl'

						// 2. Nombre Proveedor de Software Boleta Electrónica
						const nombreInput = document.querySelector('input[type="text"][maxlength="30"]')
						if (nombreInput) nombreInput.value = 'WASABIL'

						// 3. Correo electrónico Proveedor de Software Boleta Electrónica
						const emailInputs = document.querySelectorAll('input[type="text"]')
						// Encontrar el input de email que no tiene maxlength (el último)
						const emailInput = Array.from(emailInputs).find((input) => !input.hasAttribute('maxlength'))
						if (emailInput) emailInput.value = 'sii@wasabil.com'

						const rutTables = document.querySelectorAll('table[border="0"][style*="width: 170px"]')
						for (const table of rutTables) {
							const rutInput = table.querySelector('input[type="text"][maxlength="8"]')
							const dvInput = table.querySelector('input[type="text"][maxlength="1"]')

							if (rutInput && dvInput) {
								rutInput.value = '77391967'
								dvInput.value = '4'
								/* 	console.log('RUT y DV proveedor rellenados:', rut, dv) */
								break
							}
						}
					},
					{ rut, dv }
				)
				await new Promise((resolve) => setTimeout(resolve, 1000))
				// Hacer clic en "Grabar Declaración"
				await page.evaluate(() => {
					const buttons = Array.from(document.querySelectorAll('button.btn.btn-default'))
					const grabarButton = buttons.find((button) =>
						button.textContent.includes('Grabar Declaración')
					)
					if (grabarButton) {
						grabarButton.click()
					}
				})
				// Esperar la respuesta
				await new Promise((resolve) => setTimeout(resolve, 3000))
				return {
					status: 'COMPLETED',
				}
			} catch (err) {
				const scrapperError = err.isScrapperError
					? err
					: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

				err.displayError = uniq([err.displayError].filter(Boolean)).join(' | ')
				throw await scrapperError.withPageInfo(page, `declare_completed_billing_${rut}`)
			}
		})
	})
}

module.exports = certificationService


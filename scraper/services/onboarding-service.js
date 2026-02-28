const uniq = require('lodash/uniq')
const PupService = require('./pup-service')
const SiiAuthService = require('./sii-auth-service')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')
const { splitRut } = require('../utils/rut-helpers')
const { catchAndRetry } = require('../utils/helpers')
const OnboardingService = {}

// Número de reintentos para operaciones críticas
const MAX_RETRIES = 5
const RETRY_DELAY_MS = 2000

OnboardingService.getValidationsOnboarding = async (rut, certFile, certPass) => {
	// Reintentar el login con certificado si falla
	return await SiiAuthService.certLoginWrapper('onboarding', certFile, certPass, async (context) => {
		const page = await PupService.resetContext(context)
		const alertMessages = []

		// Handler único para todos los modales/diálogos
		page.on('dialog', async (dialog) => {
			const message = dialog.message()

			alertMessages.push(message)
			await dialog.accept()
		})

		const documents = [46, 33, 34, 52, 56, 61, 39, 41]
		const [rutNumber, rutDv] = splitRut(rut)

		try {
			return await catchAndRetry(MAX_RETRIES, RETRY_DELAY_MS, async () => {
				/*const url = 'https://maullin.sii.cl/cvc_cgi/dte/of_solicita_folios'
				await page.goto(url, {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})
				// Wait and fill form fields
				await page.waitForSelector('input[name="RUT_EMP"]')
				await page.waitForSelector('input[name="DV_EMP"]')
				await page.type('input[name="RUT_EMP"]', rutNumber)
				await page.type('input[name="DV_EMP"]', rutDv)

				// Use correct selector for Continue button
				await page.waitForSelector('input[name="ACEPTAR"][value="Continuar"]')
				await page.click('input[name="ACEPTAR"][value="Continuar"]')
				let documentMaulling
				const resultMaulling = await Promise.race([
					page
						.waitForFunction(() => {
							return documentMaulling?.body?.innerText?.includes(
								'No ha sido posible completar su solicitud. Esto debido a que no está autorizado para ingresar a esta opción.'
							)
						})
						.catch(() => false)
						.then(() => {
							return 'NOT_AUTHORIZED_FOR_ENTERPRISE'
						}),
					page
						.waitForSelector('select[name="COD_DOCTO"]')
						.catch(() => {
							return false
						})
						.then(() => {
							return 'CONTINUE'
						}),
				])

				if (resultMaulling === 'NOT_AUTHORIZED_FOR_ENTERPRISE') {
					return []
				} else if (!resultMaulling) {
					return []
				}

				const notAutorized = await page.evaluate(() => {
					return document.body.innerText.includes(
						'usted no está autorizado por la empresa para ingresar a esta opción'
					)
				})

				if (notAutorized) {
					const errorMessage = 'No está autorizado por la empresa para ingresar a esta opción'
					throw new Error(errorMessage)
				}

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
				const codigoExiste = await page.evaluate((codigo) => {
					const selector = document.querySelector('select[name="COD_DOCTO"]')
					const options = Array.from(selector.options)
					return options.some((option) => option.value === codigo)
				}, '33')

				if (!codigoExiste) {
					throw new Error(
						`El código de documento ${'33'} no está disponible para selección. Opciones disponibles: ${JSON.stringify(
							opcionesDisponibles + alertMessages
						)}`
					)
				}

				// Seleccionar el tipo de documento y esperar a que aparezca el modal o se cargue el formulario
				await page.select('select[name="COD_DOCTO"]', '33')

				// Esperar un momento para que aparezca el modal o se actualice la página
				await new Promise((resolve) => setTimeout(resolve, 1500))

				// Verificar si hubo algún modal con mensaje de Verificación de Actividades
				const modalWithActivityVerification = alertMessages.find(
					(msg) =>
						msg.includes('no registra Verificacion de Actividades') ||
						msg.includes('no registra Verificación de Actividades')
				)

				if (modalWithActivityVerification) {
					const error = new ScrapperError(ErrorCodes.NO_ACTIVITY_VERIFICATION)
					error.displayError =
						'No puede emitir este tipo de documento porque no registra Verificación de Actividades. Debe solicitarla en el sitio del SII en: Peticiones Administrativas > Verificación de actividad.'
					// No reintentes si es este error específico
					throw error
				}

				// También verificar en el HTML de la página por si el mensaje aparece ahí
				const verificationsActivitiesHtml = await page.evaluate(() => {
					const text = 'no registra Verificacion de Actividades'
					return document.body.innerText.includes(text)
				})

				if (verificationsActivitiesHtml) {
					const error = new ScrapperError(ErrorCodes.NO_ACTIVITY_VERIFICATION)
					error.displayError =
						'No puede emitir este tipo de documento porque no registra Verificación de Actividades. Debe solicitarla en el sitio del SII en: Peticiones Administrativas > Verificación de actividad.'
					// No reintentes si es este error específico
					throw error
				}*/

				let documentValidations = []
				// Reintentar la navegación si falla
				await catchAndRetry(MAX_RETRIES, RETRY_DELAY_MS, async () => {
					await page.goto('https://palena.sii.cl/cvc_cgi/dte/of_solicita_folios', {
						waitUntil: 'networkidle0',
						timeout: 30000,
					})
				})

				// Wait and fill form fields
				await page.waitForSelector('input[name="RUT_EMP"]')
				await page.waitForSelector('input[name="DV_EMP"]')

				await page.type('input[name="RUT_EMP"]', rutNumber)
				await page.type('input[name="DV_EMP"]', rutDv)

				// Use correct selector for Continue button
				await page.waitForSelector('input[name="ACEPTAR"][value="Continuar"]')
				await page.click('input[name="ACEPTAR"][value="Continuar"]')

				let document
				const result = await Promise.race([
					page
						.waitForFunction(() => {
							return document?.body?.innerText?.includes(
								'No ha sido posible completar su solicitud. Esto debido a que no está autorizado para ingresar a esta opción.'
							)
						})
						.catch(() => false)
						.then(() => {
							return 'NOT_AUTHORIZED_FOR_ENTERPRISE'
						}),
					page
						.waitForSelector('select[name="COD_DOCTO"]')
						.catch(() => {
							return false
						})
						.then(() => {
							return 'CONTINUE'
						}),
				])
				if (result === 'NOT_AUTHORIZED_FOR_ENTERPRISE') {
					return []
				} else if (!result) {
					throw new Error('No se pudo obtener la información de los documentos')
				}
				const optionsAvailable = await page.evaluate(() => {
					const selector = document.querySelector('select[name="COD_DOCTO"]')
					const options = Array.from(selector.options)
					return options.map((option) => ({
						value: option.value,
						text: option.text,
					}))
				})
				const valueExists = optionsAvailable.some((option) => option.value === String(document))
				documentValidations.push({
					document,
					available: valueExists,
				})

				return documents.map((document) => {
					const valueExists = optionsAvailable.some((option) => option.value === String(document))
					return {
						document,
						available: valueExists,
					}
				})
			})
		} catch (err) {
			// Si es un error definitivo (NO_ACTIVITY_VERIFICATION), no reintentar
			if (err.isScrapperError && err.errorCode === ErrorCodes.NO_ACTIVITY_VERIFICATION) {
				throw err
			}

			const scrapperError = err.isScrapperError
				? err
				: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })

			err.displayError = uniq([err.displayError, ...alertMessages].filter(Boolean)).join(' | ')
			throw await scrapperError.withPageInfo(page, `get_documents_available_${rut}`)
		}
	})
}

/* 	Se va a utilizar cuando habilitemos los otros documentos	for (const document of documents) {
		

const codeExists = optionsAvailable.some((option) => option.value === String(document))
			if (!codeExists) {
				continue
			}
			await page.select('select[name="COD_DOCTO"]', String(document))
			
			await new Promise((resolve) => setTimeout(resolve, 10000))
			const verificationsActivitiesHtml = await page.evaluate(() => {
				const text =
					'No ha sido posible completar su solicitud. Esto debido a que El Servicio de Impuestos Internos informa que no puede emitir este tipo de documento tributario electronico porque no registra Verificacion de Actividades. Para solucionarlo debe solicitar esta verificacion en nuestro sitio web del SII, menu Peticiones Administrativas, luego en Verificacion de actividad, o bien, en las oficinas del SII correspondiente a su domicilio.'
				return document.body.innerText.includes(text)
			})
			if (verificationsActivitiesHtml) {
				documentValidations.push({
					document,
					available: false,
					status: 'NOT_VERIFICATION_ACTIVITIES',
				})
				continue
			}

			const notInvoiceMarketForContribution = await page.evaluate(() => {
				const text =
					'No ha sido posible completar su solicitud. Esto debido a que No puede descargar folios de boleta electrónica. Contribuyente es usuario de Sistema de Emisión de Boletas Electrónicas SII.'
				return document.body.innerText.includes(text)
			})
			if (notInvoiceMarketForContribution) {
				documentValidations.push({
					document,
					available: false,
					status: 'NOT_INVOICE_MARKET_FOR_CONTRIBUTION',
				})
				continue
			}

			const notInvoiceMarketFor = await page.evaluate(() => {
				const text =
					'No puede descargar folios de boleta electrónica. Contribuyente es usuario de Sistema de Emisión de Boletas Electrónicas SII.'
				return document.body.innerText.includes(text)
			})
			if (notInvoiceMarketFor) {
				documentValidations.push({
					document,
					available: false,
					status: 'NOT_INVOICE_MARKET_FOR_CONTRIBUTION',
				})
				continue

			}

			const notInvoiceMarketForTimbrage = await page.evaluate(() => {
				const text =
					'NO SE AUTORIZA TIMBRAJE ELECTRÓNICA'
				return document.body.innerText.includes(text)
			})
			if (notInvoiceMarketForTimbrage) {
				documentValidations.push({
					document,
					available: false,
					status: 'NOT_INVOICE_MARKET_FOR_TIMBRAGE',
				})
			}
			if (
				document === 34 ||
				document === 39 ||
				document === 41 ||
				document === 52 ||
				document === 110 ||
				document === 111 ||
				document === 112
			) {
				await page.waitForSelector('input[name="CANT_DOCTOS"][type="text"][size="8"][maxlength="8"]', {
					timeout: 5000,
				})

				const inputEnabled = await page.evaluate(() => {
					const cantInput = document.querySelector(
						'input[name="CANT_DOCTOS"][type="text"][size="8"][maxlength="8"]'
					)
					return {
						cantEnabled: !cantInput.disabled,
						cantValue: cantInput.value,
						exists: !!cantInput,
					}
				})

				documentValidations.push({
					document,
					available: inputEnabled.exists && inputEnabled.cantEnabled,
				})
			} else {
			
				await page.waitForSelector('input[name="CANT_DOCTOS"][type="text"][size="8"][maxlength="8"]', {
					timeout: 5000,
				})
				await page.waitForSelector('input[name="MAX_AUTOR"]', { timeout: 5000 })

				const inputsEnabled = await page.evaluate(() => {
					const cantInput = document.querySelector(
						'input[name="CANT_DOCTOS"][type="text"][size="8"][maxlength="8"]'
					)
					const maxInput = document.querySelector('input[name="MAX_AUTOR"]')
					return {
						cantEnabled: !cantInput.disabled,
						maxEnabled: !maxInput.disabled,
						cantValue: cantInput.value,
						maxValue: maxInput.value,
						exists: !!cantInput && !!maxInput,
					}
				})

				documentValidations.push({
					document,
					available: inputsEnabled.exists && inputsEnabled.cantEnabled && inputsEnabled.maxEnabled,
					maxAutorizado: inputsEnabled.maxValue || 0,
				})
			} 
		}

return documentValidations */

OnboardingService.exchangeBox = async (rut, dv, certFile, certPass) => {
	// Reintentar el login con certificado si falla
	return await SiiAuthService.certLoginWrapper('exchangeBox', certFile, certPass, async (context) => {
		const page = await PupService.resetContext(context)
		const document = null
		try {
			// Reintentar la navegación inicial si falla
			await catchAndRetry(MAX_RETRIES, RETRY_DELAY_MS, async () => {
				await page.goto('https://palena.sii.cl/cvc_cgi/dte/ad_empresa1', {
					waitUntil: 'networkidle0',
					timeout: 30000,
				})
			})

			await page.waitForSelector('#conAutenticaDatos', { timeout: 40000 })
			const adminRutInfo = await page.evaluate(() => {
				const rutElement = document.querySelector('#conAutenticaDatos')
				if (rutElement) {
					const rutText = rutElement.textContent
					const rutMatch = rutText.match(/Rut:\s*(\d+)\s*-\s*([0-9K]{1})/)
					if (rutMatch) {
						return {
							rut: rutMatch[1],
							dv: rutMatch[2],
						}
					}
				}
				return null
			})

			await page.waitForSelector('input[name="RUT_EMP"]')
			await page.waitForSelector('input[name="DV_EMP"]')
			await page.type('input[name="RUT_EMP"]', rut)
			await page.type('input[name="DV_EMP"]', dv)
			await page.waitForSelector('input[name="ACEPTAR"][value="Ingresar"]')
			await page.click('input[name="ACEPTAR"][value="Ingresar"]')
			await page.waitForNavigation({ waitUntil: 'networkidle0' })

			//Actualizar casilla

			await new Promise((resolve) => setTimeout(resolve, 3000))
			await Promise.all([
				page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 5000 }),
				page.click('input[name="MOD_EMP"][type="button"][value="Modificar Datos Contribuyente"]'),
			])

			// Esperar a que el formulario esté completamente cargado
			await page.waitForSelector('form[name="form1"][action="/cvc_cgi/dte/ad_empresa4"]')

			// Completar todos los campos del formulario
			await page.evaluate(() => {
				// Nombre del Software
				const nomSw = document.querySelector('input[name="NOM_SW"]')
				if (nomSw) nomSw.value = 'WASABIL'

				// Mail Contacto Empresas
				const mailDte = document.querySelector('input[name="MAIL_DTE"]')
				if (mailDte) mailDte.value = 'sii@wasabil.com'

				// URL
				const url = document.querySelector('input[name="URL"]')
				if (url) url.value = 'www.wasabil.com'
			})

			// Esperar un momento para que se procesen los cambios
			await new Promise((resolve) => setTimeout(resolve, 1000))

			// Hacer clic en "Grabar Datos"
			await Promise.all([
				page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 10000 }),
				page.click('input[name="GRABAR"][type="submit"][value="Grabar Datos"]'),
			])

			//Esperar 3 segundos
			await new Promise((resolve) => setTimeout(resolve, 3000))

			// Reintentar la segunda navegación si falla
			await catchAndRetry(MAX_RETRIES, RETRY_DELAY_MS, async () => {
				await page.goto('https://palena.sii.cl/cvc_cgi/dte/ad_empresa1', {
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
			})
			// Actualizar permisos del usuario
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

			return true
		} catch (error) {
			const scrapperError = error.isScrapperError
				? error
				: new ScrapperError(ErrorCodes.UNKNOWN, { stack: error.stack })

			error.displayError = uniq([error.displayError].filter(Boolean)).join(' | ')
			throw await scrapperError.withPageInfo(page, `upload_printed_samples_${rut}-${dv}`)
		}
	})
}

OnboardingService.exchangeBoxEmailInterchange = async (ruts, certFile, certPass) => {
	// Reintentar el login con certificado si falla
	return await SiiAuthService.certLoginWrapper(
		'exchangeBoxEmailInterchange',
		certFile,
		certPass,
		async (context) => {
			if (!Array.isArray(ruts)) ruts = [ruts]
			const page = await context.newPage()
			let document = null

			const result = {}
			for (const rut of ruts) {
				try {
					// Reintentar la navegación para cada RUT si falla
					await catchAndRetry(MAX_RETRIES, RETRY_DELAY_MS, async () => {
						await page.goto('https://palena.sii.cl/cvc_cgi/dte/ce_consulta_rut', {
							waitUntil: 'networkidle0',
							timeout: 30000,
						})
					})
					const [rutNumber, dv] = splitRut(rut)
					await page.waitForSelector('input[name="RUT_EMP"]')
					await page.type('input[name="RUT_EMP"]', rutNumber)
					await page.type('input[name="DV_EMP"]', dv)
					await page.waitForSelector('input[name="ACEPTAR"][value="Consultar"]')
					await page.click('input[name="ACEPTAR"][value="Consultar"]')
					await new Promise((resolve) => setTimeout(resolve, 10000))

					const mailContacto = await page.evaluate(() => {
						const tables = document.querySelectorAll('table[border="1"]')
						for (const table of tables) {
							const rows = table.querySelectorAll('tr')

							for (const row of rows) {
								const cells = row.querySelectorAll('td')

								if (cells.length >= 2) {
									const firstCell = cells[0].textContent.trim()
									if (
										firstCell.toLowerCase().includes('mail') &&
										firstCell.toLowerCase().includes('contacto')
									) {
										const secondCell = cells[1].textContent.trim()
										const email = secondCell
											.replace(/^\s*&\nbsp;\s*/, '')
											.replace(/^\s*/, '')
											.replace(/\s*$/, '')
											.trim()

										const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
										if (emailRegex.test(email)) {
											return email
										}
									}
								}
							}
						}

						return null
					})
					result[rut] = { email: mailContacto || null }
				} catch (err) {
					result[rut] = { error: err.stack }
					// const scrapperError = error.isScrapperError
					// 	? error
					// 	: new ScrapperError(ErrorCodes.UNKNOWN, { stack: error.stack })

					// error.displayError = uniq([error.displayError].filter(Boolean)).join(' | ')
					// throw await scrapperError.withPageInfo(page, `exchamge_email_box_${rut}`)
				}
			}

			return result
		}
	)
}

module.exports = OnboardingService


const fs = require('fs')
const path = require('path')
const { catchAndRetry, sleep, downloadFileToDisk, parseHtmlTable, devlog } = require('../utils/helpers')
const SiiAuthService = require('./sii-auth-service')
const { splitRut, joinRut, areEqualRuts, cleanRut, formatRut } = require('../utils/rut-helpers')
const PupService = require('./pup-service')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')
const { decrypt } = require('../utils/crypto')
const document = null
// sii service class --------------------------------------------
const SiiService = {}

SiiService.hasInvoiceActive = async function (rut_emp, div_emp, production = true) {
	const [rutNumber, rutDv] = splitRut(`${rut_emp}-${div_emp}`)
	let refUrl = 'https://palena.sii.cl/cvc_cgi/dte/ee_empresa_rut'
	if (!production) {
		refUrl = 'https://maullin.sii.cl/cvc_cgi/dte/ee_empresa_rut'
	}

	const response = await catchAndRetry(3, 3000, () => {
		return fetch(refUrl, {
			headers: {
				Referer: refUrl + '.html',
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

SiiService.hasInvoiceActiveCertification = async function (
	rut_emp,
	div_emp,
	certFile,
	certPass,
	production = false
) {
	return await SiiAuthService.certLoginWrapper(
		'hasInvoiceActiveCertification',
		certFile,
		certPass,
		async (context) => {
			const page = await context.newPage()
			page.on('dialog', async (dialog) => {
				await dialog.accept()
			})

			const [rutNumber, rutDv] = splitRut(`${rut_emp}-${div_emp}`)
			let refUrl = 'https://palena.sii.cl/cvc/dte/ee_empresas_dte.html'
			if (!production) {
				refUrl = 'https://maullin.sii.cl/cvc/dte/ee_empresas_dte.html'
			}

			await page.goto(refUrl, {
				waitUntil: 'networkidle0',
				timeout: 30000,
			})

			await page.waitForSelector('input[name="RUT_EMP"]')
			await page.type('input[name="RUT_EMP"]', rutNumber)
			await page.type('input[name="DV_EMP"]', rutDv)
			await new Promise((resolve) => setTimeout(resolve, 1000))

			await Promise.all([
				page.click('input[name="ACEPTAR"]'),
				page.waitForNavigation({ waitUntil: 'networkidle0' }),
			])

			// Extraer información directamente de la página cargada
			const pageData = await page.evaluate(() => {
				const table = document.querySelector('table[border="1"]')
				if (!table) return null

				const rows = Array.from(table.querySelectorAll('tr'))
				const data = {}

				rows.forEach((row) => {
					const cells = Array.from(row.querySelectorAll('td'))
					if (cells.length >= 2) {
						const label = cells[0].textContent.trim()
						const value = cells[1].textContent.trim()

						if (label.includes('N° Resolución')) {
							data.nro_resolucion = value.replace(/\s+/g, '') || null
						} else if (label.includes('Fecha Resolución')) {
							// Convertir fecha de DD-MM-YYYY a YYYY-MM-DD
							const dateMatch = value.match(/(\d{2})-(\d{2})-(\d{4})/)
							if (dateMatch) {
								data.fecha_resolucion = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`
							} else {
								data.fecha_resolucion = null
							}
						}
					}
				})

				return data
			})

			// Buscar información de factura de compra electrónica
			const fdcInfo = await page.evaluate(() => {
				const tables = Array.from(document.querySelectorAll('table'))
				const fdcTable = tables.find(
					(table) =>
						table.textContent.includes('FACTURA COMPRA ELECTRONICA') && table.textContent.includes('46')
				)

				if (!fdcTable) return { enabled: false, date: null }

				const rows = Array.from(fdcTable.querySelectorAll('tr'))
				const fdcRow = rows.find(
					(row) =>
						row.textContent.includes('FACTURA COMPRA ELECTRONICA') && row.textContent.includes('46')
				)

				if (!fdcRow) return { enabled: false, date: null }

				const dateMatch = fdcRow.textContent.match(/(\d{2})-(\d{2})-(\d{4})/)
				if (dateMatch) {
					return {
						enabled: true,
						date: `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`,
					}
				}

				return { enabled: true, date: null }
			})

			return {
				date: fdcInfo.date,
				enabled: fdcInfo.enabled,
				nro_resolucion: pageData?.nro_resolucion || null,
				fecha_resolucion: pageData?.fecha_resolucion || null,
			}
		}
	)
}

SiiService.authorizedInvoiceEmiter = async function (rutLogin, passLogin, rut_emp, div_emp) {
	return await SiiAuthService.loginWrapper(
		'authorizedInvoiceEmiter',
		rutLogin,
		passLogin,
		async (context) => {
			const page = await context.newPage()
			page.on('dialog', async (dialog) => {
				await dialog.accept()
			})

			try {
				const url = `https://www1.sii.cl/cgi-bin/Portal001/mipeSelEmpresa.cgi?DESDE_DONDE_URL=OPCION%3D33%26TIPO%3D4`
				await page.goto(url)

				const raceResult = await Promise.race([
					page
						.waitForFunction(
							() => {
								return window.location.href.startsWith(
									`https://www1.sii.cl/cgi-bin/Portal001/mipeGenFacEx.cgi?PTDC_CODIGO=33`
								)
							},
							{ timeout: 5000 }
						)
						.then(() => 'direct')
						.catch(() => false),
					page
						.waitForSelector('select[name="RUT_EMP"]', { timeout: 5000 })
						.then(() => 'select')
						.catch(() => false),
				])

				if (raceResult === 'direct') {
					await page.waitForSelector('body')
					let bodyHtml = await page.evaluate(() => {
						return document.body.innerHTML
					})
					let rutFound = bodyHtml.includes(`Rut ${joinRut(rut_emp, div_emp)}`)
					if (rutFound) return true
				} else if (raceResult === 'select') {
					let availableRuts = await page.evaluate(() => {
						return Array.from(document.querySelectorAll('select[name="RUT_EMP"] option')).map((x) => {
							return x.value
						})
					})

					let rut = joinRut(rut_emp, div_emp)
					let rutOptionExists = availableRuts.some((x) => areEqualRuts(x, rut))
					if (rutOptionExists) return true
				}

				let count = 3
				let palenaError
				while (count--) {
					palenaError = null
					try {
						await page.goto(`https://palena.sii.cl/cvc_cgi/dte/eu_enrola_usuarios`)
						await page.waitForSelector('input[name="RUT_EMP"]', { timeout: 10000 })
					} catch (err) {
						let isUnauthorized = await page
							.waitForFunction(
								() => {
									return document.body.textContent.includes(
										'no está autorizado para ingresar a esta opción'
									)
								},
								{ timeout: 3000 }
							)
							.then(() => true)
							.catch(() => false)

						if (isUnauthorized) return false
						palenaError = err
					}
				}

				if (palenaError) throw palenaError

				// input rut
				await page.type('input[name="RUT_EMP"]', String(rut_emp))
				await page.type('input[name="DV_EMP"]', String(div_emp))

				await Promise.all([
					page.click('input[name="ACEPTAR"]'), // selector del botón de envío
					page.waitForNavigation({ waitUntil: 'networkidle0' }),
				])

				//print whole html table
				const html = await page.evaluate(() => {
					let table = Array.from(document.querySelectorAll('table')).find((x) => {
						return x.textContent.includes('Firmar') && x.textContent.includes('Doctos')
					})
					return table?.outerHTML
				})

				if (!html) return false

				const rows = parseHtmlTable(html)
				const foundRow = rows.find((col) => areEqualRuts(col[0], rutLogin))
				if (!foundRow) return false

				//check for 3rd and 4th column == S
				return foundRow[3] == 'S' && foundRow[4] == 'S'
			} catch (err) {
				let scrapperErr =
					err instanceof ScrapperError
						? err
						: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })
				let rutPerson = cleanRut(rutLogin)
				let rutCompany = cleanRut(`${rut_emp}${div_emp}`)
				await scrapperErr.withPageInfo(page, `authorizedInvoiceEmiter_${rutPerson}_${rutCompany}`)
				throw scrapperErr
			}
		}
	)
}

SiiService.authorizedThirHonorariumEmiter = async function (rutLogin, passLogin, rut_emp, div_emp) {
	return await SiiAuthService.loginWrapper(
		'authorizedThirHonorariumEmiter',
		rutLogin,
		passLogin,
		async (context) => {
			const page = await context.newPage()
			try {
				page.on('dialog', async (dialog) => {
					await dialog.accept()
				})
				return true
			} catch (err) {
				let scrapperErr =
					err instanceof ScrapperError
						? err
						: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })
				let rutPerson = cleanRut(rutLogin)
				let rutCompany = cleanRut(`${rut_emp}${div_emp}`)
				throw await scrapperErr.withPageInfo(
					page,
					`authorizedThirHonorariumEmiter_${rutPerson}_${rutCompany}`
				)
			}
		}
	)
}

SiiService.sendAdministrativeRequest = async function (
	rutLogin,
	passLogin,
	rutPerson,
	mail,
	numeroTelefono,
	{ fileDni, file3230, file2117 } = {},
	testing = false
) {
	//https://www4.sii.cl/gestordocumentosinternetui/#!/inicio_b?codigo=1369_77323243174_15000
	//https://www3.sii.cl/sispadinternet/index.html
	//option value 169, folios digitales
	//Autorizacion para emitir facturas de compras para servicios digitales
	return await SiiAuthService.loginWrapper(
		'sendAdministrativeRequest',
		rutLogin,
		passLogin,
		async (context) => {
			const page = await context.newPage()
			page.on('dialog', async (dialog) => {
				await dialog.accept()
			})

			await catchAndRetry(3, 1000, async () => {
				await page.goto('https://www3.sii.cl/sispadinternet/index.html')
			})

			await sleep(3000)
			await page.waitForSelector('#idListMaterias > select')
			await page.select('#idListMaterias > select', '169')

			//write in the textarea #idTextAreaObservaciones > textarea
			let [rutPersonNum, rutPersonDv] = splitRut(rutPerson)
			try {
				await page.type('#idTbxRutMandatario > input', String(rutPersonNum))
				await page.type('#idTbxDvMandatario > input', String(rutPersonDv))
				await page.click('#idTbxRutMandatario > input')
				// eslint-disable-next-line no-unused-vars
			} catch (err) {
				// do nothing because it could fail if it is a person-company
			}
			await sleep(4000)

			await page.type(
				'#idTextAreaObservaciones > textarea',
				'Autorizacion para emitir facturas de compras para servicios digitales'
			)

			await page.waitForSelector(
				'#idContenedorTableCamposEspecificosMateria > div > div.dataWrapper > table > tbody'
			)

			await page.type(
				'#idContenedorTableCamposEspecificosMateria > div > div.dataWrapper > table > tbody > tr > td:nth-child(3) > input',
				String(mail)
			)
			await page.type(
				'#idContenedorTableCamposEspecificosMateria > div > div.dataWrapper > table > tbody > tr:nth-child(3) > td:nth-child(3) > input',
				String(numeroTelefono)
			)

			//click on button #btnGuardar > button
			await page.waitForSelector('#btnGuardar > button')
			await sleep(1000)
			await page.click('#btnGuardar > button')

			//wait for url to be https://www4.sii.cl/gestordocumentosinternetui/#!/adjuntar

			await page.waitForFunction(
				() => {
					return window.location.href.startsWith(
						'https://www4.sii.cl/gestordocumentosinternetui/#!/adjuntar'
					)
				},
				{ timeout: 30000 }
			)

			await sleep(2000)

			//this can be way shorter, we can use a for loop
			const openModalSelectors = [
				'#my-wrapper > div.web-sii.cuerpo > div > div > div > div > table.table.table-bordered.table-sm > tbody > tr:nth-child(1) > td:nth-child(5) > button.boton-naranjo.btn-circle',
				'#my-wrapper > div.web-sii.cuerpo > div > div > div > div > table.table.table-bordered.table-sm > tbody > tr:nth-child(2) > td:nth-child(5) > button.boton-naranjo.btn-circle',
				'#my-wrapper > div.web-sii.cuerpo > div > div > div > div > table.table.table-bordered.table-sm > tbody > tr:nth-child(4) > td:nth-child(5) > button.boton-naranjo.btn-circle',
			]
			const fileInputSelector = 'input[type=file]'
			const fileSubmitSelector = `body > div.modal.fade.ng-scope.ng-isolate-scope.in > div > div > div > div > div > div.ng-scope > div:nth-child(6) > div:nth-child(3) > button`

			const result = {}
			const fileNames = []
			const filesList = [file3230, fileDni, file2117]

			try {
				//duplicate above iteration using for await
				for (let [i, url] of filesList.entries()) {
					await page.waitForSelector(openModalSelectors[i])
					await page.click(openModalSelectors[i])
					await sleep(1000)
					// eslint-disable-next-line no-undef
					const tempPath = await downloadFileToDisk(url, path.join(__dirname, 'temp'))
					const elementHandle = await page.$(fileInputSelector)
					await elementHandle.uploadFile(tempPath)
					await page.click(fileSubmitSelector)
					await sleep(3000)

					await page.waitForFunction(
						(filename) => {
							return !!document
								.querySelector('#my-wrapper > div.web-sii.cuerpo > div > div > div > div > table')
								?.textContent.includes(filename)
						},
						{ timeout: 30000 },
						path.basename(tempPath)
					)

					await sleep(1000)
					fileNames.push(tempPath)
				}

				let volverBtnSelector = 'button[ng-click="volver()"]'
				await page.waitForSelector(volverBtnSelector)
				await page.click(volverBtnSelector)
				//click on volver

				await page.waitForSelector('#PETICIONES_TEXT_FOLIO > input')

				//we get the folio number code from the url
				const url = page.url()
				const urlParts = url.split('codigo=')
				const code = urlParts[1].split('_')[1]

				if (!code) {
					throw new Error('No code found')
				}

				//filter by folio and send
				await page.type('#PETICIONES_TEXT_FOLIO > input', String(code))
				await page.click('#PETICIONES_BTN_BUSCAR > button')
				await page.click(
					'#INTERNET_PETICIONES_REGISTROS > div > div.dataWrapper > table > tbody > tr.fila_alerta > td:nth-child(7) > table > tbody > tr:nth-child(2) > td > div > a'
				)
				await sleep(3000)

				if (!testing) {
					await page.waitForSelector('#btnGuardar > button')
					await page.click('#btnGuardar > button')
					await sleep(4000)
				}

				result.code = code
				result.petitionStatus = 'sent'
			} finally {
				fileNames.forEach((fileName) => {
					fs.unlinkSync(fileName)
				})
			}

			return result
		}
	)
}

SiiService.checkAdministrativeRequestStatus = async function (rutLogin, passLogin, code) {
	return await SiiAuthService.loginWrapper(
		'checkAdministrativeRequestStatus',
		rutLogin,
		passLogin,
		async (context) => {
			const page = await context.newPage()
			page.on('dialog', async (dialog) => {
				await dialog.accept()
			})

			await catchAndRetry(3, 1000, async () => {
				await page.goto('https://www3.sii.cl/sispadinternet/index.html?item=itemTareas')
				// wait for h1 with text "CONSULTA DE ESTADO DE PETICIONES ADMINISTRATIVAS"
				await page.waitForFunction(
					() => {
						let h1s = Array.from(document.querySelectorAll('h1'))
						return h1s.some((h1) =>
							h1.textContent.includes('CONSULTA DE ESTADO DE PETICIONES ADMINISTRATIVAS')
						)
					},
					{ timeout: 10000 }
				)
			})

			await page.waitForSelector('#PETICIONES_TEXT_FOLIO > input')
			await page.type('#PETICIONES_TEXT_FOLIO > input', String(code))
			await page.click('#PETICIONES_BTN_BUSCAR > button')

			try {
				await page.waitForFunction(
					(code) => {
						let firstCode = document
							.querySelector(
								'#INTERNET_PETICIONES_REGISTROS .dataWrapper > table > tbody > tr:nth-child(2) > td:nth-child(1)'
							)
							?.textContent.trim()
						return code == firstCode
					},
					{ timeout: 10000 },
					code
				)
				// eslint-disable-next-line no-unused-vars
			} catch (err) {
				return 'not_found'
			}

			const status = await page.evaluate(() => {
				const status = document.querySelector(
					'#INTERNET_PETICIONES_REGISTROS .dataWrapper > table > tbody > tr:nth-child(2) > td:nth-child(6)'
				)?.textContent
				return String(status || '')
					.trim()
					.toLowerCase()
			})

			return status
		}
	)
}

SiiService.getThirdPartyTaxSituation = async function (rut_third_party, recaptchaToken = null) {
	return await SiiAuthService.loginWrapper(
		'getThirdPartyTaxSituation',
		'77391967-4',
		'sinvda360',
		async (context) => {
			const formattedRut = formatRut(rut_third_party)
			const cleanRutValue = cleanRut(rut_third_party)
			const page = await context.newPage()
			page.on('dialog', async (dialog) => {
				await dialog.accept()
			})

			try {
				await page.goto('https://www2.sii.cl/stc/noauthz', {
					waitUntil: 'networkidle0',
					timeout: 45000,
				})

				await page.waitForSelector('input.rut-form', { timeout: 15000 })
				await page.focus('input.rut-form')
				await page.click('input.rut-form', { clickCount: 3 })
				await page.type('input.rut-form', formattedRut)

				// Try to get reCaptcha token automatically if not provided
				let tokenToUse = recaptchaToken

				if (!tokenToUse) {
					devlog('[getThirdPartyTaxSituation] No token provided, attempting to capture automatically...')
					// Wait a bit for reCaptcha to potentially load
					await sleep(2000)

					// Try to execute reCaptcha and capture the token
					devlog('[getThirdPartyTaxSituation] Attempting to execute grecaptcha...')
					tokenToUse = await page.evaluate(() => {
						return new Promise((resolve) => {
							// Check if reCaptcha is loaded
							if (window.grecaptcha) {
								try {
									// Try to find the site key
									const recaptchaElement = document.querySelector('.g-recaptcha, [data-sitekey]')
									const siteKey = recaptchaElement?.getAttribute('data-sitekey')

									// If it's an invisible reCaptcha, try to execute it
									if (window.grecaptcha.execute) {
										if (siteKey) {
											window.grecaptcha
												.execute(siteKey)
												.then((token) => {
													resolve(token)
												})
												.catch(() => {
													resolve(null)
												})
										} else {
											// Try with widget ID 0
											window.grecaptcha
												.execute(0)
												.then((token) => {
													resolve(token)
												})
												.catch(() => {
													resolve(null)
												})
										}
									} else if (window.grecaptcha.enterprise && window.grecaptcha.enterprise.execute) {
										// Try enterprise version
										if (siteKey) {
											window.grecaptcha.enterprise
												.execute(siteKey, { action: 'submit' })
												.then((token) => {
													resolve(token)
												})
												.catch(() => {
													resolve(null)
												})
										} else {
											resolve(null)
										}
									} else {
										resolve(null)
									}
								} catch (e) {
									resolve(null)
								}
							} else {
								resolve(null)
							}

							// Timeout after 5 seconds
							setTimeout(() => resolve(null), 5000)
						})
					})

					// If we didn't get a token from execute(), try waiting for it to appear in the textarea
					if (!tokenToUse) {
						devlog(
							'[getThirdPartyTaxSituation] grecaptcha.execute() did not return token, waiting for auto-generation...'
						)
						// Sometimes reCaptcha invisible runs automatically after user interaction
						// Let's wait and see if a token appears
						tokenToUse = await page.evaluate(() => {
							return new Promise((resolve) => {
								let resolved = false

								const checkToken = () => {
									if (resolved) return
									const textarea = document.getElementById('g-recaptcha-response')
									if (textarea && textarea.value && textarea.value.length > 50) {
										resolved = true
										resolve(textarea.value)
										return true
									}
									return false
								}

								// Check immediately
								if (checkToken()) return

								// Then check every 500ms for up to 5 seconds
								let attempts = 0
								const interval = setInterval(() => {
									attempts++
									if (checkToken() || attempts >= 10) {
										clearInterval(interval)
										if (!resolved) {
											resolved = true
											resolve(null)
										}
									}
								}, 500)
							})
						})

						if (tokenToUse) {
							devlog(
								'[getThirdPartyTaxSituation] Token auto-captured from textarea:',
								tokenToUse.substring(0, 50) + '...'
							)
							await sleep(500)
						} else {
							devlog('[getThirdPartyTaxSituation] Failed to auto-capture token')
						}
					} else {
						devlog(
							'[getThirdPartyTaxSituation] Token obtained via grecaptcha.execute():',
							tokenToUse.substring(0, 50) + '...'
						)
						await sleep(1000)
					}
				} else {
					devlog(
						'[getThirdPartyTaxSituation] Using provided token:',
						tokenToUse.substring(0, 50) + '...'
					)
				}

				// Inject reCaptcha token if we have one (either provided or auto-captured)
				if (tokenToUse) {
					devlog('[getThirdPartyTaxSituation] Injecting token into page...')
					await page.evaluate((token) => {
						const textarea = document.getElementById('g-recaptcha-response')
						if (textarea) {
							textarea.value = token
							textarea.innerHTML = token
						}
						// Also try to set it in the grecaptcha object if available
						if (window.grecaptcha && window.grecaptcha.getResponse) {
							try {
								const widgetId = 0 // Usually the first widget
								if (window.grecaptcha.enterprise) {
									window.grecaptcha.enterprise.execute = () => Promise.resolve(token)
								}
							} catch (e) {
								// Silent fail, token injection in textarea should be enough
							}
						}
					}, tokenToUse)
					await sleep(1000) // Give time for token to be processed
				}

				// Wait for the submit button and click it
				await sleep(500) // Small delay to ensure page is fully loaded

				devlog('[getThirdPartyTaxSituation] Looking for submit button...')
				// Try multiple selectors to find the button
				const buttonSelector = await page.evaluate(() => {
					// Try to find by value
					let button = Array.from(document.querySelectorAll('input[type="button"]')).find((btn) => {
						return btn.value && btn.value.toLowerCase().includes('consultar situación tributaria')
					})
					if (button) return 'input[value="Consultar Situación Tributaria"]'

					// Try by class
					button = document.querySelector('.button-azul')
					if (button && button.textContent.toLowerCase().includes('consultar')) {
						return '.button-azul'
					}

					// Try by name
					button = document.querySelector('input[name="Consultar"]')
					if (button) return 'input[name="Consultar"]'

					return null
				})

				if (!buttonSelector) {
					throw new ScrapperError(ErrorCodes.UNKNOWN, {
						displayError: 'No se encontró el botón "Consultar Situación Tributaria"',
					})
				}

				devlog('[getThirdPartyTaxSituation] Button found:', buttonSelector)
				devlog('[getThirdPartyTaxSituation] Clicking submit button...')

				const navigationPromise = page
					.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 })
					.catch(() => null)

				// Click the button using page.click() for better event handling
				await page.click(buttonSelector)
				devlog('[getThirdPartyTaxSituation] Waiting for navigation...')
				await navigationPromise
				devlog('[getThirdPartyTaxSituation] Navigation completed')

				// Check for reCaptcha error
				const recaptchaError = await page.evaluate(() => {
					const bodyText = document.body.textContent || ''
					if (
						bodyText.includes('usuario no autorizado por ReCaptcha') ||
						bodyText.includes('No ha sido posible completar su solicitud')
					) {
						return true
					}
					return false
				})

				if (recaptchaError) {
					throw new ScrapperError(ErrorCodes.RECAPTCHA_REQUIRED, {
						displayError:
							'La consulta requiere resolver reCaptcha. Por favor, proporcione un token de reCaptcha válido. Consulte la documentación para más información.',
					})
				}

				const hasResult = await page
					.waitForFunction(
						() => {
							const resultHeading = document.querySelector('.titulo .titulos')
							const rutInputExists = document.querySelector('input.rut-form')
							return !!resultHeading && !rutInputExists
						},
						{ timeout: 15000 }
					)
					.then(() => true)
					.catch(async () => {
						const errorMessage = await page.evaluate(() => {
							const alerts = Array.from(document.querySelectorAll('.alert, .mensaje-error, .texto'))
							const candidate = alerts
								.map((el) => el.textContent.replace(/\s+/g, ' ').trim())
								.find((text) => /no/i.test(text) && /encuentra|existe/i.test(text))
							return candidate || null
						})
						throw new ScrapperError(ErrorCodes.THIRD_PARTY_NOT_FOUND, {
							displayError: errorMessage || 'Contribuyente no encontrado',
						})
					})

				if (!hasResult) {
					throw new ScrapperError(ErrorCodes.THIRD_PARTY_NOT_FOUND, {
						displayError: 'Contribuyente no encontrado',
					})
				}

				await page.$$eval('.open-btn', (buttons) => {
					buttons.forEach((button) => {
						if (button.getAttribute('aria-expanded') === 'false') {
							button.click()
						}
					})
				})
				await Promise.timeout(1000)

				const pageData = await page.evaluate(() => {
					const normalize = (text) =>
						String(text || '')
							.replace(/\s+/g, ' ')
							.replace(/\u00a0/g, ' ')
							.trim()

					const getValueAfterColon = (text) => {
						const normalized = normalize(text)
						const idx = normalized.indexOf(':')
						return idx === -1 ? normalized : normalized.slice(idx + 1).trim()
					}

					const general = {
						rawName: null,
						rawRut: null,
						queryDate: null,
						hasStartActivities: null,
						startActivitiesDate: null,
						foreignCurrencyAuthorized: null,
						smeCategory: null,
					}

					const generalLabels = Array.from(
						document.querySelectorAll('.texto.contribuyente-break-line label, .texto label')
					)

					generalLabels.forEach((label) => {
						const text = normalize(label.textContent)
						if (!text) return

						if (text.includes('Nombre o Razón Social')) {
							general.rawName = getValueAfterColon(text)
						} else if (text.includes('RUT Contribuyente')) {
							general.rawRut = getValueAfterColon(text)
						} else if (text.includes('Fecha de realización de la consulta')) {
							general.queryDate = getValueAfterColon(text)
						} else if (text.includes('Contribuyente presenta Inicio de Actividades')) {
							const value = getValueAfterColon(text).toUpperCase()
							general.hasStartActivities = value.includes('SI')
						} else if (text.includes('Fecha de Inicio de Actividades')) {
							general.startActivitiesDate = getValueAfterColon(text)
						} else if (
							text.includes(
								'Contribuyente autorizado para declarar y pagar sus impuestos en moneda extranjera'
							)
						) {
							const value = getValueAfterColon(text).toUpperCase()
							general.foreignCurrencyAuthorized = value.includes('SI')
						} else if (text.includes('Contribuyente es Empresa de Menor Tamaño')) {
							general.smeCategory = getValueAfterColon(text)
						}
					})

					const parseTableRows = (table) => {
						if (!table) return []
						return Array.from(table.querySelectorAll('tbody tr'))
							.map((row) =>
								Array.from(row.querySelectorAll('th, td')).map((cell) => normalize(cell.textContent))
							)
							.filter((cols) => cols.some((col) => col))
					}

					const findSectionTable = (titleText) => {
						const container = Array.from(document.querySelectorAll('.title-container')).find((title) =>
							normalize(title.textContent).toUpperCase().includes(titleText.toUpperCase())
						)
						if (!container) return null
						const bordered = container.parentElement?.parentElement?.querySelector('.bordered-content')
						return bordered ? bordered.querySelector('table') : null
					}

					const activitiesTable = findSectionTable('VER ACTIVIDADES ECONÓMICAS VIGENTES')
					const activities = parseTableRows(activitiesTable).map((cols) => ({
						index: cols[0] || null,
						description: cols[1] || null,
						code: cols[2] || null,
						category: cols[3] || null,
						affectsIva: cols[4] || null,
						since: cols[5] || null,
					}))

					const exclusiveDocsTable = findSectionTable(
						'VER DOCUMENTOS QUE DEBEN SER EMITIDOS EXCLUSIVAMENTE EN FORMATO ELECTRÓNICO'
					)
					const exclusiveDocsRows = parseTableRows(exclusiveDocsTable)
					const exclusiveDocs = exclusiveDocsRows.reduce((acc, row) => {
						row.forEach((value) => {
							if (value) acc.push(value)
						})
						return acc
					}, [])

					const authorizedDocsTable = findSectionTable('VER DOCUMENTOS AUTORIZADOS')
					const authorizedDocuments = parseTableRows(authorizedDocsTable).map((cols) => ({
						index: cols[0] || null,
						document: cols[1] || null,
						lastAuthorizationYear: cols[2] || null,
					}))

					const observationTable = document.querySelector('#tablaObsv')
					const observation = observationTable ? normalize(observationTable.textContent) : null

					return {
						general,
						exclusiveDocs,
						activities,
						authorizedDocuments,
						observation,
					}
				})

				return {
					rut: pageData.general.rawRut || formattedRut,
					name: pageData.general.rawName || null,
					general: {
						queryDate: pageData.general.queryDate || null,
						startActivities: {
							present:
								pageData.general.hasStartActivities === null
									? null
									: Boolean(pageData.general.hasStartActivities),
							startedAt: pageData.general.startActivitiesDate || null,
						},
						foreignCurrencyAuthorized:
							pageData.general.foreignCurrencyAuthorized === null
								? null
								: Boolean(pageData.general.foreignCurrencyAuthorized),
						smeCategory: pageData.general.smeCategory || null,
					},
					activities: pageData.activities,
					exclusiveElectronicDocuments: pageData.exclusiveDocs,
					authorizedDocuments: pageData.authorizedDocuments,
					observation: pageData.observation,
					sourceUrl: page.url(),
				}
			} catch (err) {
				let scrapperErr =
					err instanceof ScrapperError
						? err
						: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })
				throw await scrapperErr.withPageInfo(page, `getThirdPartyTaxSituation_${cleanRutValue}`)
			}
		}
	)
}

SiiService.annulateThirdHonorariumReceipt = async function (rutLogin, passLogin, folio, motivo = 2) {
	return await SiiAuthService.loginWrapper(
		'annulateThirdHonorariumReceipt',
		rutLogin,
		passLogin,
		async (context) => {
			const page = await context.newPage()
			await page.setUserAgent(
				'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
			)
			page.on('dialog', async (dialog) => {
				await dialog.accept()
			})

			// Función interna con lógica de retry
			const _executeAnnulation = async (attempt = 1) => {
				const maxAttempts = 5
				try {
					// Step 1: Navigate to annulation page with retry on SSL errors
					try {
						await page.goto('https://zeus.sii.cl/cvc_cgi/bte/bte_indiv_anula', {
							waitUntil: 'networkidle2',
							timeout: 60000,
						})
					} catch (navError) {
						// Si es error SSL y no hemos alcanzado el máximo de intentos, reintentar
						if (navError.message.includes('ERR_SSL_PROTOCOL_ERROR') && attempt < maxAttempts) {
							await sleep(5000)
							return await _executeAnnulation(attempt + 1)
						} else if (attempt < maxAttempts) {
							await sleep(3000)
							return await _executeAnnulation(attempt + 1)
						} else {
							throw new ScrapperError(ErrorCodes.SYSTEM_UNAVAILABLE, {
								message: `No se pudo acceder a la página de anulación después de ${maxAttempts} intentos.`,
							})
						}
					}

					// Step 2: Fill the form with folio and motivo

					await page.waitForSelector('input[name="NUMBOL"]', { timeout: 10000 })
					await page.type('input[name="NUMBOL"]', String(folio))

					// Select motivo (2 = No se efectuó la prestación de servicios, 3 = Error en la digitación)
					const motivoSelector = `input[name="MOTIVO"][value="${motivo}"]`
					await page.waitForSelector(motivoSelector, { timeout: 5000 })
					await page.click(motivoSelector)

					// Click Continuar button and wait for navigation
					await Promise.all([
						page.click('input[name="consultad"][type="submit"]'),
						page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }),
					])

					// Step 3: Check if we're on the confirmation page (bte_indiv_anula2)
					const currentUrl = page.url()
					if (!currentUrl.includes('bte_indiv_anula2')) {
						// Check for error messages in the page
						const errorMessage = await page.evaluate(() => {
							const bodyText = document.body.textContent || ''
							// Look for common error patterns
							if (bodyText.includes('no es posible') || bodyText.includes('No es posible')) {
								const paragraphs = Array.from(document.querySelectorAll('p, .texto'))
								for (const p of paragraphs) {
									const text = p.textContent.trim()
									if (text.includes('no es posible') || text.includes('No es posible')) {
										return text
									}
								}
							}
							return null
						})

						if (errorMessage) {
							throw new ScrapperError(ErrorCodes.SII_ANNULATION_NOT_ALLOWED, {
								displayError: errorMessage,
							})
						}

						throw new ScrapperError(ErrorCodes.UNKNOWN, {
							displayError: 'No se pudo acceder a la página de confirmación de anulación',
						})
					}

					// Step 4: Extract boleta information for verification
					await page.evaluate(() => {
						const getTextContent = (selector) => {
							const element = document.querySelector(selector)
							return element ? element.textContent.trim() : null
						}

						// Extract barcode from hidden input
						const codbarr = document.querySelector('input[name="CODBARR"]')?.value || null

						// Extract boleta number from the table
						const boletaNumberText = getTextContent('td:has(> table) table tr td')

						return {
							codbarr,
							boletaNumber: boletaNumberText,
						}
					})

					// Step 5: Confirm annulation by clicking "Confirmar Anulación"
					await Promise.all([
						page.click('input[name="Anular"][type="submit"]'),
						page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }),
					])

					// Step 6: Check result page (bte_indiv_anula3)
					const finalUrl = page.url()
					if (!finalUrl.includes('bte_indiv_anula3')) {
						throw new ScrapperError(ErrorCodes.UNKNOWN, {
							displayError: 'No se pudo acceder a la página de resultado de anulación',
						})
					}

					// Check if annulation was successful or if there's an error
					const result = await page.evaluate(() => {
						const bodyText = document.body.textContent || ''

						// Check for error messages
						if (
							bodyText.includes('No es posible recibir la anulación') ||
							bodyText.includes('sobrepasa el plazo')
						) {
							const errorText = document.querySelector('.texto')?.textContent.trim() || ''
							return {
								success: false,
								error: errorText,
							}
						}

						// Check for success message
						if (bodyText.includes('exitosamente') || bodyText.includes('correctamente')) {
							return {
								success: true,
								message: bodyText,
							}
						}

						// If we can't determine, return the full text
						return {
							success: null,
							message: bodyText,
						}
					})

					if (result.success === false) {
						throw new ScrapperError(ErrorCodes.SII_ANNULATION_NOT_ALLOWED, {
							displayError: result.error || 'No se pudo anular la boleta',
						})
					}

					return true
				} catch (err) {
					// Si es un ScrapperError (error de negocio), no reintentar
					if (err instanceof ScrapperError) {
						throw err
					}

					// Para otros errores, reintentar si no hemos alcanzado el máximo
					if (attempt < maxAttempts) {
						await sleep(3000)
						return await _executeAnnulation(attempt + 1)
					} else {
						const scrapperErr = new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })
						await scrapperErr.withPageInfo(page, `annulateThirdHonorariumReceipt_${folio}`)
						throw scrapperErr
					}
				}
			}

			// Ejecutar la función con retry
			try {
				return await _executeAnnulation()
			} catch (err) {
				console.error(`[annulateThirdHonorariumReceipt] Final error for folio ${folio}:`, err)
				throw err
			}
		}
	)
}

module.exports = SiiService


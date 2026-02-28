const objectHash = require('object-hash')
const fs = require('fs')
const axios = require('axios')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')
const PupService = require('./pup-service')
const { decrypt } = require('../utils/crypto')
const SiiAuthService = require('./sii-auth-service')
const { IS_DEV, stop, sleep, textCleanup, matchSimilarValue, devlog } = require('../utils/helpers')
const { formatRut, areEqualRuts, splitRut } = require('../utils/rut-helpers')
const { s3Bucket } = require('../utils/s3-bucket')
const moment = require('moment')

const IssuerService = {}

IssuerService.issueDocument = async function (document) {
	const siiTypeCode = document.sii_document_type_id

	if (![33, 34, 46, 61, 56, 52].includes(parseInt(siiTypeCode))) {
		throw new ScrapperError(ErrorCodes.UNSUPPORTED_DOCUMENT_TYPE)
	}

	const { company } = document
	const { issuer_data } = company
	const rutLogin = decrypt(issuer_data.username)
	const passLogin = decrypt(issuer_data.password)
	const dialogMessages = []
	const resetDialogMessages = () => {
		dialogMessages.splice(0, dialogMessages.length)
	}
	return await SiiAuthService.loginWrapper('issueInvoice', rutLogin, passLogin, async (context) => {
		const page = await context.newPage()
		page.on('dialog', async (dialog) => {
			dialogMessages.push(dialog.message())
			if (!IS_DEV) await dialog.accept()
		})

		let run = async (attempt = 1) => {
			resetDialogMessages()

			const fnParams = { context, page, document, dialogMessages, resetDialogMessages, attempt }
			try {
				if (siiTypeCode == 33 || siiTypeCode == 34 || siiTypeCode == 52) {
					await _goDocumentFormGeneratorPage(fnParams)
					await _fillSaleReceiver(fnParams)
					await _fillSender(fnParams)
					await _fillSaleProducts(fnParams)
					await _fillSaleGeneralData(fnParams)
					await _fillReferencias(fnParams)
					if (siiTypeCode == 52) {
						await _fillDispatchGuideData(fnParams)
					}
					await _submitDocument(fnParams)
				} else if (siiTypeCode == 46) {
					await _goDocumentFormGeneratorPage(fnParams)
					await _fillPurchaseReceiver(fnParams)
					await _fillSender(fnParams)
					await _fillPurchaseProducts(fnParams)
					await _fillPurchaseGeneralData(fnParams)
					await _submitDocument(fnParams)
				} else if (siiTypeCode == 61 || siiTypeCode == 56) {
					const [reference] = document.references
					if (reference.document_type == 39 || reference.document_type == 41) {
						await _goDocumentFormGeneratorPage(fnParams)
						await _fillNoteForSaleReceipt(fnParams)
						await _fillSender(fnParams)
						await _fillSaleProducts(fnParams)
						await _submitDocument(fnParams)
					} else if (reference.code == 1) {
						await _issueFullAnnulmentNote(fnParams)
					} else {
						await _initNote(fnParams)
						await _fillSender(fnParams)
						await _fillNoteProducts(fnParams)
						await _submitDocument(fnParams)
					}
				}

				if (IS_DEV) await stop()

				await _signDocument(fnParams)
				const folio = await _getFolio(fnParams)
				const documentPdf = await _getDocumentPdf(fnParams)
				return { folio, documentPdf }
			} catch (err) {
				let currentUrl = await page.url()
				if (
					(currentUrl.startsWith('https://www1.sii.cl/factura_sii/factura_sii.htm') ||
						err === 'retry') &&
					attempt < 5
				) {
					return await run(attempt + 1)
				}

				let stack = err.stack || null
				let displayError = dialogMessages
					.join(' | ')
					.replace(/\s+/g, ' ')
					.replace(/(\r\n|\n|\r)+/g, '\n')
					.trim()

				if (displayError) {
					displayError = `Mensaje del SII:\n ${displayError}`
					stack = null
				}

				const scrapperError = err.isScrapperError
					? err
					: new ScrapperError(ErrorCodes.UNKNOWN, { displayError, stack })
				throw await scrapperError.withPageInfo(page, document.document)
			}
		}

		return await run()
	})
}

const _goDocumentFormGeneratorPage = async function ({ page, document, attempt }) {
	const { company, sii_document_type_id } = document

	const url = `https://www1.sii.cl/cgi-bin/Portal001/mipeSelEmpresa.cgi?DESDE_DONDE_URL=OPCION%3D${sii_document_type_id}%26TIPO%3D4`
	await page.goto(url)

	const isGenPage = () => {
		return page
			.waitForFunction(
				(code) => {
					return (
						window.location.href.startsWith(`https://www1.sii.cl/cgi-bin/Portal001/mipeGenFacEx.cgi`) &&
						window.location.href.includes(`PTDC_CODIGO=${code}`)
					)
				},
				{ timeout: 15000 },
				sii_document_type_id
			)
			.then(() => 'direct')
			.catch(() => false)
	}
	const isSelectCompanyPage = () => {
		return page
			.waitForSelector('#fPrmEmpPOP select[name="RUT_EMP"]', { timeout: 15000 })
			.then(() => 'select_company')
			.catch(() => false)
	}

	const isCmSujPage = () => {
		return page
			.waitForFunction(
				() => {
					return !!window?.location?.href?.includes(`mipeCambioSujeto.cgi`)
				},
				{ timeout: 15000 }
			)
			.then(() => 'cmsuj')
			.catch(() => false)
	}

	let races = [isGenPage(), isSelectCompanyPage()]
	if (sii_document_type_id == 46) races.push(isCmSujPage())

	let raceResult = await Promise.race(races)
	if (raceResult === false) throw 'retry'

	if (raceResult === 'select_company') {
		await resolveSelectCompanyPage(page, company.rut)
		raceResult = await Promise.race([isGenPage(), isCmSujPage()])
		if (raceResult === false) throw 'retry'
		if (raceResult == 'cmsuj') await resolveCmSujPage(page)
	} else if (raceResult == 'cmsuj') {
		await resolveCmSujPage(page)
	}

	// wait for everything to load
	const formattedRut = formatRut(company.rut)
	await page.waitForSelector('form[name="VIEW_EFXP"]')

	// si el form no tiene id, ponerselo
	await page.evaluate(() => {
		const form = document.querySelector('form[name="VIEW_EFXP"]')
		if (form) form.id = 'VIEW_EFXP'
	})

	await page
		.waitForFunction(
			(formattedRut) => {
				return !!document.body?.innerHTML.includes(formattedRut)
			},
			{ timeout: 10000 },
			formattedRut
		)
		.catch(() => {
			if (attempt >= 3) throw new ScrapperError(ErrorCodes.COMPANY_NOT_FOUND)
			else throw 'retry'
		})
}

const resolveSelectCompanyPage = async (page, companyRut) => {
	companyRut = formatRut(companyRut)

	let availableRuts = await page.evaluate(() => {
		// eslint-disable-next-line no-undef
		return Array.from(document.querySelectorAll('#fPrmEmpPOP select[name="RUT_EMP"] option')).map((x) => {
			return x.value
		})
	})
	let rutOptionExists = availableRuts.some((x) => areEqualRuts(x, companyRut))
	// devlog('select', rutOptionExists)
	if (!rutOptionExists) throw new ScrapperError(ErrorCodes.COMPANY_NOT_FOUND)

	// select rut value
	await page.waitForSelector('#fPrmEmpPOP select[name="RUT_EMP"]')
	await page.select('#fPrmEmpPOP select[name="RUT_EMP"]', companyRut)
	await sleep(500)
	await page.click('#fPrmEmpPOP button[type="submit"]')
}

const resolveCmSujPage = async (page) => {
	await page.waitForSelector('input[name="camsuj"]')
	await page.evaluate(() => {
		// eslint-disable-next-line no-undef
		const form = document.querySelector('form[name="formu"]')
		const rows = Array.from(form.querySelectorAll('tbody tr'))
		for (let row of rows) {
			if (row.textContent.includes('GENÉRICO')) {
				row.querySelector('input[type="radio"]').click()
				return
			}
		}
	})
	await page.click('input[value="Enviar"]')
}

const _fillSender = async function ({ page, document }) {
	const { company_address } = document

	// Asegurar que tenemos una dirección válida
	const defaultAddress = 'APOQUINDO 2930 OF 201 PS 2'
	const addressToUse = company_address?.address || defaultAddress

	//EFXP_DIR_ORIGEN - Llenar dirección del emisor
	const addressIsSelect = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP select[name="EFXP_DIR_ORIGEN"]')
	})

	if (addressIsSelect) {
		// Si es un select, seleccionar la primera opción válida
		let values = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('#VIEW_EFXP select[name="EFXP_DIR_ORIGEN"] option'))
				.map((x) => ({ value: x.value, text: x.textContent }))
				.filter((x) => x.value && x.value.trim() !== '')
		})

		if (values.length > 0) {
			const matchedValue =
				matchSimilarValue(
					values.map((v) => v.value),
					addressToUse
				) || values[0].value
			await page.select('#VIEW_EFXP select[name="EFXP_DIR_ORIGEN"]', matchedValue)
		}
	} else {
		// Es un INPUT - llenarlo directamente con más robustez
		devlog('Llenando dirección del emisor como INPUT:', addressToUse)

		// Esperar a que el input esté disponible
		await page.waitForSelector('#VIEW_EFXP input[name="EFXP_DIR_ORIGEN"]', { timeout: 5000 })

		// Limpiar el campo completamente
		await page.evaluate(() => {
			const input = document.querySelector('#VIEW_EFXP input[name="EFXP_DIR_ORIGEN"]')
			if (input) {
				input.value = ''
				input.focus()
			}
		})

		// Esperar un momento
		await sleep(200)

		// Escribir la dirección
		await page.type('#VIEW_EFXP input[name="EFXP_DIR_ORIGEN"]', textCleanup(addressToUse))

		// Hacer blur para asegurar que se registre el cambio
		await page.evaluate(() => {
			const input = document.querySelector('#VIEW_EFXP input[name="EFXP_DIR_ORIGEN"]')
			if (input) {
				input.blur()
			}
		})

		// Verificar que se llenó correctamente
		await sleep(200)
		const finalValue = await page.evaluate(() => {
			const input = document.querySelector('#VIEW_EFXP input[name="EFXP_DIR_ORIGEN"]')
			return input ? input.value : null
		})

		devlog('Valor final de la dirección del emisor:', finalValue)

		if (!finalValue || finalValue.trim() === '') {
			devlog('Reintentando llenar la dirección del emisor...')
			// Método alternativo si falló
			await page.evaluate((address) => {
				const input = document.querySelector('#VIEW_EFXP input[name="EFXP_DIR_ORIGEN"]')
				if (input) {
					input.value = address
					input.dispatchEvent(new Event('input', { bubbles: true }))
					input.dispatchEvent(new Event('change', { bubbles: true }))
					input.dispatchEvent(new Event('blur', { bubbles: true }))
				}
			}, textCleanup(addressToUse))
		}
	}

	// Llenar ciudad origen con la misma robustez
	const defaultCity = 'Santiago'
	const cityToUse = company_address?.comuna?.city || defaultCity

	devlog('Llenando ciudad del emisor:', cityToUse)

	await page.waitForSelector('#VIEW_EFXP input[name="EFXP_CIUDAD_ORIGEN"]', { timeout: 5000 })

	await page.evaluate(() => {
		const input = document.querySelector('#VIEW_EFXP input[name="EFXP_CIUDAD_ORIGEN"]')
		if (input) {
			input.value = ''
			input.focus()
		}
	})

	await sleep(200)
	await page.type('#VIEW_EFXP input[name="EFXP_CIUDAD_ORIGEN"]', textCleanup(cityToUse))

	await page.evaluate(() => {
		const input = document.querySelector('#VIEW_EFXP input[name="EFXP_CIUDAD_ORIGEN"]')
		if (input) input.blur()
	})
}

const _fillSaleReceiver = async function ({ page, document }) {
	const {
		receiver_rut,
		receiver_name,
		receiver_city,
		receiver_address,
		receiver_comuna,
		receiver_giro,
		receiver_email,
	} = document

	const [rut, dv] = splitRut(receiver_rut)
	await page.type('#VIEW_EFXP input[name="EFXP_RUT_RECEP"]', rut)
	await page.type('#VIEW_EFXP input[name="EFXP_DV_RECEP"]', dv)
	// blur input
	await page.evaluate(() => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_DV_RECEP"]').blur()
	})

	// wait for EFXP_RZN_SOC_RECEP to not be empty
	await page
		.waitForFunction(
			() => {
				const form = document.querySelector('form[name="VIEW_EFXP"]')
				if (form) form.id = 'VIEW_EFXP'
				return !!document.querySelector('#VIEW_EFXP input[name="EFXP_RZN_SOC_RECEP"]')?.value
			},
			{ timeout: 10000 }
		)
		.catch(() => {
			// do nothing
			// throw new ScrapperError(ErrorCodes.RECEIVER_NOT_FOUND)
		})

	// clean value of EFXP_RZN_SOC_RECEP
	const rznSocValue = await page
		.evaluate(() => {
			return document.querySelector('#VIEW_EFXP input[name="EFXP_RZN_SOC_RECEP"]')?.value || ''
		})
		.then((x) => x || receiver_name)

	await page.evaluate(
		(value) => {
			document.querySelector('#VIEW_EFXP input[name="EFXP_RZN_SOC_RECEP"]').value = value
		},
		textCleanup(rznSocValue).slice(0, 100)
	)

	await sleep(1000)
	const dirIsSelect = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP select[name="EFXP_DIR_RECEP"]')
	})

	if (dirIsSelect) {
		// select first option
		let values = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('#VIEW_EFXP select[name="EFXP_DIR_RECEP"] option')).map(
				(x) => x.value
			)
		})
		await page.select(
			'#VIEW_EFXP select[name="EFXP_DIR_RECEP"]',
			matchSimilarValue(values, receiver_address)
		)
	} else {
		await page.evaluate((address) => {
			let elm = document.querySelector('#VIEW_EFXP input[name="EFXP_DIR_RECEP"]')
			if (elm) elm.value = address
		}, textCleanup(receiver_address))
	}

	await sleep(1000)
	await page.evaluate(() => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]').value = ''
	})
	await page.type('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]', textCleanup(receiver_city))

	const comunaIsInput = await page.evaluate(() => {
		return (
			// eslint-disable-next-line no-undef
			!!document.querySelector('#VIEW_EFXP input[name="EFXP_CMNA_RECEP"]') && recptorDir?.[0]?.[0] == '0'
		)
	})
	if (comunaIsInput) {
		await page.evaluate(() => {
			document.querySelector('#VIEW_EFXP input[name="EFXP_CMNA_RECEP"]').value = ''
		})
		await page.type(
			'#VIEW_EFXP input[name="EFXP_CMNA_RECEP"]',
			textCleanup(receiver_comuna || 'Santiago').slice(0, 20)
		)
	}

	const giroIsSelect = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"]')
	})
	if (giroIsSelect) {
		// select first option
		let values = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"] option')).map(
				(x) => x.value
			)
		})
		await page.select('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"]', matchSimilarValue(values, receiver_giro))
	} else {
		await page.type('#VIEW_EFXP input[name="EFXP_GIRO_RECEP"]', textCleanup(receiver_giro || 'N/D'))
	}

	if (receiver_email) {
		await page.type('#VIEW_EFXP input[name="EFXP_CONTACTO"]', String(receiver_email).split(';').shift())
	}
}

const _fillPurchaseReceiver = async function ({ page, document }) {
	const { receiver_rut, receiver_name, receiver_address, receiver_comuna, receiver_city, receiver_giro } =
		document

	const [rut, dv] = splitRut(receiver_rut)
	await page.type('#VIEW_EFXP input[name="EFXP_RUT_RECEP"]', rut)
	await page.type('#VIEW_EFXP input[name="EFXP_DV_RECEP"]', dv)
	// blur input
	await page.evaluate(() => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_DV_RECEP"]').blur()
	})

	await sleep(3000)

	// clean value of EFXP_RZN_SOC_RECEP
	await page.evaluate(() => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_RZN_SOC_RECEP"]').value = ''
	})
	await page.type('#VIEW_EFXP input[name="EFXP_RZN_SOC_RECEP"]', textCleanup(receiver_name).slice(0, 100))

	const dirIsSelect = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP select[name="EFXP_DIR_RECEP"]')
	})

	if (dirIsSelect) {
		// select first option
		let values = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('#VIEW_EFXP select[name="EFXP_DIR_RECEP"] option')).map(
				(x) => x.value
			)
		})
		await page.select(
			'#VIEW_EFXP select[name="EFXP_DIR_RECEP"]',
			matchSimilarValue(values, receiver_address)
		)
	} else {
		await page.evaluate((address) => {
			let elm = document.querySelector('#VIEW_EFXP input[name="EFXP_DIR_RECEP"]')
			if (elm) elm.value = address
		}, textCleanup(receiver_address))
	}

	const comunaIsInput = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP input[name="EFXP_CMNA_RECEP"]')
	})
	if (comunaIsInput) {
		await page.evaluate(
			(value) => {
				document.querySelector('#VIEW_EFXP input[name="EFXP_CMNA_RECEP"]').value = value
			},
			textCleanup(receiver_comuna).slice(0, 20)
		)
	}

	await sleep(1000)

	// max 20 chars
	await page.evaluate(
		(value) => {
			document.querySelector('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]').value = value
		},
		textCleanup(receiver_city).slice(0, 20)
	)

	const giroIsSelect = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"]')
	})

	if (giroIsSelect) {
		// select first option
		let values = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"] option')).map(
				(x) => x.value
			)
		})
		await page.select('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"]', matchSimilarValue(values, receiver_giro))
	} else {
		await page.type('#VIEW_EFXP input[name="EFXP_GIRO_RECEP"]', textCleanup(receiver_giro || 'N/D'))
	}

	if (formatRut(receiver_rut) === '55555555-5') {
		// check if #VIEW_EFXP input#checkExtranjero exists
		let checkExtranjeroExists = await page.evaluate(() => {
			return !!document.querySelector('#VIEW_EFXP input#checkExtranjero')
		})

		if (checkExtranjeroExists) {
			// check checkbox with id checkExtranjero
			await page.click('#VIEW_EFXP input#checkExtranjero')
			// wait for select with name EFXP_NACIONALIDAD
			await page.waitForSelector('#VIEW_EFXP select[name="EFXP_NACIONALIDAD"]')
			// select option with value 225 (USA)
			await page.select('#VIEW_EFXP select[name="EFXP_NACIONALIDAD"]', '225')
			// select option with value 2 (DNI) in EFXP_TPO_DOC_TURISTA
			await page.select('#VIEW_EFXP select[name="EFXP_TPO_DOC_TURISTA"]', '2')
			// write 55555555 on input with name EFXP_NUM_ID
			await page.type('#VIEW_EFXP input[name="EFXP_NUM_ID"]', '55555555')
		}
	}
}

const _fillNoteForSaleReceipt = async function ({ page, document }) {
	let {
		receiver_rut,
		receiver_city,
		receiver_giro,
		receiver_name,
		receiver_email,
		receiver_address,
		receiver_comuna,
	} = document

	// reload actions
	// folio
	await page.waitForSelector('select[name="EFXP_TPO_DOC_REF_001"]')
	await page.select('select[name="EFXP_TPO_DOC_REF_001"]', '39')
	await page.type(`#VIEW_EFXP input[name="EFXP_FOLIO_REF_001"]`, String(document.references[0].folio))
	await page.evaluate(() => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_FOLIO_REF_001"]').blur()
	})
	await page.waitForNavigation({ waitUntil: 'networkidle2' })

	// rut receptor
	const [rut, dv] = splitRut(receiver_rut || '66666666-6')
	await page.type('#VIEW_EFXP input[name="EFXP_RUT_RECEP"]', rut)
	await page.type('#VIEW_EFXP input[name="EFXP_DV_RECEP"]', dv)
	await page.evaluate(() => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_DV_RECEP"]').blur()
	})
	await page.waitForNavigation({ waitUntil: 'networkidle2' })

	// clean value of EFXP_RZN_SOC_RECEP
	let hasReceiverName = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP input[name="EFXP_RZN_SOC_RECEP"]')?.value
	})
	if (!hasReceiverName) {
		await page.type(
			'#VIEW_EFXP input[name="EFXP_RZN_SOC_RECEP"]',
			textCleanup(receiver_name || 'Cliente Genérico').slice(0, 100)
		)
	}

	// fill referencias
	// cbo_dia_boleta_ref_01
	let [reference] = document.references
	let [year, month, day] = reference.date.split('-')
	await page.select(`#VIEW_EFXP select[name="cbo_dia_boleta_ref_01"]`, day)
	await page.select(`#VIEW_EFXP select[name="cbo_mes_boleta_ref_01"]`, month)
	await page.select(`#VIEW_EFXP select[name="cbo_anio_boleta_ref_01"]`, year)

	await page.select(`#VIEW_EFXP select[name="EFXP_CODIGO_REF_001"]`, String(reference.code))
	await page.type(`#VIEW_EFXP textarea[name="EFXP_RAZON_REF_001"]`, textCleanup(reference.reason))

	const dirIsSelect = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP select[name="EFXP_DIR_RECEP"]')
	})

	if (dirIsSelect) {
		// select first option
		let values = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('#VIEW_EFXP select[name="EFXP_DIR_RECEP"] option')).map(
				(x) => x.value
			)
		})
		await page.select(
			'#VIEW_EFXP select[name="EFXP_DIR_RECEP"]',
			matchSimilarValue(values, receiver_address)
		)
	} else {
		await page.evaluate(
			(address) => {
				let elm = document.querySelector('#VIEW_EFXP input[name="EFXP_DIR_RECEP"]')
				if (elm) elm.value = address
			},
			textCleanup(receiver_address || 'Dirección genérica')
		)
	}

	const comunaIsInput = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP input[name="EFXP_CMNA_RECEP"]')
	})
	if (comunaIsInput) {
		await page.type(
			'#VIEW_EFXP input[name="EFXP_CMNA_RECEP"]',
			textCleanup(receiver_comuna || 'Santiago').slice(0, 20)
		)
	}

	if (receiver_city) {
		await page.evaluate(() => {
			document.querySelector('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]').value = ''
		})
		await page.type('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]', textCleanup(receiver_city))
	} else {
		let hasCityValue = await page.evaluate(() => {
			return !!document.querySelector('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]').value
		})
		if (!hasCityValue) {
			let city = receiver_rut ? 'Santiago' : 'Peñaflor'
			await page.type('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]', textCleanup(city))
		}
	}

	const giroIsSelect = await page.evaluate(() => {
		return !!document.querySelector('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"]')
	})

	if (giroIsSelect) {
		// select first option
		let values = await page.evaluate(() => {
			return Array.from(document.querySelectorAll('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"] option')).map(
				(x) => x.value
			)
		})
		await page.select('#VIEW_EFXP select[name="EFXP_GIRO_RECEP"]', matchSimilarValue(values, receiver_giro))
	} else if (!receiver_giro) {
		let senderGiro = await page.evaluate(() => {
			return document.querySelector('#VIEW_EFXP input[name="EFXP_GIRO_EMIS"]').value
		})
		await page.type('#VIEW_EFXP input[name="EFXP_GIRO_RECEP"]', textCleanup(senderGiro))
	} else {
		await page.type('#VIEW_EFXP input[name="EFXP_GIRO_RECEP"]', textCleanup(receiver_giro))
	}

	if (receiver_email) {
		await page.type('#VIEW_EFXP input[name="EFXP_CONTACTO"]', String(receiver_email).split(';').shift())
	}
}

const _fillSaleProducts = async function ({ page, document }) {
	const { details } = document
	const canIncludeDescriptions = details.length <= 5

	for (let [i, detail] of details.entries()) {
		const rowNum = String(i + 1).padStart(2, '0')
		let name = textCleanup(detail.name).slice(0, 25)
		let description = textCleanup(detail.description)
		let quantity = Number(detail.quantity)
		let price = Number(detail.sent_price)
		let discount = Number(detail.discount || 0)

		if (quantity < 1) {
			price = Number((price * quantity).toFixed(2))
			quantity = 1
		}
		// const rowId = `rowDet_${rowNum}`
		if (i > 0) {
			await page.click(`#VIEW_EFXP input[name="AGREGA_DETALLE"]`)
			await sleep(300)
		}
		// EFXP_NMB_01
		await page.type(`#VIEW_EFXP input[name="EFXP_NMB_${rowNum}"]`, textCleanup(name))
		if (description && canIncludeDescriptions) {
			await page.click(`#VIEW_EFXP input[name="DESCRIP_${rowNum}"]`)
			// EFXP_DSC_ITEM_01
			await page.waitForSelector(`#VIEW_EFXP textarea[name="EFXP_DSC_ITEM_${rowNum}"]`)
			await page.type(
				`#VIEW_EFXP textarea[name="EFXP_DSC_ITEM_${rowNum}"]`,
				_splitLongWords(textCleanup(description))
			)
		}
		// EFXP_QTY_01
		await page.type(`#VIEW_EFXP input[name="EFXP_QTY_${rowNum}"]`, String(quantity))
		// EFXP_UNMD_01
		await page.type(`#VIEW_EFXP input[name="EFXP_UNMD_${rowNum}"]`, 'unid')
		// EFXP_PRC_01
		await page.type(`#VIEW_EFXP input[name="EFXP_PRC_${rowNum}"]`, String(Math.max(price, 0.01)))
		// EFXP_PCTD_01
		if (discount > 0) {
			await page.type(`#VIEW_EFXP input[name="EFXP_PCTD_${rowNum}"]`, String(discount))
			// blur discount
			await page.evaluate((rowNum) => {
				document.querySelector(`#VIEW_EFXP input[name="EFXP_PCTD_${rowNum}"]`).blur()
			}, rowNum)
		} else {
			// blur price
			await page.evaluate((rowNum) => {
				document.querySelector(`#VIEW_EFXP input[name="EFXP_PRC_${rowNum}"]`).blur()
			}, rowNum)
		}
	}
}

const _fillPurchaseProducts = async function ({ page, document }) {
	const { details } = document
	await page.click(`#VIEW_EFXP input[name="QUITA_DETALLE"]`).catch(() => {})
	await page.click(`#VIEW_EFXP input[name="QUITA_DETALLE"]`).catch(() => {})

	const [detail] = details
	const rowNum = '01'

	// select first option EFXP_NMB_01
	await page.select(`#VIEW_EFXP select[name="EFXP_NMB_${rowNum}"]`, 'Retención total genérica')
	// set checkbox true DESCRIP_01
	await page.click(`#VIEW_EFXP input[name="DESCRIP_${rowNum}"]`)
	// write on textarea EFXP_DSC_ITEM_01
	await page.waitForSelector(`#VIEW_EFXP textarea[name="EFXP_DSC_ITEM_${rowNum}"]`)

	await page.type(
		`#VIEW_EFXP textarea[name="EFXP_DSC_ITEM_${rowNum}"]`,
		_splitLongWords(textCleanup(detail.description || detail.name))
	)

	// EFXP_QTY_01
	await page.type(`#VIEW_EFXP input[name="EFXP_QTY_${rowNum}"]`, '1')
	// EFXP_PRC_01
	await page.type(`#VIEW_EFXP input[name="EFXP_PRC_${rowNum}"]`, String(Number(document.sent_nsubtotal)))
}

const _fillSaleGeneralData = async function ({ page, document }) {
	if (document.sii_document_type_id == 33 || document.sii_document_type_id == 34) {
		// EFXP_FMA_PAGO
		const pmOptions = {
			contado: '1',
			credito: '2',
		}
		const pmValue = pmOptions[document.payment_method]
		if (!pmValue) {
			throw new ScrapperError(ErrorCodes.UNSUPPORTED_PAYMENT_METHOD)
		}
		await page.select('#VIEW_EFXP select[name="EFXP_FMA_PAGO"]', pmValue)
	}

	//EFXP_FCH_EMIS
	// just set input value
	await page.evaluate((value) => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_FCH_EMIS"]').value = value
	}, document.document_date)
}

const _fillPurchaseGeneralData = async function ({ page, document }) {
	const [year, month, day] = document.document_date.split('-')
	// cbo_dia_boleta
	await page.select('#VIEW_EFXP select[name="cbo_dia_boleta"]', day)
	// cbo_mes_boleta
	await page.select('#VIEW_EFXP select[name="cbo_mes_boleta"]', month)
	// cbo_anio_boleta
	await page.select('#VIEW_EFXP select[name="cbo_anio_boleta"]', year)
}

const _fillReferencias = async function ({ page, document }) {
	if (!document.references.length) return

	await page.click('#VIEW_EFXP input[name="REF_SI_NO"]')
	await page.waitForSelector('#rowRef_1')

	for (let reference of document.references) {
		await page.select(
			`#VIEW_EFXP select[name="EFXP_TPO_DOC_REF_${String(reference.line_number).padStart(3, '0')}"]`,
			String(reference.document_type)
		)
		await page.type(
			`#VIEW_EFXP input[name="EFXP_FOLIO_REF_${String(reference.line_number).padStart(3, '0')}"]`,
			String(reference.folio)
		)
		if (reference.date) {
			// cbo_dia_boleta_ref_01
			let [year, month, day] = reference.date.split('-')
			await page.select(
				`#VIEW_EFXP select[name="cbo_dia_boleta_ref_${String(reference.line_number).padStart(2, '0')}"]`,
				day
			)
			await page.select(
				`#VIEW_EFXP select[name="cbo_mes_boleta_ref_${String(reference.line_number).padStart(2, '0')}"]`,
				month
			)
			await page.select(
				`#VIEW_EFXP select[name="cbo_anio_boleta_ref_${String(reference.line_number).padStart(2, '0')}"]`,
				year
			)
		}

		if (reference.reason) {
			await page.type(
				`#VIEW_EFXP input[name="EFXP_RAZON_REF_${String(reference.line_number).padStart(3, '0')}"]`,
				reference.reason
			)
		}
	}
}

const _fillDispatchGuideData = async function ({ page, document }) {
	const {
		dispatch_type_code,
		transport_rut,
		transport_driver_rut,
		transport_driver_name,
		transport_car_plate,
	} = document.dispatch_guide

	// select EFXP_IND_VENTA > dispatch_type_code
	await page.select('#VIEW_EFXP select[name="EFXP_IND_VENTA"]', String(dispatch_type_code))

	if (transport_rut) {
		// transport_rut > EFXP_RUT_TRANSPORTE and EFXP_DV_TRANSPORTE
		const [transportRut, transportDv] = splitRut(transport_rut)
		await page.type('#VIEW_EFXP input[name="EFXP_RUT_TRANSPORTE"]', transportRut)
		await page.type('#VIEW_EFXP input[name="EFXP_DV_TRANSPORTE"]', transportDv)
		// transport_car_plate > EFXP_PATENTE
		await page.type('#VIEW_EFXP input[name="EFXP_PATENTE"]', transport_car_plate)
		// EFXP_RUT_CHOFER and EFXP_DV_CHOFER
		const [driverRut, driverDv] = splitRut(transport_driver_rut)
		await page.type('#VIEW_EFXP input[name="EFXP_RUT_CHOFER"]', driverRut)
		await page.type('#VIEW_EFXP input[name="EFXP_DV_CHOFER"]', driverDv)
		// EFXP_NOMBRE_CHOFER
		await page.type('#VIEW_EFXP input[name="EFXP_NOMBRE_CHOFER"]', textCleanup(transport_driver_name))
	}
}
const _submitDocument = async function ({ page, dialogMessages, resetDialogMessages, isRetry = false }) {
	resetDialogMessages()

	// Button_Update
	await page.waitForSelector('[name="Button_Update"]')
	await page.click('[name="Button_Update"]')

	if (!isRetry && dialogMessages.length) {
		await _submitDocument({ page, dialogMessages, resetDialogMessages, isRetry: true })
	}
}

const _signDocument = async function ({ page, document, dialogMessages, attempt = 1 }) {
	// input name btnSign
	try {
		await page.waitForSelector('input[name="btnSign"]')
		await page.click('input[name="btnSign"]')
		// eslint-disable-next-line no-unused-vars
	} catch (err) {
		// do nothing
	}

	// input#myPass
	try {
		await page.waitForSelector('#btnFirma')
	} catch (err) {
		if (dialogMessages.length) {
			throw new ScrapperError(ErrorCodes.UNKNOWN, {
				displayError: dialogMessages.join(' | '),
				stack: err.stack,
			})
		} else {
			throw err
		}
	}

	await page.waitForSelector('#myPass')
	const ping = decrypt(document.company.issuer_data.ping)
	await page.type('#myPass', ping)
	await sleep(1000)

	// button#btnFirma
	// await page.waitForSelector('#btnFirma')
	await page.click('#btnFirma')

	let checkErr = (opts = {}) => {
		return page.waitForFunction(() => {
			// Ha cancelado la firma del documento
			return !!document.body?.innerHTML.includes('Ha cancelado la firma del documento')
		}, opts)
	}

	let checkSuccess = (opts = {}) => {
		return page.waitForFunction(() => {
			// El documento ha sido firmado correctamente
			return !!document.body?.innerHTML.includes('DOCUMENTO TRIBUTARIO ELECTRÓNICO ENVIADO EXITOSAMENTE')
		}, opts)
	}

	let p1 = checkErr({ timeout: 30000 }).then(() => 'cancel')

	let p2 = checkSuccess({ timeout: 30000 }).then(() => 'success')

	let raceResult = await Promise.race([p1, p2])
	if (raceResult === 'cancel') {
		if (attempt < 3) {
			await sleep(1000)
			await page.reload()

			let success = await checkSuccess({ timeout: 10000 })
				.then(() => true)
				.catch(() => false)

			if (!success) {
				await _signDocument({ page, document, attempt: attempt + 1 })
			}
		} else {
			throw new ScrapperError(ErrorCodes.INVALID_SIGN_PASSWORD)
		}
	}
}

async function _getFolio({ page, document }) {
	let attempts = 0
	let folio = null
	do {
		folio = await page.evaluate(() => {
			return document.body?.textContent?.match(/N°\s([0-9]+)/)?.[1]
		})
		await sleep(2000)
	} while (!folio && attempts++ < 5)

	if (!folio || isNaN(folio)) {
		attempts = 0
		folio = null
		do {
			folio = await page.evaluate(() => {
				try {
					return document
						.querySelectorAll('table tr')[1]
						.textContent.trim()
						.match(/([0-9]+)$/)[0]
					// eslint-disable-next-line no-unused-vars
				} catch (err) {
					return null
				}
			})
			await sleep(2000)
		} while (!folio && attempts++ < 5)
	}

	if (!folio || isNaN(folio)) return null
	return folio
}

async function _getDocumentPdf({ page, document }) {
	const [downloadedFile, deleteFile] = await PupService.downloadFileWrapper(page, 'pdf', async () => {
		await page.evaluate(() => {
			let anchors = document.querySelectorAll('a')
			let anchor = Array.from(anchors).find((x) => x.textContent.includes('Ver Documento'))
			anchor.removeAttribute?.('target')
			anchor.setAttribute('download', 'download')
			anchor.click()
		})
	})

	const pdfBuffer = fs.readFileSync(downloadedFile)
	const filehash = objectHash({ a: document.document, b: Date.now(), c: Math.random() })
	const pdfPath = `/sii-documents-pdfs/${document.document}_${filehash}.pdf`
	await s3Bucket.upload(pdfBuffer, pdfPath, 'application/pdf')

	deleteFile()
	return pdfPath
}

function _splitLongWords(input, maxLength = 20) {
	return input
		.split(' ')
		.map((word) => {
			if (word.length > maxLength) {
				let parts = []
				for (let i = 0; i < word.length; i += maxLength) {
					parts.push(word.slice(i, i + maxLength))
				}
				return parts.join(' ')
			}
			return word
		})
		.join(' ')
}

async function _searchDocumentCodeForNote({ page, document }) {
	await page.goto('https://www1.sii.cl/cgi-bin/Portal001/mipeLaunchPage.cgi?OPCION=2')

	const waitSelectCompanyPage = () => page.waitForSelector('#fPrmEmpPOP select[name="RUT_EMP"]')

	await sleep(1500)
	// wait for h5.title that contains "ADMINISTRACIÓN DE DOCUMENTOS EMITIDOS"
	const waitForSelectDocumentsPage = () =>
		page.waitForFunction(() => {
			return !!document.body?.textContent?.toLowerCase().includes('administración de documentos emitidos')
		})

	let raceResult = await Promise.race([
		waitSelectCompanyPage()
			.then(() => 'select_company')
			.catch(() => false),
		waitForSelectDocumentsPage()
			.then(() => 'select_documents')
			.catch(() => false),
	])

	if (raceResult === false) throw new ScrapperError(ErrorCodes.UNKNOWN)

	if (raceResult === 'select_company') {
		await resolveSelectCompanyPage(page, document.company.rut)
		await waitForSelectDocumentsPage()
	}

	await sleep(2000)

	const [reference] = document.references
	const url = `https://www1.sii.cl/cgi-bin/Portal001/mipeAdminDocsEmi.cgi?ORDEN=&NUM_PAG=1&recaptcha-response=&RUT_RECP=&FOLIO=${reference.folio}&RZN_SOC=&FEC_DESDE=&FEC_HASTA=&TPO_DOC=${reference.document_type}&ESTADO=`

	await page.goto(url)

	// wait for #tablaDatos
	await page.waitForSelector('#tablaDatos')
	// get href from first td in #tablaDatos
	const href = await page.evaluate(() => {
		return document.querySelector('#tablaDatos td:first-child a')?.href
	})

	if (!href) {
		throw new ScrapperError(ErrorCodes.CREDIT_NOTE_RELATED_DOCUMENT_NOT_FOUND)
	}

	const code = new URL(href).searchParams.get('CODIGO')
	return code
}

async function _initNote({ page, document }) {
	const code = await _searchDocumentCodeForNote({ page, document })
	//https://www1.sii.cl/cgi-bin/Portal001/mipeGenFacEx.cgi?IGUAL=CORR_MNT&VALOR=2362229636&PTDC_CODIGO=56
	await page.goto(
		`https://www1.sii.cl/cgi-bin/Portal001/mipeGenFacEx.cgi?IGUAL=CORR_MNT&VALOR=${code}&PTDC_CODIGO=${document.sii_document_type_id}`
	)
}

async function _issueFullAnnulmentNote({ page, document }) {
	const code = await _searchDocumentCodeForNote({ page, document })
	await page.goto(
		`https://www1.sii.cl/cgi-bin/Portal001/mipeDisplayPreView.cgi?EHDR_CODIGO=${code}&TIPO_NOTA=${document.sii_document_type_id}`
	)
}

const _fillNoteProducts = async function ({ page, document }) {
	const { details } = document

	// Primero limpiar todos los campos existentes (sin eliminar filas)
	await page.evaluate(() => {
		for (let i = 1; i <= 20; i++) {
			let rowNum = String(i).padStart(2, '0')
			if (!document.querySelector(`input[name="EFXP_NMB_${rowNum}"]`)) break
			let elms = [
				document.querySelector(`input[name="EFXP_NMB_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_QTY_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_UNMD_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_PRC_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_PCTD_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_RAZON_REF_0${rowNum}"]`),
			]
			for (let elm of elms.filter(Boolean)) elm.value = ''
		}
	})

	// Validación de valores en los detalles
	// for (let i = 0; i < document.details.length; i++) {
	// 	const detail = document.details[i]

	// 	if (!detail.name || typeof detail.name !== 'string') {
	// 		throw new ScrapperError(ErrorCodes.INVALID_DOCUMENT_DATA, {
	// 			message: `El nombre de la prestación en el detalle ${i + 1} es inválido o está indefinido.`,
	// 		})
	// 	}

	// 	if (detail.value === undefined || isNaN(Number(detail.value))) {
	// 		throw new ScrapperError(ErrorCodes.INVALID_DOCUMENT_DATA, {
	// 			message: `El valor de la prestación en el detalle ${i + 1} es inválido o está indefinido.`,
	// 		})
	// 	}

	// 	await page.type(`input[name="PRESTA${i + 1}"]`, detail.name)
	// 	await page.type(`input[name="VALOR${i + 1}"]`, String(detail.value))
	// }

	// Procesar cada producto y crear filas si es necesario
	for (let [i, detail] of details.entries()) {
		const rowNum = String(i + 1).padStart(2, '0')
		let name = textCleanup(detail.name).slice(0, 25)
		let description = textCleanup(detail.description)
		let quantity = Number(detail.quantity)
		let price = Number(detail.sent_price)
		let discount = Number(detail.discount || 0)

		if (quantity < 1) {
			price = Number((price * quantity).toFixed(2))
			quantity = 1
		}

		// Solo agregar fila si es necesario (para productos adicionales)
		if (i > 0) {
			const needsNewRow = await page.evaluate((rowNum) => {
				return !document.querySelector(`input[name="EFXP_NMB_${rowNum}"]`)
			}, rowNum)

			if (needsNewRow) {
				await page.click(`#VIEW_EFXP input[name="AGREGA_DETALLE"]`)
				await sleep(500)
			}
		}

		// Limpiar los campos de la fila actual
		await page.evaluate((rowNum) => {
			let elms = [
				document.querySelector(`input[name="EFXP_NMB_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_QTY_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_UNMD_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_PRC_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_PCTD_${rowNum}"]`),
				document.querySelector(`input[name="EFXP_RAZON_REF_0${rowNum}"]`),
			]
			for (let elm of elms.filter(Boolean)) elm.value = ''
		}, rowNum)

		await sleep(200)

		// Llenar los datos del producto
		await page.type(`#VIEW_EFXP input[name="EFXP_NMB_${rowNum}"]`, textCleanup(name))

		if (description && i <= 4) {
			// Verificar si el checkbox ya está marcado
			const isChecked = await page.evaluate((rowNum) => {
				const checkbox = document.querySelector(`#VIEW_EFXP input[name="DESCRIP_${rowNum}"]`)
				return checkbox ? checkbox.checked : false
			}, rowNum)

			if (!isChecked) {
				await page.click(`#VIEW_EFXP input[name="DESCRIP_${rowNum}"]`)
				await sleep(1000)
			}

			// Buscar el textarea específico
			await page.waitForSelector(`#VIEW_EFXP textarea[name="EFXP_DSC_ITEM_${rowNum}"]`, { timeout: 10000 })

			// Limpiar el textarea antes de escribir
			await page.evaluate((rowNum) => {
				const textarea = document.querySelector(`#VIEW_EFXP textarea[name="EFXP_DSC_ITEM_${rowNum}"]`)
				if (textarea) textarea.value = ''
			}, rowNum)

			await page.type(
				`#VIEW_EFXP textarea[name="EFXP_DSC_ITEM_${rowNum}"]`,
				_splitLongWords(textCleanup(description))
			)
		}

		// Llenar cantidad, unidad, precio
		await page.type(`#VIEW_EFXP input[name="EFXP_QTY_${rowNum}"]`, String(quantity))
		await page.type(`#VIEW_EFXP input[name="EFXP_UNMD_${rowNum}"]`, 'unid')
		await page.type(`#VIEW_EFXP input[name="EFXP_PRC_${rowNum}"]`, String(Math.max(price, 0.01)))

		// Descuento si aplica
		if (discount > 0) {
			await page.type(`#VIEW_EFXP input[name="EFXP_PCTD_${rowNum}"]`, String(discount))
			await page.evaluate((rowNum) => {
				document.querySelector(`#VIEW_EFXP input[name="EFXP_PCTD_${rowNum}"]`).blur()
			}, rowNum)
		} else {
			await page.evaluate((rowNum) => {
				document.querySelector(`#VIEW_EFXP input[name="EFXP_PRC_${rowNum}"]`).blur()
			}, rowNum)
		}
	}

	// AHORA eliminar las filas vacías que sobren
	const totalProductsUsed = details.length
	let maxClicks = 10
	let clickCount = 0

	devlog(`Productos llenados: ${totalProductsUsed}, eliminando filas extras...`)

	while (clickCount < maxClicks) {
		// Verificar si hay filas vacías que se pueden eliminar
		const canRemove = await page.evaluate((productsUsed) => {
			// Contar filas existentes
			let existingRows = 0
			for (let i = 1; i <= 20; i++) {
				let rowNum = String(i).padStart(2, '0')
				if (document.querySelector(`input[name="EFXP_NMB_${rowNum}"]`)) {
					existingRows++
				} else {
					break
				}
			}

			// Solo eliminar si tenemos más filas de las necesarias
			const hasRemoveButton = !!document.querySelector('input[name="QUITA_DETALLE"]')
			const shouldRemove = hasRemoveButton && existingRows > productsUsed
			return shouldRemove
		}, totalProductsUsed)

		if (canRemove) {
			devlog('Eliminando fila extra...')
			await page.click('input[name="QUITA_DETALLE"]')
			await sleep(300)
			clickCount++
		} else {
			devlog('No hay más filas para eliminar')
			break
		}
	}

	// Llenar datos adicionales
	await page.type(`#VIEW_EFXP input[name="EFXP_RAZON_REF_001"]`, textCleanup(document.references[0].reason))

	await page.evaluate(() => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]').value = ''
	})
	await page.type('#VIEW_EFXP input[name="EFXP_CIUDAD_RECEP"]', textCleanup(document.receiver_city))

	await page.evaluate((value) => {
		document.querySelector('#VIEW_EFXP input[name="EFXP_FCH_EMIS"]').value = value
	}, document.document_date)
}

// sale receipt ---------------------------------------------------------------
IssuerService.issueSaleReceipt = async function (document, _attemps = 1) {
	try {
		return await PupService.contextWrapper('issueReceipt', async (context) => {
			const isExempt = document.sii_document_type_id == 41
			const { company } = document
			const { issuer_data } = company
			const rutLogin = decrypt(issuer_data.username)
			const passLogin = decrypt(issuer_data.password)
			const page = await context.newPage()
			await page.setUserAgent(
				'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
			)
			page.on('dialog', async (dialog) => {
				await dialog.accept()
			})

			try {
				// goto https://eboleta.sii.cl/emitir/ allowing several redirects
				await page.goto('https://eboleta.sii.cl/emitir/')

				// wait until #autenticacion_contribuyentes appears
				await page.waitForSelector('#autenticacion_contribuyentes')

				// write on input[name="rut"] and #inputPass
				await page.type('input[name="rut"]', rutLogin)
				await page.type('#inputPass', passLogin)

				// wait for .overlay to disappear
				await page.waitForFunction(() => {
					return !document.querySelector('.overlay')
				})
				await sleep(300)

				await page.click('#bt_ingresar')
				let loginResult = await page
					.waitForFunction(
						() => {
							// search for any .alert_dni that does not have display: none
							return Array.from(document.querySelectorAll('.alert_dni')).some(
								(x) => x.style.display !== 'none'
							)
						},
						{ timeout: 2000 }
					)
					.then(() => 'fail')
					.catch(() => 'success')

				if (loginResult === 'success') {
					await page.waitForFunction(
						() => {
							return !!document.body?.textContent?.toLowerCase().includes('cargando emisores')
						},
						{ timeout: 60000 }
					)
					await page.waitForFunction(
						() => {
							return !document.body?.textContent?.toLowerCase().includes('cargando emisores')
						},
						{ timeout: 60000 }
					)
				} else {
					let message = await page.evaluate(() => {
						return Array.from(document.querySelectorAll('.alert_dni')).find(
							(x) => x.style.display !== 'none'
						).textContent
					})

					throw new ScrapperError(ErrorCodes.EBOLETA_LOGIN_FAILED, { displayError: message })
				}

				let companySelect =
					'header > div.v-toolbar__extension > div.container > div.v-input > div.v-input__control > div[role="button"]'
				await page.waitForSelector(companySelect)

				await sleep(300)
				await page.click(companySelect)

				// search div.v-list-item that contains company rut text and click it
				await page.waitForSelector('div.v-list-item')
				let result = await page.evaluate((companyRut) => {
					let items = Array.from(document.querySelectorAll('div.v-list-item'))
					let item = items.find((x) => x.textContent.includes(companyRut))
					if (!item) return false
					item.click()
					return true
				}, company.rut)

				if (!result) {
					throw new ScrapperError(ErrorCodes.EBOLETA_COMPANY_NOT_FOUND)
				}

				// wait until .v-btn.success stop loading and includes text "Emitir"
				await page.waitForFunction(() => {
					return Array.from(document.querySelectorAll('.v-btn.success')).some((x) => {
						// que no contenga la clase v-btn--loading
						return (
							!x.classList.contains('v-btn--loading') && x.textContent.toLowerCase().includes('emitir')
						)
					})
				})

				let total = Number(document.sent_ntotal).toFixed(0)
				await page.evaluate(async (total) => {
					let buttons = Array.from(
						document.querySelectorAll(
							'#app div.layout > div > div > div:nth-child(2) > div > div > div:nth-child(2) button'
						)
					)
					let btnsOrder = [7, 8, 9, 4, 5, 6, 1, 2, 3, 0]
					for (let digit of total) {
						let btn = buttons[btnsOrder.indexOf(Number(digit))]
						btn.click()
						await new Promise((resolve) => setTimeout(resolve, 300))
					}
					await new Promise((resolve) => setTimeout(resolve, 1500))
					// click button "Emitir"
					buttons[10].click()
				}, total)

				// wait until .v-dialog__content--active
				await page.waitForSelector('.v-dialog__content--active')

				let isAlert = await page.evaluate(() => {
					// check if .v-dialog__content--active textContent includes "Está a punto de emitir una boleta por"
					return !!document
						.querySelector('.v-dialog__content--active')
						.textContent.toLowerCase()
						.includes('punto de emitir una boleta por')
				})

				if (isAlert) {
					await page.evaluate(() => {
						document.querySelector('.v-dialog__content--active .v-btn.success').click()
					})
				}

				await page.waitForFunction(() => {
					// find .v-dialog__content--active with text Emitir e-Boleta
					return !!document
						.querySelector('.v-dialog__content--active .v-toolbar__title')
						?.textContent.toLowerCase()
						.includes('emitir e-boleta')
				})

				const docTypeResult = await page.evaluate((isExempt) => {
					let btnAfecta = Array.from(document.querySelectorAll('div[role="button"]')).find((x) =>
						x.textContent.toLowerCase().includes('boleta afecta')
					)
					let btnExenta = Array.from(document.querySelectorAll('div[role="button"]')).find((x) =>
						x.textContent.toLowerCase().includes('boleta exenta')
					)

					let result = null
					if (isExempt) result = btnExenta ? true : 'select_exempt'
					else result = btnAfecta ? true : 'not_found'

					if (result === 'select_exempt') {
						btnAfecta?.click()
					}

					return result
				}, isExempt)

				if (docTypeResult === 'select_exempt') {
					await page.waitForSelector('div.v-list-item')
					await page.evaluate(() => {
						let items = Array.from(document.querySelectorAll('div.v-list-item'))
						let item = items.find((x) => x.textContent.toLowerCase().includes('boleta exenta'))
						if (item) item.click()
					})
				} else if (docTypeResult === 'not_found') {
					throw new ScrapperError(ErrorCodes.UNSUPPORTED_DOCUMENT_TYPE)
				}

				// find div[role="button"] that contains text "Elija método de pago"
				await page.evaluate(() => {
					let btn = Array.from(document.querySelectorAll('div[role="button"]')).find((x) =>
						x.textContent.toLowerCase().includes('elija método de pago')
					)
					btn.click()
				})

				await page.waitForSelector('div.v-list-item')
				await page.evaluate(() => {
					let items = Array.from(document.querySelectorAll('div.v-list-item'))
					let item = items.find((x) => x.textContent.toLowerCase().includes('efectivo'))
					if (item) item.click()
				})

				const textfieldType = async (labelText, value) => {
					let id = await page.evaluate((labelText) => {
						let findElm = Array.from(document.querySelectorAll('.v-text-field__slot')).find((x) =>
							x.querySelector('label')?.textContent.toLowerCase().includes(labelText)
						)
						if (!findElm) {
							findElm = Array.from(document.querySelectorAll('.v-input .v-input__icon')).find((x) =>
								x.textContent.toLowerCase().includes(labelText)
							)
						}
						if (!findElm) return false
						let input = findElm.closest('.v-input').querySelector('input')
						input.value = ''
						// send change event to impact on vue model
						let event = new Event('input', { bubbles: true })
						input.dispatchEvent(event)

						return input.id
					}, labelText.toLowerCase())

					if (id) await page.type(`#${id}`, value)
					return id
				}

				const clickSwitch = async (labelText) => {
					await page.evaluate((labelText) => {
						let switchInput = Array.from(document.querySelectorAll('.v-input--switch')).find((x) =>
							x.textContent.toLowerCase().includes(labelText)
						)
						switchInput.querySelector('input').click()
					}, labelText.toLowerCase())
				}

				if (document.receiver_rut && document.receiver_name) {
					// find .v-input--switch that contains text "Receptor"
					await clickSwitch('receptor')
					// find .v-text-field__slot that contains text "RUT con DV receptor"
					let inputId = await textfieldType('rut con dv receptor', formatRut(document.receiver_rut))
					// blur input
					await page.evaluate((inputId) => {
						document.querySelector(`#${inputId}`).blur()
					}, inputId)
					// wait stop loading rut textfield
					await sleep(200)
					await page.waitForFunction(
						(inputId) => {
							// get closest .v-input and ensure it is not .v-input--is-loading
							return !document
								.querySelector(`#${inputId}`)
								.closest('.v-input')
								.classList.contains('v-input--is-loading')
						},
						{},
						inputId
					)

					await sleep(1000)
					let written = await textfieldType('nombre receptor', document.receiver_name)
					if (written === false) {
						await textfieldType('perm_identity', document.receiver_name)
					}
				}

				// find .v-input--switch that contains text "Detalle"
				await clickSwitch('detalle')
				let detailText
				if (document.details.length == 1) {
					detailText = `${document.details[0].name} (x${document.details[0].quantity})`
				} else {
					detailText = `Boleta #${document.document}`
				}

				const currentOrigin = await page.evaluate(() => window.location.origin)
				await context.overridePermissions(currentOrigin, ['geolocation'])

				await textfieldType('detalle', detailText)

				if (IS_DEV) await stop()

				await page.evaluate(() => {
					let btn = Array.from(
						document.querySelectorAll('.v-dialog__content--active .v-btn.success')
					).find((x) => x.textContent.toLowerCase().includes('emitir'))
					btn.click()
				})

				let raceResult = await Promise.race([
					page
						.waitForFunction(
							() => {
								return Array.from(document.querySelectorAll('.v-snack--active')).some((x) => {
									return x.textContent.toLowerCase().includes('error al generar boleta')
								})
							},
							{ timeout: 120000 }
						)
						.then(() => 'not_authorized')
						.catch(() => false),
					page
						.waitForFunction(
							() => {
								// search for .v-dialog--active a[href] that contains text "Descargar"
								return Array.from(document.querySelectorAll('.v-dialog--active a[href]')).some((x) =>
									x.textContent.toLowerCase().includes('descargar')
								)
							},
							{ timeout: 120000 }
						)
						.then(() => 'success')
						.catch(() => false),
				])

				if (raceResult === false) {
					throw new Error('Timeout 2 minutos esperando generación de boleta')
				} else if (raceResult === 'not_authorized') {
					throw new ScrapperError(ErrorCodes.EBOLETA_NOT_AUTHORIZED)
				}

				const pdfUrl = await page.evaluate(() => {
					return Array.from(document.querySelectorAll('.v-dialog--active a[href]')).find((x) =>
						x.textContent.toLowerCase().includes('descargar')
					)?.href
				})

				let folio = isExempt
					? pdfUrl?.match(/boleta41_folio([0-9]+)_/)?.[1]
					: pdfUrl?.match(/boleta39_folio([0-9]+)_/)?.[1]

				if (!folio) folio = null

				const filehash = objectHash({ a: document.document, b: Date.now(), c: Math.random() })
				const filename = `${document.document}_${filehash}`
				const fileBuffer = await axios
					.get(pdfUrl, { responseType: 'arraybuffer' })
					.then((res) => res.data)
				const documentPdf = `/sii-documents-pdfs/${filename}.pdf`
				await s3Bucket.upload(fileBuffer, documentPdf, 'application/pdf')

				return { folio, documentPdf }
			} catch (err) {
				if (err.stack?.includes('ProtocolError') && _attemps < 5) {
					await sleep(2000)
					throw 'ProtocolError'
				} else {
					const scrapperError = err.isScrapperError
						? err
						: new ScrapperError(ErrorCodes.UNKNOWN, { stack: err.stack })
					throw await scrapperError.withPageInfo(page, document.document)
				}
			}
		})
	} catch (err) {
		if (err === 'ProtocolError') {
			return await IssuerService.issueSaleReceipt(document, _attemps + 1)
		} else {
			throw err
		}
	}
}

// Corrección de problemas de lint
IssuerService.issueBillThird = async function (document) {
	const { company } = document

	const rutLogin = formatRut(company.rut)
	const passLogin = decrypt(company.company_sii_password)

	return await SiiAuthService.loginWrapper(
		'issueReceiptHonorarium',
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

			// Internal retry function that handles the full flow
			const _executeIssueFlow = async (stepAttempt = 1) => {
				try {
					// Try to navigate with error handling for SSL issues
					try {
						await page.goto('https://zeus.sii.cl/cvc_cgi/bte/bte_indiv_ing', {
							waitUntil: 'networkidle2',
						})
						// eslint-disable-next-line no-unused-vars
					} catch (e) {
						if (stepAttempt < 5) throw 'retry'
						else throw new Error('No se pudo acceder al sistema SII. Error de conexión SSL.')
					}

					/// Paso 1: Llenar el formulario inicial
					await page.waitForSelector('form[name="form1"]')

					// Limpiar campos antes de llenar (por si hay valores residuales de intentos anteriores)
					await page.evaluate(() => {
						const inputs = document.querySelectorAll('form[name="form1"] input[type="text"]')
						inputs.forEach((input) => (input.value = ''))
					})

					// Establecer la fecha del documento
					const [year, month, day] = document.document_date.split('-')
					// minMonth is 2 months before current month format YYYY-MM
					const minMonth = moment().startOf('month').subtract(2, 'months').format('YYYY-MM')
					const documentMonth = `${year}-${month}`
					if (documentMonth < minMonth) {
						throw new ScrapperError(ErrorCodes.UNKNOWN, {
							displayError: `La fecha del documento es demasiado antigua. La fecha mínima permitida es ${minMonth}-01`,
							noPageInfo: true,
						})
					}

					await page.select('select[name="DIA"]', day)
					await page.select('select[name="MES"]', month)
					await page.select('select[name="ANO"]', year)

					const [rut, dv] = splitRut(document.receiver_rut)

					await page.type('input[name="RUT_TERC"]', rut)
					await page.type('input[name="DV_TERC"]', dv)
					await page.type(
						'input[name="DOMICILIO_TER"]',
						textCleanup(document.receiver_address, 100, true).toUpperCase()
					)

					// Obtener los IDs desde custom
					const regionId = document.custom?.thr_region_id
					const comunaId = document.custom?.thr_comuna_id

					if (!regionId || !comunaId) {
						throw new ScrapperError(ErrorCodes.UNKNOWN, {
							error: `Faltan datos de región o comuna en custom. Region: ${regionId}, Comuna: ${comunaId}`,
						})
					}

					// Seleccionar región usando el ID
					await page.select('select[name="cod_region"]', String(regionId)).catch(() => {
						throw new ScrapperError(ErrorCodes.UNKNOWN, {
							error: `Invalid region ID: ${regionId}}`,
						})
					})

					// Esperar a que las comunas se carguen dinámicamente
					await sleep(2000)

					// Verificar que las comunas se hayan cargado
					const comunasLoaded = await page.evaluate(() => {
						const comunaSelect = document.querySelector('select[name="cod_comuna"]')
						return comunaSelect ? comunaSelect.options.length > 1 : false
					})

					if (!comunasLoaded) {
						await sleep(2000)
					}

					// Seleccionar comuna usando el ID
					await page.select('select[name="cod_comuna"]', String(comunaId)).catch(() => {
						throw new ScrapperError(ErrorCodes.UNKNOWN, {
							error: `Invalid comuna ID: ${comunaId}}`,
						})
					})

					for (let i = 0; i < document.details.length; i++) {
						const detail = document.details[i]
						await page.type(
							`input[name="PRESTA${i + 1}"]`,
							textCleanup(detail.description || detail.name, 100, true).toUpperCase()
						)
						await page.type(`input[name="VALOR${i + 1}"]`, String(detail.sent_price))
					}

					await page.click('input[name="ACEPTAR"]')

					await page
						.waitForFunction(
							() => {
								// busca el input con name ACEPTAR que contenga el texto "Emitir la Boleta"
								return (
									Array.from(document.querySelectorAll('input[name="ACEPTAR"]')).some((x) =>
										x.value.toLowerCase().includes('emitir la boleta')
									) && !!document.querySelector('form[name="form1"]')
								)
							},
							{ timeout: 10000 }
						)
						.catch(() => {
							if (stepAttempt == 1) throw 'retry'
							throw new ScrapperError(ErrorCodes.UNKNOWN, {
								error: 'No se pudo navegar al paso 2 de confirmación',
							})
						})

					// Paso 2: Confirmar detalles del pago
					await page.click('input[name="ACEPTAR"]')

					await page
						.waitForFunction(
							() => {
								// encontrar este elemento <font class="texto">Fecha / Hora Emisión: 10/02/2026 12:12</font>
								return Array.from(document.querySelectorAll('font.texto')).some((x) =>
									x.textContent.includes('Fecha / Hora Emisión:')
								)
							},
							{ timeout: 10000 }
						)
						.catch(() => {
							if (stepAttempt == 1) throw 'retry'
							throw new ScrapperError(ErrorCodes.UNKNOWN, {
								error: 'No se pudo navegar al paso final de emisión',
							})
						})

					// Extraer el folio del HTML (aparece como "N°2" por ejemplo)
					const folio = await page.evaluate(() => {
						return document.body?.textContent?.match(/N°\s*([0-9]+)/)?.[1]
					})

					if (!folio) {
						throw new ScrapperError(ErrorCodes.UNKNOWN, {
							error: 'No se pudo extraer el folio del documento.',
						})
					}

					const pdfBuffer = await page.pdf({
						format: 'Letter',
						printBackground: true,
						margin: {
							top: '0.5cm',
							right: '0.5cm',
							bottom: '0.5cm',
							left: '0.5cm',
						},
					})

					const filehash = objectHash({ a: document.document, b: Date.now(), c: Math.random() })
					const documentPdf = `/sii-documents-pdfs/${document.document}_${filehash}.pdf`

					await s3Bucket.upload(pdfBuffer, documentPdf, 'application/pdf')

					return { folio, documentPdf }
				} catch (err) {
					if (err === 'retry' && stepAttempt < 5) {
						await sleep(1000)
						return await _executeIssueFlow(stepAttempt + 1)
					}

					const scrapperError = err.isScrapperError
						? err
						: new ScrapperError(ErrorCodes.UNKNOWN, {
								error: err.message,
								stack: err.stack,
							})

					throw await scrapperError.withPageInfo(page, document.document)
				}
			}

			return await _executeIssueFlow()
		}
	)
}

module.exports = IssuerService


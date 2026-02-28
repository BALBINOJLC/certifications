const https = require('https')
const qs = require('querystring')
const { formatRut } = require('../utils/rut-helpers')
const ScrapperError = require('../utils/scrapper-error')
const ErrorCodes = require('../utils/error-codes')
const PupService = require('./pup-service')
const { s3Bucket } = require('../utils/s3-bucket')
const { devlog } = require('../utils/helpers')

const document = null

const SiiAuthService = {}

SiiAuthService.login = async (context, rutLogin, passLogin, _attempts = 1) => {
	let page
	try {
		devlog('login', JSON.stringify({ rutLogin, passLogin }, null, 2))
		page = await context.newPage()
		page.on('dialog', async (dialog) => {
			await dialog.accept()
		})

		// Navigate the page to a URL
		await page.goto(
			`https://zeusr.sii.cl//AUT2000/InicioAutenticacion/IngresoRutClave.html?https://misiir.sii.cl/cgi_misii/siihome.cgi`
		)

		// Set screen size
		await page.setViewport({ width: 1200, height: 1024 })

		// Type into search box
		await page.type('#rutcntr', formatRut(rutLogin))
		await page.type('#clave', String(passLogin))

		// Click login button
		await page.click('#bt_ingresar')

		let result = await Promise.race([
			page
				.waitForFunction(
					() => {
						const text = String(document.querySelector('#lastConexion')?.textContent || '').trim()
						return text.length > 0
					},
					{ timeout: 10000 }
				)
				.then(() => 'login_success')
				.catch(() => false),
			page
				.waitForFunction(
					() => {
						let text = String(document.querySelector('#titulo')?.textContent || '')
							.toLowerCase()
							.trim()

						if (!text) return false

						return (
							text.includes('clave tributaria ingresada no es correcta') ||
							text.includes('código provisorio ingresado no es correcto') ||
							text.includes(
								'ha excedido el máximo número de intentos permitidos para ingresar en forma correcta su código provisorio'
							)
						)
					},
					{ timeout: 10000 }
				)
				.then(() => 'login_failed')
				.catch(() => false),
		])

		if (result === 'login_success') {
			await page.close()
			return
		} else {
			throw result
		}
	} catch (err) {
		if (err === 'login_failed') {
			throw new ScrapperError(ErrorCodes.LOGIN_FAILED)
		} else if (_attempts >= 3) {
			const scrapperError = new ScrapperError(ErrorCodes.SYSTEM_UNAVAILABLE)
			if (page) await scrapperError.withPageInfo(page, `login_${rutLogin}`)
			await page.close()
			throw scrapperError
		} else {
			await page.close()
			await new Promise((resolve) => setTimeout(resolve, 2000))
			await SiiAuthService.login(context, rutLogin, passLogin, _attempts + 1)
		}
	}
}

SiiAuthService.loginWrapper = async (context, rutLogin, passLogin, fn) => {
	if (typeof context === 'string') {
		let logkey = context
		return await PupService.contextWrapper(logkey, async (newContext) => {
			return await SiiAuthService.loginWrapper(newContext, rutLogin, passLogin, fn)
		})
	}

	await SiiAuthService.login(context, rutLogin, passLogin)
	try {
		return await fn(context)
	} finally {
		await SiiAuthService.logout(context)
	}
}

SiiAuthService.checkLogin = async (rutLogin, passLogin) => {
	return SiiAuthService.loginWrapper('checkLogin', rutLogin, passLogin, () => {})
		.then(() => true)
		.catch(() => false)
}

SiiAuthService.certLogin = async (context, certFile, certPass) => {
	let certFileBuffer = await s3Bucket.getObject(certFile).catch((err) => {
		throw new Error(`Error al obtener el certificado pfx desde S3: ${certFile} | ${err.message}`)
	})

	// Primero verificar si aparecen modales que indican problemas con el certificado
	/* 	await SiiAuthService._checkCertModalErrors(context) */

	let attempt = 0
	const MAX_ATTEMPTS = 4
	do {
		try {
			attempt++
			const authHeaderCookies = await new Promise((resolve, reject) => {
				const postData = qs.stringify({
					referencia: `https://palena.sii.cl/cgi_dte/UPL/DTEauth?${attempt}`,
				})

				const options = {
					hostname: 'herculesr.sii.cl',
					port: 443,
					path: `/cgi_AUT2000/CAutInicio.cgi?https://palena.sii.cl/cgi_dte/UPL/DTEauth?${attempt}`,
					method: 'POST',
					headers: {
						'Content-Type': 'application/x-www-form-urlencoded',
						'Content-Length': Buffer.byteLength(postData),
						'Cache-Control': 'max-age=0',
						'User-Agent':
							'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
						Accept:
							'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,/;q=0.8,application/signed-exchange;v=b3;q=0.7',
						Origin: 'https://zeusr.sii.cl/',
						Referer: `https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoCertificado.html?https://palena.sii.cl/cgi_dte/UPL/DTEauth?${attempt}`,
						'Accept-Encoding': 'gzip, deflate, br, zstd',
						'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8,ru;q=0.7',
					},
					pfx: certFileBuffer,
					passphrase: certPass,
					rejectUnauthorized: false,
				}

				const req = https.request(options, (res) => {
					res.setEncoding('utf8')
					// let data = ''

					// eslint-disable-next-line no-unused-vars
					res.on('data', (_chunk) => {
						// data += chunk
					})

					res.on('end', () => {
						if (res.headers['set-cookie']) {
							resolve(res.headers['set-cookie'])
						} else {
							// Custom error for missing cookies
							const err = new ScrapperError(ErrorCodes.CERT_LOGIN_DISABLED)
							err.displayError =
								'No se recibieron cookies en la respuesta (Certificado Digital no habilitado o inválido)'
							reject(err)
						}
					})
				})

				req.on('error', (e) => {
					reject(e)
				})

				req.write(postData)
				req.end()
			})

			const cookies = authHeaderCookies.map((cookieStr) => {
				const nameValue = cookieStr.split(';').shift()
				const [name, value] = nameValue.split('=')
				return {
					name: name.trim(),
					value: value.trim(),
					domain: '.sii.cl',
					path: '/',
					secure: true,
					sameSite: 'None',
				}
			})

			await context.setCookie(...cookies)
			return
		} catch (err) {
			if (attempt == MAX_ATTEMPTS) {
				if (err.stack?.includes('certificate expired')) {
					throw new ScrapperError(ErrorCodes.CERT_EXPIRED)
				} else {
					throw err
				}
			} else {
				await new Promise((resolve) => setTimeout(resolve, 1500))
			}
		}
	} while (attempt < MAX_ATTEMPTS)
}

SiiAuthService.certLoginWrapper = async (context, certFile, certPass, fn) => {
	if (typeof context === 'string') {
		let logkey = context
		return await PupService.contextWrapper(logkey, async (newContext) => {
			return await SiiAuthService.certLoginWrapper(newContext, certFile, certPass, fn)
		})
	}

	await SiiAuthService.certLogin(context, certFile, certPass)
	try {
		return await fn(context)
	} finally {
		await SiiAuthService.logout(context)
	}
}

/**
 * Verifica si aparecen modales que indican problemas con el login por certificado.
 * Si aparece un modal, significa que hay un problema y se lanza el error correspondiente.
 * @private
 */
SiiAuthService._checkCertModalErrors = async (context) => {
	let page = null
	let modalDetected = false
	let modalMessage = ''

	try {
		page = await context.newPage()

		// Configurar handler para detectar modales
		page.on('dialog', async (dialog) => {
			modalDetected = true
			modalMessage = dialog.message()
			devlog('[CERT AUTH] Modal detectado:', modalMessage)
			await dialog.accept()
		})

		// Navegar a la página de login con certificado para disparar posibles modales
		await page
			.goto(
				'https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoCertificado.html?https://palena.sii.cl/cgi_dte/UPL/DTEauth',
				{ waitUntil: 'networkidle2', timeout: 10000 }
			)
			.catch(() => {
				// Ignorar errores de navegación
			})

		// Esperar para que aparezcan modales
		await new Promise((resolve) => setTimeout(resolve, 1500))

		// Si se detectó un modal, lanzar error
		if (modalDetected) {
			const error = new ScrapperError(ErrorCodes.CERT_LOGIN_DISABLED)

			// Determinar mensaje de error basado en el contenido del modal
			if (modalMessage.includes('debe ingresar a la opción Cambiar clave')) {
				error.displayError =
					'El login con Certificado Digital no está habilitado. Debe ir a "Cambiar clave" en el SII y habilitar la opción de Certificado Digital.'
			} else if (modalMessage.includes('no tiene certificado digital')) {
				error.displayError =
					'No se detectó un certificado digital válido. Verifique que el certificado esté correctamente instalado.'
			} else if (
				modalMessage.includes('ventana vacía') ||
				modalMessage.includes('entidad certificadora')
			) {
				error.displayError =
					'Hay un problema con el certificado digital. Contacte a la entidad certificadora o verifique la instalación del certificado.'
			} else {
				error.displayError =
					'No se puede autenticar con el certificado digital. Verifique la configuración en el sitio del SII.'
			}

			throw error
		}
	} finally {
		// Cerrar página de forma segura
		if (page && !page.isClosed()) {
			await page.close().catch((err) => {
				devlog('[CERT AUTH] Error al cerrar página:', err.message)
			})
		}
	}
}

SiiAuthService.loginAny = async (context, { rutLogin, passLogin, certFile, certPass }) => {
	if (rutLogin && passLogin) {
		await SiiAuthService.login(context, rutLogin, passLogin)
	} else if (certFile && certPass) {
		await SiiAuthService.certLogin(context, certFile, certPass)
	} else {
		throw new Error('No se han proporcionado credenciales válidas')
	}
}

SiiAuthService.loginAnyWrapper = async (context, credentials, fn) => {
	if (typeof context === 'string') {
		let logkey = context
		return await PupService.contextWrapper(logkey, async (newContext) => {
			return await SiiAuthService.loginAnyWrapper(newContext, credentials, fn)
		})
	}

	await SiiAuthService.loginAny(context, credentials)
	try {
		return await fn(context)
	} finally {
		await SiiAuthService.logout(context)
	}
}

SiiAuthService.logout = async (context) => {
	const page = await context.newPage()
	try {
		await page.goto('https://zeusr.sii.cl/cgi_AUT2000/autTermino.cgi', {
			waitUntil: 'networkidle2',
			timeout: 10000,
		})
	} finally {
		await page.close()
	}
}

module.exports = SiiAuthService


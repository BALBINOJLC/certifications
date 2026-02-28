const cleanRut = (rut) => {
	return String(rut || '')
		.toUpperCase()
		.trim()
		.replace(/[^0-9K]+/g, '')
}

const formatRut = (rut) => {
	rut = cleanRut(rut)
	let number = rut.slice(0, -1)
	let dv = rut.slice(-1)
	return `${number}-${dv}`
}

const splitRut = (rut) => {
	return formatRut(rut).split('-')
}

const joinRut = (number, dv) => {
	return formatRut(`${number}-${dv}`)
}

const areEqualRuts = (rut1, rut2) => {
	return cleanRut(rut1) === cleanRut(rut2)
}

module.exports = {
	cleanRut,
	formatRut,
	areEqualRuts,
	splitRut,
	joinRut,
}


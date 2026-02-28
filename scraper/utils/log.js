const fs = require('fs-extra')
const path = require('path')
const moment = require('moment')

const LOG_DIR = path.resolve('logs')
fs.ensureDirSync(LOG_DIR)

function getDatedLogFile() {
	let datestr = moment().format('DDMM')
	return path.join(LOG_DIR, `log${datestr}.txt`)
}

function log(logData) {
	const content = typeof logData === 'string' ? logData : JSON.stringify(logData)
	const logLine = `${moment().format('HH:mm:ss')} - ${content}\n`

	fs.appendFile(getDatedLogFile(), logLine, (err) => {
		if (err) {
			console.error('Error writing to log file:', err)
		}
	})
}

module.exports = log


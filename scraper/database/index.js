const mysql = require('mysql2/promise')

// Crear un pool de conexiones
const pool = mysql.createPool({
	host: process.env.MYSQL_HOST,
	port: process.env.MYSQL_PORT || 3306,
	user: process.env.MYSQL_USER,
	password: process.env.MYSQL_PASSWORD,
	database: process.env.MYSQL_DATABASE,
	waitForConnections: true,
	connectionLimit: 10,
	queueLimit: 0,
})

// await connection.beginTransaction()
// await connection.commit()
// await connection.rollback()

const connectionWrapper = async (callback) => {
	const connection = await pool.getConnection()
	try {
		await callback(connection)
	} finally {
		connection.release()
	}
}

module.exports = {
	pool,
	connectionWrapper,
}


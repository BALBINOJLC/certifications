require('dotenv').config()
const express = require('express')
const cors = require('cors')
const morgan = require('morgan')

const PORT = process.env.PORT || 3099

const app = express()
app.use(cors())
app.use(morgan('combined'))
app.use(express.static('public'))
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ limit: '50mb', extended: true }))

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'wasabil-certificaciones-scraper',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  })
})

// SII routes - uses the copied router from wasabil-sii-service
try {
  const siiRouter = require('./routers/sii-router')
  app.use('/sii', siiRouter)
} catch (err) {
  console.warn('SII Router not fully configured yet:', err.message)
  // Fallback minimal router
  const { Router } = require('express')
  const fallback = Router()
  fallback.get('/', (req, res) => res.send('SII Router - pending full migration'))
  app.use('/sii', fallback)
}

// Error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err)
  res.status(500).json({
    success: false,
    error: err.message || 'Internal server error'
  })
})

app.listen(PORT, () => {
  console.log(`Wasabil Certificaciones Scraper running on port ${PORT}`)
})

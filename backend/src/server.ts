import cors from 'cors'
import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import { config } from './config'
import { initDb } from './db'
import { authRouter } from './auth/auth.routes'
import { tenderRouter } from './tenders/tender.routes'

const app = express()

app.use(cors({ origin: true }))
app.use(express.json({ limit: '25mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.use('/api/auth', authRouter)
app.use('/api/tenders', tenderRouter)

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({ message: 'Validation error', issues: error.issues })
    return
  }

  const statusCode = Number(error.statusCode ?? 500)
  res.status(statusCode).json({
    message: statusCode === 500 ? 'Internal server error' : error.message,
  })
}

app.use(errorHandler)

initDb()
  .then(() => {
    app.listen(config.port, () => {
      console.log(`Tender API is running on http://localhost:${config.port}`)
    })
  })
  .catch((error) => {
    console.error('Failed to initialize database', error)
    process.exit(1)
  })

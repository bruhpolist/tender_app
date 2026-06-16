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

const startServer = () => {
  app.listen(config.port, () => {
    console.log(`Tender API is running on http://localhost:${config.port}`)
  })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function initializeDatabaseWithRetry() {
  const maxAttempts = 10
  const delayMs = 3000

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await initDb()
      console.log('Database initialized successfully')
      return
    } catch (error) {
      console.error(`Failed to initialize database (attempt ${attempt}/${maxAttempts})`, error)
      if (attempt === maxAttempts) {
        throw error
      }

      await sleep(delayMs)
    }
  }
}

startServer()

void initializeDatabaseWithRetry().catch((error) => {
  console.error('Database initialization failed after retries', error)
  process.exit(1)
})

import { browserBridgeRouter } from './catalog/browser-bridge'
import { initCatalogDb } from './catalog/catalog.db'
import { catalogRouter } from './catalog/catalog.routes'
import { reconcileSupplyOnlyApprovals, startCatalogAssessmentWorker } from './catalog/catalog-assessments'
import { startCatalogTelegram } from './catalog/catalog-telegram'
import { abortCatalogOnShutdown, startCatalogScheduler } from './catalog/catalog.service'
import cors from 'cors'
import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import { config } from './config'
import { dbReady, initDb, pool } from './db'
import { authRouter } from './auth/auth.routes'
import { tenderRouter } from './tenders/tender.routes'
import { startTenderAnalysisScheduler } from './tenders/tender-analysis.service'

const app = express()

app.use(cors({ origin: true }))
app.use(express.json({ limit: '25mb' }))

app.get('/api/health', (_req, res) => {
  if (!dbReady) {
    res.status(503).json({ ok: false, ready: false })
    return
  }

  res.json({ ok: true, ready: true })
})

app.use('/api', (_req, res, next) => {
  if (!dbReady) {
    res.status(503).json({ message: 'Database is initializing' })
    return
  }

  next()
})

app.use('/api/auth', authRouter)
app.use('/api/tenders', tenderRouter)
app.use('/api/catalog/browser', browserBridgeRouter)
app.use('/api/catalog', catalogRouter)

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error('API error:', error)
  if (error?.diagnostics) {
    console.error('API diagnostics:', JSON.stringify(error.diagnostics, null, 2))
  }

  if (error instanceof ZodError) {
    res.status(400).json({ message: 'Validation error', issues: error.issues })
    return
  }

  const statusCode = Number(error.statusCode ?? 500)
  const payload: Record<string, unknown> = {
    message: statusCode === 500 ? 'Internal server error' : error.message,
  }

  if (error?.code) payload.code = error.code
  if (error?.diagnostics) payload.diagnostics = error.diagnostics
  if (error?.cause && typeof error.cause === 'object') {
    const cause = error.cause as { code?: unknown; message?: unknown; syscall?: unknown; hostname?: unknown }
    payload.cause = {
      code: cause.code,
      message: cause.message,
      syscall: cause.syscall,
      hostname: cause.hostname,
    }
  }

  if (statusCode === 500 && error instanceof Error) {
    const pgError = error as Error & {
      code?: string
      detail?: string
      table?: string
      column?: string
      constraint?: string
    }

    if (pgError.code) payload.code = pgError.code
    if (pgError.detail) payload.detail = pgError.detail
    if (pgError.table) payload.table = pgError.table
    if (pgError.column) payload.column = pgError.column
    if (pgError.constraint) payload.constraint = pgError.constraint
  }

  res.status(statusCode).json(payload)
}

app.use(errorHandler)

const startServer = () => {
  return app.listen(config.port, () => {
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
      await initCatalogDb()
      await reconcileSupplyOnlyApprovals()
      console.log('Database initialized successfully')
      startTenderAnalysisScheduler()
      startCatalogScheduler()
      startCatalogAssessmentWorker()
      startCatalogTelegram()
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

const httpServer = startServer()
let shuttingDown = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (shuttingDown) return
    shuttingDown = true
    abortCatalogOnShutdown()
    httpServer.close()
    const deadline = setTimeout(() => process.exit(1), 5000)
    deadline.unref()
    void pool.end().then(() => {
      clearTimeout(deadline)
      process.exit(0)
    }).catch((error) => {
      console.error('Ошибка остановки API:', error.message)
      process.exit(1)
    })
  })
}

void initializeDatabaseWithRetry().catch((error) => {
  console.error('Database initialization failed after retries', error)
  process.exit(1)
})

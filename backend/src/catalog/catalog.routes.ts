import { dateOnly } from './catalog.parser'
import { Router } from 'express'
import { z } from 'zod'
import { optionalAuth, requireAuth } from '../auth/auth.middleware'
import { pool } from '../db'
import { getCatalogControl, startCatalog, stopCatalog } from './catalog.service'
import { queueCatalogAssessment } from './catalog-assessments'
import { boardTenderId, importCatalogTender } from './catalog-board'

export const catalogRouter = Router()
catalogRouter.use(optionalAuth, requireAuth)
const querySchema = z.object({
  source: z.enum(['icetrade', 'goszakupki']),
  page: z.coerce.number().int().min(1).default(1),
  search: z.string().max(300).default(''),
  monitoring: z.enum(['all', 'active', 'archived']).default('active'),
  development: z.enum(['0', '1']).default('0'),
  procedure: z.string().default(''),
  status: z.string().default(''),
  region: z.string().default(''),
  funding: z.string().default(''),
  complaint: z.string().default(''),
  publishedFrom: z.string().date().optional(),
  publishedTo: z.string().date().optional(),
  deadlineFrom: z.string().date().optional(),
  deadlineTo: z.string().date().optional(),
})

function catalogTenderDto(row: Record<string, unknown>) {
  const { ai_claim, ai_notify: _aiNotify, ...tender } = row
  return {
    ...tender,
    ai_running: Boolean(ai_claim && new Date(String(row.ai_next_attempt_at)).getTime() > Date.now()),
    published: dateOnly(row.published),
    deadline: dateOnly(row.deadline),
  }
}
catalogRouter.get('/sync', async (_req, res, next) => {
  try {
    res.json(
      (
        await pool.query(
          'SELECT source,initialized_at,started_at,finished_at,last_success_at,last_error,scanned,discovered,changed,errors,stage,pages,checked FROM procurement_sync ORDER BY source',
        )
      ).rows,
    )
  } catch (e) {
    next(e)
  }
})
catalogRouter.get('/control', async (_req, res, next) => {
  try {
    res.json(await getCatalogControl())
  } catch (error) {
    next(error)
  }
})
catalogRouter.post('/sync', async (_req, res, next) => {
  try {
    res.status(202).json(await startCatalog())
  } catch (error) {
    next(error)
  }
})
catalogRouter.post('/sync/stop', async (_req, res, next) => {
  try {
    res.json(await stopCatalog())
  } catch (error) {
    next(error)
  }
})
catalogRouter.get('/', async (req, res, next) => {
  try {
    const q = querySchema.parse(req.query)
    const values: unknown[] = [q.source]
    const clauses = ['source=$1']
    const add = (sql: string, v: unknown) => {
      values.push(v)
      clauses.push(sql.replaceAll('?', `$${values.length}`))
    }
    if (q.search)
      add(
        '(title ILIKE ? OR customer ILIKE ? OR number ILIKE ?)',
        `%${q.search.replace(/[\\%_]/g, '\\$&')}%`,
      )
    if (q.monitoring !== 'all') add('monitoring=?', q.monitoring === 'active')
    for (const key of [
      'procedure',
      'status',
      'region',
      'funding',
      'complaint',
    ] as const)
      if (q[key])
        add(
          `string_to_array(COALESCE(${key},''), '; ') && string_to_array(?, '|')`,
          q[key],
        )
    for (const [key, column, op] of [
      ['publishedFrom', 'published', '>='],
      ['publishedTo', 'published', '<='],
      ['deadlineFrom', 'deadline', '>='],
      ['deadlineTo', 'deadline', '<='],
    ] as const)
      if (q[key]) add(`${column}${op}?::date`, q[key])
    if (q.development === '1') clauses.push("ai_assessment->>'verdict'='review'")
    const where = clauses.join(' AND ')
    const count = await pool.query(
      `SELECT count(*)::int AS total FROM procurement_catalog WHERE ${where}`,
      values,
    )
    const result = await pool.query(
      `SELECT c.*, ${boardTenderId} AS board_tender_id FROM procurement_catalog c WHERE ${where}
       ORDER BY first_seen_at DESC, id DESC
       LIMIT 30 OFFSET $${values.length + 1}`,
      [...values, (q.page - 1) * 30],
    )
    const facets = await pool.query(
      `SELECT DISTINCT procedure,status,region,funding,complaint FROM procurement_catalog WHERE source=$1`,
      [q.source],
    )
    const options = Object.fromEntries(
      ['procedure', 'status', 'region', 'funding', 'complaint'].map((key) => [
        key,
        [
          ...new Set(
            facets.rows
              .flatMap((r) => (r[key] ?? '').split('; '))
              .filter(Boolean),
          ),
        ].sort(),
      ]),
    )
    res.json({
      items: result.rows.map(catalogTenderDto),
      total: count.rows[0].total,
      page: q.page,
      pageSize: 30,
      options,
    })
  } catch (e) {
    next(e)
  }
})
catalogRouter.get('/:id/events', async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id)
    res.json(
      (
        await pool.query(
          'SELECT * FROM procurement_events WHERE tender_id=$1 ORDER BY id DESC LIMIT 100',
          [id],
        )
      ).rows,
    )
  } catch (e) {
    next(e)
  }
})

async function findCatalogTender(id: string) {
  const { rows: [row] } = await pool.query(
    `SELECT c.*, ${boardTenderId} AS board_tender_id FROM procurement_catalog c WHERE c.id=$1`, [id],
  )
  return row && catalogTenderDto(row)
}

catalogRouter.get('/:id', async (req, res, next) => {
  try {
    const tender = await findCatalogTender(z.string().uuid().parse(req.params.id))
    if (!tender) return res.sendStatus(404)
    res.json(tender)
  } catch (error) {
    next(error)
  }
})

catalogRouter.post('/:id/assessment', async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id)
    await queueCatalogAssessment(id)
    const tender = await findCatalogTender(id)
    if (!tender) return res.sendStatus(404)
    res.status(202).json(tender)
  } catch (error) {
    next(error)
  }
})

catalogRouter.post('/:id/board', async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id)
    const result = await importCatalogTender(id)
    if (!result) return res.sendStatus(404)
    res.status(result.created ? 201 : 200).json(result)
  } catch (error) {
    next(error)
  }
})

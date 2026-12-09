import { createHash, randomBytes } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { pool } from '../db'
import { optionalAuth, requireAuth } from '../auth/auth.middleware'
import { assertTenderPage } from '../tenders/source-response'

const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const fail = (message: string, code = 'FIREFOX_UNAVAILABLE') =>
  Object.assign(new Error(message), { statusCode: 503, code })
export function validateBrowserUrl(value: string) {
  const url = new URL(value)
  const allowed =
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.port &&
    ((url.hostname === 'icetrade.by' &&
      (/^\/search\/(auctions|aucArchive)$/.test(url.pathname) ||
        /^\/tenders\/all\/view\/\d+$/.test(url.pathname))) ||
      (url.hostname === 'goszakupki.by' &&
        (url.pathname === '/tenders/posted' ||
          /^\/[a-z-]+\/view\/\d+$/.test(url.pathname))))
  if (!allowed)
    throw fail(
      'Расширению разрешены только списки и карточки закупок двух площадок',
      'FIREFOX_URL_REJECTED',
    )
  return url
}
export function sameBrowserPage(requested: string, actual: string) {
  const expected = validateBrowserUrl(requested),
    got = validateBrowserUrl(actual)
  if (expected.origin !== got.origin || expected.pathname !== got.pathname)
    return false
  for (const key of new Set(expected.searchParams.keys())) {
    if (key === 'csrftoken') continue
    if (
      JSON.stringify(expected.searchParams.getAll(key).sort()) !==
      JSON.stringify(got.searchParams.getAll(key).sort())
    )
      return false
  }
  return true
}
export async function browserStatus() {
  const row = (
    await pool.query(
      `SELECT last_seen_at,state FROM procurement_browser_clients WHERE revoked_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 1`,
    )
  ).rows[0]
  return {
    connected: Boolean(
      row?.last_seen_at &&
      Date.now() - new Date(row.last_seen_at).getTime() < 12000,
    ),
    lastSeenAt: row?.last_seen_at ?? null,
    state: row?.state ?? 'Не подключён',
  }
}
export async function fetchBrowserHtml(
  url: string,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted()
  validateBrowserUrl(url)
  const client = (
    await pool.query(
      `SELECT id FROM procurement_browser_clients WHERE revoked_at IS NULL AND expires_at>now() AND last_seen_at>now()-interval '12 seconds' ORDER BY created_at DESC LIMIT 1`,
    )
  ).rows[0]
  if (!client)
    throw fail(
      'Firefox не подключён. Откройте каталог в Firefox и нажмите «Подключить Firefox».',
    )
  const job = (
    await pool.query(
      `INSERT INTO procurement_browser_jobs(client_id,url,expires_at) VALUES($1,$2,now()+interval '75 seconds') RETURNING id`,
      [client.id, url],
    )
  ).rows[0]
  try {
    const deadline = Date.now() + 75000
    while (Date.now() < deadline) {
      signal?.throwIfAborted()
      const state = (
        await pool.query(
          'SELECT j.state,j.html,j.error,c.last_seen_at,c.revoked_at FROM procurement_browser_jobs j JOIN procurement_browser_clients c ON c.id=j.client_id WHERE j.id=$1',
          [job.id],
        )
      ).rows[0]
      if (
        state.revoked_at ||
        !state.last_seen_at ||
        Date.now() - new Date(state.last_seen_at).getTime() > 12000
      )
        throw fail(
          'Потеряна связь с Firefox. Откройте браузер и подключите расширение заново.',
        )
      if (state.state === 'done') {
        assertTenderPage(state.html)
        return state.html
      }
      if (state.state === 'failed')
        throw fail(
          state.error || 'Firefox не смог загрузить страницу',
          'FIREFOX_PAGE_FAILED',
        )
      if (state.state === 'cancelled')
        throw new DOMException('Задание отменено', 'AbortError')
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer)
          reject(signal?.reason)
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', abort)
          resolve()
        }, 300)
        signal?.addEventListener('abort', abort, { once: true })
        if (signal?.aborted) abort()
      })
    }
    throw fail(
      'Firefox не вернул страницу за 75 секунд. Проверьте служебную вкладку расширения.',
      'FIREFOX_TIMEOUT',
    )
  } finally {
    // HTML is transient; it never becomes a second archive of the user's browsing session.
    await pool.query(
      `UPDATE procurement_browser_jobs SET state=CASE WHEN state IN ('queued','leased') THEN 'cancelled' ELSE state END,html=NULL WHERE id=$1`,
      [job.id],
    )
  }
}

export const browserBridgeRouter = Router()
browserBridgeRouter.post(
  '/pair',
  optionalAuth,
  requireAuth,
  async (req, res, next) => {
    const db = await pool.connect()
    try {
      const token = randomBytes(32).toString('base64url')
      await db.query('BEGIN')
      await db.query(
        'UPDATE procurement_browser_clients SET revoked_at=now() WHERE revoked_at IS NULL',
      )
      await db.query(
        `UPDATE procurement_browser_jobs SET state='cancelled',html=NULL WHERE state IN ('queued','leased')`,
      )
      await db.query(
        `INSERT INTO procurement_browser_clients(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')`,
        [req.user!.id, hash(token)],
      )
      await db.query('COMMIT')
      res.set('Cache-Control', 'no-store').json({ token })
    } catch (error) {
      await db.query('ROLLBACK')
      next(error)
    } finally {
      db.release()
    }
  },
)
browserBridgeRouter.use(async (req, res, next) => {
  try {
    const token = req.headers.authorization?.replace(/^Bearer /, '')
    const client =
      token &&
      (
        await pool.query(
          'SELECT id FROM procurement_browser_clients WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now()',
          [hash(token)],
        )
      ).rows[0]
    if (!client) {
      res.status(401).json({
        message: 'Подключение расширения истекло. Подключите Firefox заново.',
      })
      return
    }
    res.locals.clientId = client.id
    res.set('Cache-Control', 'no-store')
    next()
  } catch (error) {
    next(error)
  }
})
browserBridgeRouter.post('/poll', async (req, res, next) => {
  const db = await pool.connect()
  try {
    const { busy, state, parallel, busyHosts } = z
      .object({ busy: z.boolean(), state: z.string().max(250), parallel: z.boolean().default(false),
        busyHosts: z.array(z.enum(['icetrade.by', 'goszakupki.by'])).max(2).default([]) })
      .parse(req.body)
    await db.query(
      'UPDATE procurement_browser_clients SET last_seen_at=now(),state=$2 WHERE id=$1',
      [res.locals.clientId, state],
    )
    await db.query(
      `UPDATE procurement_browser_jobs SET state=CASE WHEN state IN ('queued','leased') THEN 'cancelled' ELSE state END,html=NULL WHERE expires_at<now()`,
    )
    await db.query(
      `DELETE FROM procurement_browser_jobs WHERE expires_at<now()-interval '1 day'`,
    )
    const control = (
      await db.query(
        'SELECT enabled,stop_requested FROM procurement_control WHERE id=true',
      )
    ).rows[0]
    await db.query('BEGIN')
    await db.query('SELECT id FROM procurement_browser_clients WHERE id=$1 FOR UPDATE', [res.locals.clientId])
    let jobs: Array<{id: string; url: string}> = []
    if ((parallel || !busy) && control.enabled && !control.stop_requested) {
      jobs = (await db.query(`
        WITH candidates AS (
          SELECT DISTINCT ON (split_part(j.url,'/',3)) j.id, j.url,j.created_at
          FROM procurement_browser_jobs j
          WHERE j.client_id=$1 AND j.state='queued' AND j.expires_at>now()
            AND NOT (split_part(j.url,'/',3)=ANY($2::text[]))
            AND NOT EXISTS (SELECT 1 FROM procurement_browser_jobs leased
              WHERE leased.client_id=j.client_id AND leased.state='leased' AND leased.expires_at>now()
                AND (NOT $3::boolean OR split_part(leased.url,'/',3)=split_part(j.url,'/',3)))
          ORDER BY split_part(j.url,'/',3),j.created_at,j.id
        ), chosen AS (SELECT id FROM candidates ORDER BY created_at,id LIMIT $4)
        UPDATE procurement_browser_jobs SET state='leased' WHERE id IN (SELECT id FROM chosen) RETURNING id,url
      `, [res.locals.clientId, parallel ? busyHosts : [], parallel, parallel ? 2 : 1])).rows
    }
    await db.query('COMMIT')
    const active = (
      await db.query(
        `SELECT id FROM procurement_browser_jobs WHERE client_id=$1 AND state IN ('queued','leased') AND expires_at>now()`,
        [res.locals.clientId],
      )
    ).rows.map((r) => r.id)
    res.json({
      job: parallel ? null : jobs[0] ?? null,
      jobs: parallel ? jobs : [],
      activeIds: control.enabled && !control.stop_requested ? active : [],
    })
  } catch (error) {
    await db.query('ROLLBACK')
    next(error)
  } finally { db.release() }
})
browserBridgeRouter.post('/result', async (req, res, next) => {
  try {
    const input = z
      .object({
        id: z.string().uuid(),
        url: z.string().url(),
        html: z.string().max(2_000_000).optional(),
        error: z.string().max(500).optional(),
      })
      .refine((v) => Boolean(v.html) !== Boolean(v.error))
      .parse(req.body)
    const job = (
      await pool.query(
        `SELECT url FROM procurement_browser_jobs WHERE id=$1 AND client_id=$2 AND state='leased' AND expires_at>now()`,
        [input.id, res.locals.clientId],
      )
    ).rows[0]
    if (!job) {
      res.status(409).json({ message: 'Задание уже отменено или истекло' })
      return
    }
    if (!sameBrowserPage(job.url, input.url)) {
      res
        .status(400)
        .json({ message: 'Ответ не соответствует запрошенной странице' })
      return
    }
    await pool.query(
      `UPDATE procurement_browser_jobs SET state=$3,html=$4,error=$5 WHERE id=$1 AND client_id=$2 AND state='leased'`,
      [
        input.id,
        res.locals.clientId,
        input.error ? 'failed' : 'done',
        input.html ?? null,
        input.error ?? null,
      ],
    )
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})
browserBridgeRouter.post('/disconnect', async (_req, res, next) => {
  try {
    await pool.query(
      'UPDATE procurement_browser_clients SET revoked_at=now() WHERE id=$1',
      [res.locals.clientId],
    )
    await pool.query(
      `UPDATE procurement_browser_jobs SET state='cancelled',html=NULL WHERE client_id=$1 AND state IN ('queued','leased')`,
      [res.locals.clientId],
    )
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

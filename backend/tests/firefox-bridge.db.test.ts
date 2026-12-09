import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import express from 'express'
import { randomBytes, createHash } from 'node:crypto'
import { pool, initDb } from '../src/db'
import { initCatalogDb } from '../src/catalog/catalog.db'
import {
  browserBridgeRouter,
  browserStatus,
  fetchBrowserHtml,
  sameBrowserPage,
  validateBrowserUrl,
} from '../src/catalog/browser-bridge'

test(
  'bridge pairs a scoped client, leases HTML jobs, cancels and revokes safely',
  { skip: !process.env.DATABASE_URL?.includes('tender_catalog_test') },
  async () => {
    await initDb()
    await initCatalogDb()
    const user = (
      await pool.query(
        "INSERT INTO users(email,nickname,password_hash) VALUES($1,'Bridge test','unused') RETURNING id",
        ['bridge-' + Date.now() + '@local.test'],
      )
    ).rows[0]
    const auth = randomBytes(32).toString('base64url')
    await pool.query(
      "INSERT INTO auth_tokens(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [user.id, createHash('sha256').update(auth).digest('hex')],
    )
    const app = express()
    app.use(express.json({ limit: '3mb' }))
    app.use('/bridge', browserBridgeRouter)
    app.use((error: any, _req: any, res: any, _next: any) =>
      res.status(error.statusCode ?? 400).json({ message: error.message }),
    )
    const server = app.listen(0, '127.0.0.1')
    await new Promise<void>((resolve) => server.once('listening', resolve))
    const port = (server.address() as { port: number }).port
    const base = `http://127.0.0.1:${port}/bridge`
    const post = (path: string, token: string, body: unknown = {}) =>
      fetch(base + path, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    let pairToken = ''
    try {
      assert.equal(
        (await post('/poll', 'bad', { busy: false, state: 'ready' })).status,
        401,
      )
      pairToken = (await (await post('/pair', auth)).json()).token
      assert.notEqual(pairToken, auth)
      await pool.query(
        'UPDATE procurement_control SET enabled=true,stop_requested=false',
      )
      await post('/poll', pairToken, { busy: false, state: 'ready' })
      assert.equal((await browserStatus()).connected, true)
      const url =
        'https://icetrade.by/search/auctions?industries=105.106-115&p=2'
      const fetchJob = fetchBrowserHtml(url)
      let job: any
      for (let i = 0; i < 20 && !job; i++) {
        job = (
          await (
            await post('/poll', pairToken, { busy: false, state: 'ready' })
          ).json()
        ).job
        if (!job) await new Promise((r) => setTimeout(r, 10))
      }
      assert.ok(job)
      assert.equal(
        (
          await post('/result', pairToken, {
            id: job.id,
            url: 'https://goszakupki.by/tenders/posted',
            html: 'wrong',
          })
        ).status,
        400,
      )
      const html =
        '<html><title>Закупки</title><body>public tender HTML</body></html>'
      assert.equal(
        (await post('/result', pairToken, { id: job.id, url, html })).status,
        200,
      )
      assert.equal(await fetchJob, html)
      assert.equal(
        (
          await pool.query(
            'SELECT html FROM procurement_browser_jobs WHERE id=$1',
            [job.id],
          )
        ).rows[0].html,
        null,
      )
      const clientId = (await pool.query('SELECT id FROM procurement_browser_clients WHERE token_hash=$1',
        [createHash('sha256').update(pairToken).digest('hex')])).rows[0].id
      const gos = 'https://goszakupki.by/tenders/posted'
      for (const address of [url, url, gos, gos]) await pool.query(
        "INSERT INTO procurement_browser_jobs(client_id,url,expires_at) VALUES($1,$2,now()+interval '1 minute')", [clientId,address])
      const replies = await Promise.all([1,2].map(async () => (await post('/poll', pairToken,
        {busy:false,parallel:true,busyHosts:[],state:'parallel test'})).json()))
      const leased = replies.flatMap((reply) => reply.jobs)
      assert.equal(leased.length, 2)
      assert.equal(new Set(leased.map((item: any) => new URL(item.url).hostname)).size, 2)
      const ice = leased.find((item: any) => item.url === url)
      await post('/result',pairToken,{id:ice.id,url,html})
      const next = await (await post('/poll',pairToken,
        {busy:true,parallel:true,busyHosts:['goszakupki.by'],state:'one busy'})).json()
      assert.equal(next.jobs.length,1)
      assert.equal(next.jobs[0].url,url)
      await pool.query("UPDATE procurement_control SET enabled=false,stop_requested=true")
      const stopped = await (await post('/poll',pairToken,
        {busy:true,parallel:true,busyHosts:[],state:'stopped'})).json()
      assert.deepEqual(stopped.jobs,[])
      assert.deepEqual(stopped.activeIds,[])
      await pool.query("UPDATE procurement_browser_jobs SET state='cancelled',html=NULL WHERE client_id=$1",[clientId])
      await pool.query("UPDATE procurement_control SET enabled=true,stop_requested=false")
      const abort = new AbortController()
      const cancelled = fetchBrowserHtml(url, abort.signal)
      const rejected = assert.rejects(
        cancelled,
        (e: unknown) => e instanceof Error && e.name === 'AbortError',
      )
      let cancelledJob: any
      for (let i = 0; i < 20 && !cancelledJob; i++) {
        cancelledJob = (
          await (
            await post('/poll', pairToken, { busy: false, state: 'ready' })
          ).json()
        ).job
        if (!cancelledJob) await new Promise((r) => setTimeout(r, 10))
      }
      assert.ok(cancelledJob)
      abort.abort()
      await rejected
      assert.equal(
        (await post('/result', pairToken, { id: cancelledJob.id, url, html }))
          .status,
        409,
      )
      await post('/pair', auth)
      assert.equal(
        (await post('/poll', pairToken, { busy: false, state: 'ready' }))
          .status,
        401,
      )
      assert.throws(() =>
        validateBrowserUrl('http://127.0.0.1:4000/api/auth/me'),
      )
      assert.equal(sameBrowserPage(url, url.replace('p=2', 'p=3')), false)
    } finally {
      await pool.query(
        'UPDATE procurement_control SET enabled=false,stop_requested=true',
      )
      await pool.query('DELETE FROM users WHERE id=$1', [user.id])
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await pool.end()
    }
  },
)

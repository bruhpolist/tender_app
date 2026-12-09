import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

test('extension routes jobs only through dedicated tabs and cancels without exporting cookies', async () => {
  let handler: any
  let job: any = null
  let jobs: any[] | null = null
  let activeIds: string[] = []
  let nextId = 100
  const updates: any[] = []
  const results: any[] = []
  const storage: Record<string, unknown> = {}
  const browser = {
    runtime: {
      getURL: (p: string) => 'moz-extension://test/' + p,
      onMessage: {
        addListener: (h: any) => {
          handler = h
        },
      },
      onSuspend: { addListener: () => {} },
    },
    tabs: {
      create: async () => ({ id: ++nextId }),
      get: async (id: number) => ({ id }),
      update: async (id: number, data: any) => {
        updates.push({ id, ...data })
        return { id }
      },
      onRemoved: { addListener: () => {} },
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async (data: any) => Object.assign(storage, data),
        remove: async (k: string) => {
          delete storage[k]
        },
      },
    },
  }
  const context: any = {
    browser,
    URL,
    AbortSignal,
    console,
    setInterval: () => 1,
    setTimeout: () => 1,
    clearTimeout: () => {},
    fetch: async (url: string, options: any) => {
      const body = JSON.parse(options.body)
      if (url.endsWith('/poll')) {
        if (jobs) {
          const claimed = jobs; jobs = null
          return { ok: true, json: async () => ({ jobs: claimed, activeIds }) }
        }
        const claimed = body.busy ? null : job
        job = null
        return { ok: true, json: async () => ({ job: claimed, activeIds }) }
      }
      if (url.endsWith('/result')) {
        results.push(body)
        return { ok: true, json: async () => ({ ok: true }) }
      }
      throw new Error('Unexpected request')
    },
  }
  runInNewContext(
    readFileSync(
      `${__dirname}/../../extensions/tenderboard-firefox/background.js`,
      'utf8',
    ) + '\nglobalThis.pollForTest=poll',
    context,
  )
  await handler(
    { type: 'TB_PAIR', api: 'http://127.0.0.1:4000', token: 'A'.repeat(43) },
    { url: 'http://localhost:5173/catalog' },
  )
  const url = 'https://icetrade.by/search/auctions?industries=105.106-115&p=2'
  job = { id: 'job1', url }
  activeIds = ['job1']
  await context.pollForTest()
  assert.equal(updates[0].id, 101)
  assert.equal(updates[0].url, url)
  assert.equal(
    (await handler({ type: 'TB_PREFLIGHT' }, { tab: { id: 5 }, url })).capture,
    false,
  )
  assert.equal(
    (await handler({ type: 'TB_PREFLIGHT' }, { tab: { id: 101 }, url }))
      .capture,
    true,
  )
  await handler(
    { type: 'TB_CAPTURE', kind: 'ready', html: 'not ours' },
    { tab: { id: 5 }, url },
  )
  assert.equal(results.length, 0)
  await handler(
    {
      type: 'TB_CAPTURE',
      kind: 'waiting',
      message: 'Waiting for verification',
    },
    { tab: { id: 101 }, url },
  )
  assert.equal(results.length, 0)
  await handler(
    { type: 'TB_CAPTURE', kind: 'ready', html: '<table>public</table>' },
    { tab: { id: 101 }, url },
  )
  assert.equal(results.length, 1)
  assert.equal(results[0].html, '<table>public</table>')
  assert.equal(results[0].id, 'job1')
  job = { id: 'job2', url }
  activeIds = ['job2']
  await context.pollForTest()
  activeIds = []
  await context.pollForTest()
  assert.equal(updates.at(-1).url, 'about:blank')
  assert.equal(updates.at(-1).id, 101)
  assert.equal(results.length, 1)
  await assert.rejects(
    handler(
      {
        type: 'TB_PAIR',
        api: 'https://external.example',
        token: 'B'.repeat(43),
      },
      { url: 'http://localhost:5173/catalog' },
    ),
  )
  await assert.rejects(
    handler(
      { type: 'TB_PAIR', api: 'http://localhost:4000', token: 'B'.repeat(43) },
      { url: 'https://external.example' },
    ),
  )
  const gos = 'https://goszakupki.by/tenders/posted'
  jobs = [{ id: 'ice-parallel', url }, { id: 'gos-parallel', url: gos }]
  activeIds = jobs.map((item) => item.id)
  await context.pollForTest()
  assert.equal((await handler({type:'TB_PREFLIGHT'}, {tab:{id:101},url})).capture, true)
  assert.equal((await handler({type:'TB_PREFLIGHT'}, {tab:{id:102},url:gos})).capture, true)
  assert.equal((await handler({type:'TB_PREFLIGHT'}, {tab:{id:101},url:gos})).capture, false)
  await handler({type:'TB_CAPTURE',kind:'ready',html:'<table>gos</table>'}, {tab:{id:102},url:gos})
  assert.equal(results.at(-1).id, 'gos-parallel')
  assert.equal((await handler({type:'TB_PREFLIGHT'}, {tab:{id:101},url})).capture, true)
  activeIds = []
  await context.pollForTest()
  assert.equal(updates.at(-1).id, 101)
  assert.equal(updates.at(-1).url, 'about:blank')

})

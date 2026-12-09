import { listingUrl } from '../src/catalog/catalog.parser'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { load } from 'cheerio'
import { pool, initDb } from '../src/db'
import { initCatalogDb } from '../src/catalog/catalog.db'
import {
  syncCatalog,
  stopCatalog,
  getCatalogControl,
} from '../src/catalog/catalog.service'

// Runs only against a disposable database, never the application's catalog.
test(
  'full synchronization, old active queue, categorical snapshots and stop after cancellation',
  { skip: !process.env.DATABASE_URL?.includes('tender_catalog_test') },
  async () => {
    await initDb()
    await initCatalogDb()
    await pool.query(
      'TRUNCATE procurement_catalog,procurement_events,procurement_facet_matches CASCADE',
    )
    await pool.query(
      'UPDATE procurement_sync SET initialized_at=NULL,cursor=NULL',
    )
    const f = (name: string) =>
      readFileSync(`${__dirname}/fixtures/${name}.html`, 'utf8')
    let phase = 0
    const calls: string[] = []
    const started = new Set<string>()
    let release!: () => void
    const bothStarted = new Promise<void>((resolve) => { release = resolve })
    const fetchHtml = async (url: string) => {
      started.add(new URL(url).hostname)
      if (started.size === 2) release()
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([bothStarted, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Both sources must start concurrently')), 2000)
        })])
      } finally { if (timer) clearTimeout(timer) }

      calls.push(url)
      const u = new URL(url)
      const source = u.hostname.startsWith('icetrade')
        ? 'icetrade'
        : 'goszakupki'
      if (u.pathname.includes('/view/'))
        return f(source + '-detail').replaceAll(
          'Подача предложений',
          phase === 0
            ? 'Подача предложений'
            : phase === 1
              ? 'Ожидание торгов'
              : 'Отменен',
        )
      const $ = load(f(source + '-listing'))
      $('a')
        .filter((_, e) => /[?&](p|page)=/.test($(e).attr('href') ?? ''))
        .remove()
      const table =
        source === 'icetrade' ? $('#auctions-list') : $('table').first()
      const rows = table
        .find('tr')
        .filter((_, e) => $(e).find('a[href*="/view/"]').length > 0)
      const target = source === 'icetrade' ? '1418006' : '3895140'
      rows.each((_, e) => {
        if (!$(e).find(`a[href*="${target}"]`).length) $(e).remove()
      })
      const facet = ['region', 'appeal', 'funds'].find((k) =>
        u.searchParams.has(`TendersSearch[${k}][]`),
      )
      const match =
        facet === 'region'
          ? u.searchParams.get('TendersSearch[region][]') === '7'
          : facet === 'funds'
            ? u.searchParams.get('TendersSearch[funds][]') === '2'
            : facet === 'appeal'
              ? u.searchParams.get('TendersSearch[appeal][]') ===
                (phase === 0 ? '2' : '4')
              : true
      if (
        !match ||
        (!facet && phase > 0) ||
        u.pathname.includes('aucArchive')
      ) {
        table
          .find('tr')
          .filter((_, e) => $(e).find('td').length > 0)
          .remove()
        table.append('<tr><td>Ничего не найдено</td></tr>')
      }
      const pageKey = source === 'icetrade' ? 'p' : 'page'
      if (phase === 0 && !facet && !u.searchParams.has(pageKey)) {
        u.searchParams.set(pageKey, '2')
        $('<a>').attr('href', u.toString()).appendTo('body')
      }
      return $.html()
    }
    try {
      await syncCatalog({
        fetchHtml,
        now: new Date('2026-12-01T10:00:00Z'),
        pause: async () => {},
      })
      const secondPage = calls.findIndex((url) => new URL(url).searchParams.get('page') === '2')
      const firstGoszakupkiCard = calls.findIndex((url) => url.includes('goszakupki.by/') && url.includes('/view/'))
      assert.ok(secondPage >= 0 && firstGoszakupkiCard > secondPage)
      const icetradeUrls = calls.map((url) => new URL(url)).filter((url) => url.hostname === 'icetrade.by')
      assert.equal(icetradeUrls.length, 3)
      assert.ok(icetradeUrls.slice(0, 2).every((url) => url.pathname === '/search/auctions' && url.searchParams.get('onPage') === '100'))
      assert.equal(icetradeUrls[1].searchParams.get('p'), '2')
      assert.match(icetradeUrls[2].pathname, /\/view\//)
      let rows = (
        await pool.query('SELECT * FROM procurement_catalog ORDER BY source')
      ).rows
      assert.equal(rows.length, 2)
      assert.ok(rows.every((r) => r.monitoring))
      const initialIce = rows.find((r) => r.source === 'icetrade')
      assert.equal(initialIce.status, 'Статус уточняется')
      assert.equal(initialIce.last_checked_at, null)
      assert.match(rows.find((r) => r.source === 'goszakupki').description, /Услуга по предоставлению доступа/)
      assert.match(rows.find((r) => r.source === 'goszakupki').delivery_terms, /07\.12\.2026 по 11\.12\.2026/)
      assert.match(initialIce.delivery_terms, /07\.12\.2026 по 11\.12\.2026/)
      await pool.query(
        "UPDATE procurement_catalog SET status='Подача предложений', title='Old title', published='2026-11-26' WHERE source='icetrade'",
      )
      assert.equal(
        rows.find((r) => r.source === 'goszakupki').region,
        'г. Минск',
      )
      assert.equal(
        rows.find((r) => r.source === 'goszakupki').complaint,
        'Ожидают рассмотрения',
      )
      assert.ok(calls.some((u) => u.includes('created_from%5D=01.09.2026')))
      // Known goszakupki records are verified from the list without opening every card.
      // Its list window must extend back to the earliest tracked publication date.
      await pool.query(
        "UPDATE procurement_catalog SET published='2026-09-01' WHERE source='goszakupki'",
      )
      await pool.query(
        "UPDATE procurement_sync SET cursor=$1 WHERE source='goszakupki'",
        [
          JSON.stringify({
            from: '2026-12-01',
            facetFrom: '2026-09-01',
            path: 0,
            url: listingUrl('goszakupki', '2026-12-01'),
          }),
        ],
      )
      calls.length = 0
      await syncCatalog({
        fetchHtml,
        now: new Date('2026-12-01T10:10:00Z'),
        pause: async () => {},
      })
      assert.equal(
        calls.filter(
          (u) => u.includes('goszakupki.by/') && u.includes('/view/'),
        ).length,
        0,
      )
      assert.equal(
        calls.filter((u) => u.includes('icetrade.by/') && u.includes('/view/'))
          .length,
        0,
      )
      const updatedIce = (await pool.query(
        "SELECT title,status,published::text FROM procurement_catalog WHERE source='icetrade'",
      )).rows[0]
      assert.deepEqual(updatedIce, {
        title: initialIce.title, status: 'Подача предложений', published: '2026-11-26',
      })
      assert.ok(
        calls.some(
          (u) =>
            u.includes('goszakupki.by/tenders/posted') &&
            u.includes('created_from%5D=01.09.2026'),
        ),
      )
      assert.equal(
        (
          await pool.query(
            "SELECT published::text FROM procurement_catalog WHERE source='goszakupki'",
          )
        ).rows[0].published,
        '2026-09-01',
      )
      // Old goszakupki entries still update by card. Absence from the icetrade list does not change status.
      phase = 1
      calls.length = 0
      await syncCatalog({
        fetchHtml,
        now: new Date('2027-01-01T10:00:00Z'),
        pause: async () => {},
      })
      rows = (await pool.query('SELECT * FROM procurement_catalog')).rows
      assert.equal(rows.find((r) => r.source === 'goszakupki').status, 'Ожидание торгов')
      assert.equal(rows.find((r) => r.source === 'icetrade').status, 'Подача предложений')
      assert.equal(
        rows.find((r) => r.source === 'goszakupki').complaint,
        'Рассмотрены',
      )
      assert.equal(calls.filter((u) => u.includes('/view/')).length, 1)
      phase = 2
      await syncCatalog({
        fetchHtml,
        now: new Date('2027-01-01T10:10:00Z'),
        pause: async () => {},
      })
      rows = (await pool.query('SELECT * FROM procurement_catalog')).rows
      assert.ok(rows.find((r) => r.source === 'goszakupki').archived_at)
      assert.ok(rows.find((r) => r.source === 'icetrade').monitoring)
      calls.length = 0
      await syncCatalog({
        fetchHtml,
        now: new Date('2027-01-01T10:20:00Z'),
        pause: async () => {},
      })
      assert.equal(calls.filter((u) => u.includes('/view/')).length, 0)
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int AS n FROM procurement_events e JOIN procurement_catalog c ON c.id=e.tender_id WHERE e.kind='status_changed' AND c.source='goszakupki'",
          )
        ).rows[0].n,
        2,
      )
      await pool.query(
        "UPDATE procurement_sync SET initialized_at=NULL,cursor=NULL WHERE source='icetrade'",
      )
      await syncCatalog({
        fetchHtml: async (url) => {
          if (url.includes('icetrade.by/search/auctions'))
            throw new Error('simulated outage')
          return fetchHtml(url)
        },
        now: new Date('2027-01-01T10:30:00Z'),
        pause: async () => {},
      })
      let state = (
        await pool.query(
          "SELECT * FROM procurement_sync WHERE source='icetrade'",
        )
      ).rows[0]
      assert.equal(state.initialized_at, null)
      assert.ok(state.cursor)
      assert.match(state.last_error, /simulated outage/)
      await syncCatalog({
        fetchHtml,
        now: new Date('2027-01-01T10:40:00Z'),
        pause: async () => {},
      })
      state = (
        await pool.query(
          "SELECT * FROM procurement_sync WHERE source='icetrade'",
        )
      ).rows[0]
      assert.ok(state.initialized_at)
      assert.equal(state.cursor, null)
      // A denied listing stops that source before any pending card is fetched.
      await pool.query("UPDATE procurement_catalog SET monitoring=true,archived_at=NULL WHERE source='icetrade'")
      let deniedRequests = 0
      await syncCatalog({
        fetchHtml: async (url) => {
          if (new URL(url).hostname === 'icetrade.by') {
            deniedRequests++
            throw Object.assign(new Error('HTTP 403'), { code: 'SOURCE_HTTP_403' })
          }
          return fetchHtml(url)
        },
        now: new Date('2027-01-01T10:45:00Z'),
        pause: async () => {},
      })
      assert.equal(deniedRequests, 1)
      await pool.query("UPDATE procurement_catalog SET deadline=NULL WHERE source='icetrade'")
      await pool.query(`INSERT INTO procurement_telegram_outbox(notification_key,message,tender_id)
        VALUES ('ice-description-fixture','Test notification',$1)`, [initialIce.id])
      await syncCatalog({ fetchHtml, pause: async () => {} })
      const iceDescription = (await pool.query('SELECT description,description_checked_at FROM procurement_catalog WHERE id=$1', [initialIce.id])).rows[0]
      assert.match(iceDescription.description, /Услуга по предоставлению доступа/)
      assert.ok(iceDescription.description_checked_at)
      await pool.query("DELETE FROM procurement_telegram_outbox WHERE notification_key='ice-description-fixture'")
      await pool.query("UPDATE procurement_catalog SET monitoring=false,archived_at=now() WHERE source='icetrade'")
      await pool.query(
        'UPDATE procurement_control SET enabled=false,stop_requested=false',
      )
      assert.equal(
        await syncCatalog({
          respectControl: true,
          fetchHtml: async () => {
            throw new Error('Stopped parser must not fetch')
          },
        }),
        false,
      )
      await pool.query(
        'UPDATE procurement_control SET enabled=true,stop_requested=false',
      )
      await pool.query(
        "UPDATE procurement_sync SET initialized_at=NULL,cursor=NULL WHERE source='goszakupki'",
      )
      let entered!: () => void
      const fetching = new Promise<void>((resolve) => {
        entered = resolve
      })
      const slowFetch = async (
        _url: string,
        signal?: AbortSignal,
      ): Promise<string> => {
        entered()
        return new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(signal!.reason), {
            once: true,
          })
        })
      }
      const job = syncCatalog({
        respectControl: true,
        fetchHtml: slowFetch,
        pause: async () => {},
      })
      await fetching
      assert.equal((await getCatalogControl()).running, true)
      const stoppedAt = Date.now()
      await stopCatalog()
      await job
      assert.ok(
        Date.now() - stoppedAt < 1500,
        'Cancellation must abort the pending request immediately',
      )
      const control = await getCatalogControl()
      assert.equal(control.enabled, false)
      assert.equal(control.running, false)
      state = (
        await pool.query(
          "SELECT * FROM procurement_sync WHERE source='goszakupki'",
        )
      ).rows[0]
      assert.equal(state.stage, 'Остановлен')
      assert.equal(state.errors, 0)
      assert.ok(state.cursor)
      assert.equal(state.initialized_at, null)

      await pool.query(
        'UPDATE procurement_control SET enabled=true,stop_requested=false',
      )
      phase = 0
      const pacingStop = new AbortController()
      const requests: { host: string; time: number }[] = []
      const previousDelay = process.env.CATALOG_REQUEST_DELAY_MS
      process.env.CATALOG_REQUEST_DELAY_MS = '2500'
      try {
        await syncCatalog({
          respectControl: true,
          signal: pacingStop.signal,
          fetchHtml: async (url) => {
            requests.push({ host: new URL(url).hostname, time: performance.now() })
            if (requests.filter(({ host }) => host === 'goszakupki.by').length === 2) pacingStop.abort()
            return fetchHtml(url)
          },
        })
        const gosRequests = requests.filter(({ host }) => host === 'goszakupki.by')
        assert.equal(gosRequests.length, 2)
        assert.ok(gosRequests[1].time - gosRequests[0].time >= 3000)
        assert.equal(requests.filter(({ host }) => host === 'icetrade.by').length, 1)
      } finally {
        if (previousDelay === undefined) delete process.env.CATALOG_REQUEST_DELAY_MS
        else process.env.CATALOG_REQUEST_DELAY_MS = previousDelay
        await stopCatalog()
      }
    } finally {
      await pool.end()
    }
  },
)

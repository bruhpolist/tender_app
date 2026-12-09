import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { pool, initDb } from '../src/db'
import { initCatalogDb } from '../src/catalog/catalog.db'
import { saveListing, refreshTender } from '../src/catalog/catalog.service'
import { listingUrl, parseListing } from '../src/catalog/catalog.parser'

test(
  'database lifecycle: deduplication, history, errors and terminal archival',
  {
    skip:
      process.env.CATALOG_DB_TEST !== 'true' ||
      !process.env.DATABASE_URL?.includes('tender_catalog_test'),
  },
  async () => {
    await initDb()
    await initCatalogDb()
    const db = await pool.connect()
    let id = ''
    try {
      const html = readFileSync(
        `${__dirname}/fixtures/goszakupki-detail.html`,
        'utf8',
      )
      const listing = parseListing(
        readFileSync(`${__dirname}/fixtures/goszakupki-listing.html`, 'utf8'),
        'goszakupki',
        listingUrl('goszakupki', '2026-09-01'),
      ).items.find((i) => i.externalId === '3895140')!
      listing.externalId = 'test-' + Date.now()
      listing.number = 'test lifecycle'
      assert.equal(await saveListing(db, 'goszakupki', listing), true)
      assert.equal(await saveListing(db, 'goszakupki', listing), false)
      const terminalListing = {
        ...listing,
        externalId: listing.externalId + '-terminal',
        status: 'Признан несостоявшимся',
      }
      await saveListing(db, 'goszakupki', terminalListing)
      const terminal = (
        await db.query(
          'SELECT * FROM procurement_catalog WHERE external_id=$1',
          [terminalListing.externalId],
        )
      ).rows[0]
      assert.equal(terminal.monitoring, false)
      assert.ok(terminal.archived_at)
      assert.ok(terminal.last_checked_at)
      await db.query('DELETE FROM procurement_catalog WHERE id=$1', [
        terminal.id,
      ])
      let row = (
        await db.query(
          'SELECT * FROM procurement_catalog WHERE external_id=$1',
          [listing.externalId],
        )
      ).rows[0]
      id = row.id
      await refreshTender(db, row, html, listing)
      row = (
        await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])
      ).rows[0]
      const firstCheck = row.last_checked_at
      await assert.rejects(() =>
        refreshTender(db, row, '<html>Недоступно</html>'),
      )
      let after = (
        await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])
      ).rows[0]
      assert.equal(after.status, 'Подача предложений')
      assert.equal(after.monitoring, true)
      assert.ok(after.last_error)
      assert.equal(after.last_checked_at.getTime(), firstCheck.getTime())
      const waiting = html.replaceAll('Подача предложений', 'Ожидание торгов')
      await refreshTender(db, row, waiting)
      after = (
        await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])
      ).rows[0]
      assert.equal(after.status, 'Ожидание торгов')
      assert.equal(after.last_error, null)
      assert.equal(after.monitoring, true)
      await refreshTender(
        db,
        after,
        undefined,
        { ...listing, status: 'Отменен' },
        async () => {
          throw new Error('Terminal listing must not request the card')
        },
      )
      after = (
        await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])
      ).rows[0]
      assert.equal(after.monitoring, false)
      assert.ok(after.archived_at)
      await refreshTender(db, after, html)
      assert.equal(
        (
          await db.query('SELECT status FROM procurement_catalog WHERE id=$1', [
            id,
          ])
        ).rows[0].status,
        'Отменен',
      )
      const events = (
        await db.query(
          'SELECT * FROM procurement_events WHERE tender_id=$1 ORDER BY id',
          [id],
        )
      ).rows
      assert.equal(events.filter((e) => e.kind === 'discovered').length, 1)
      assert.deepEqual(
        events
          .filter((e) => e.kind === 'status_changed')
          .map((e) => [e.old_status, e.new_status]),
        [
          ['Подача предложений', 'Ожидание торгов'],
          ['Ожидание торгов', 'Отменен'],
        ],
      )
    } finally {
      if (id)
        await db.query('DELETE FROM procurement_catalog WHERE id=$1', [id])
      db.release()
      await pool.end()
    }
  },
)

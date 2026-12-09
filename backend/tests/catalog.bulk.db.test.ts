import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { pool, initDb } from '../src/db'
import { initCatalogDb, archiveTerminalCatalogRows } from '../src/catalog/catalog.db'
import {
  saveListing,
  refreshTender,
  refreshFromListing,
} from '../src/catalog/catalog.service'
import { parseListing, listingUrl } from '../src/catalog/catalog.parser'

test(
  'bulk list status update preserves history and archives a terminal result',
  { skip: !process.env.DATABASE_URL?.includes('tender_catalog_test') },
  async () => {
    await initDb()
    await initCatalogDb()
    const db = await pool.connect()
    let id = ''
    try {
      const item = parseListing(
        readFileSync(`${__dirname}/fixtures/goszakupki-listing.html`, 'utf8'),
        'goszakupki',
        listingUrl('goszakupki', '2026-09-01'),
      ).items.find((x) => x.externalId === '3895140')!
      item.externalId = 'bulk-' + Date.now()
      await saveListing(db, 'goszakupki', item)
      let row = (
        await db.query(
          'SELECT * FROM procurement_catalog WHERE external_id=$1',
          [item.externalId],
        )
      ).rows[0]
      id = row.id
      await refreshTender(
        db,
        row,
        readFileSync(`${__dirname}/fixtures/goszakupki-detail.html`, 'utf8'),
        item,
      )
      row = (
        await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])
      ).rows[0]
      const before = row
      assert.equal(
        await refreshFromListing(db, row, {
          ...item,
          status: 'Ожидание торгов',
          price: 12345,
          deadline: '2026-12-10',
        }),
        true,
      )
      row = (
        await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])
      ).rows[0]
      const latest = (await db.query(
        'SELECT payload FROM procurement_events WHERE tender_id=$1 ORDER BY id DESC LIMIT 1', [id],
      )).rows[0].payload
      assert.deepEqual(latest.changes.find((change: { field: string }) => change.field === 'price'), {
        field: 'price', before: before.price === null ? null : Number(before.price), after: 12345,
      })
      assert.ok(latest.changes.some((change: { field: string; after: unknown }) => change.field === 'deadline' && change.after === '2026-12-10'))
      const eventCount = async () => (await db.query(
        'SELECT count(*)::int AS n FROM procurement_events WHERE tender_id=$1', [id],
      )).rows[0].n
      const beforeCheck = await eventCount()
      await db.query('UPDATE procurement_catalog SET last_attempt_at=now(),title=title WHERE id=$1', [id])
      assert.equal(await eventCount(), beforeCheck)
      await db.query("UPDATE procurement_catalog SET region='Брестская область' WHERE id=$1", [id])
      assert.deepEqual((await db.query(
        'SELECT payload FROM procurement_events WHERE tender_id=$1 ORDER BY id DESC LIMIT 1', [id],
      )).rows[0].payload.changes, [{ field: 'region', before: row.region, after: 'Брестская область' }])
      await db.query("UPDATE procurement_catalog SET status='Завершен' WHERE id=$1", [id])
      assert.equal(await archiveTerminalCatalogRows(), 1)
      assert.equal(await archiveTerminalCatalogRows(), 0)
      const archived = (await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])).rows[0]
      assert.equal(archived.monitoring, false)
      assert.ok(archived.archived_at)
      assert.equal(await refreshTender(db, { ...archived, last_checked_at: null }), false)
      assert.equal((await db.query("SELECT count(*)::int AS n FROM procurement_events WHERE tender_id=$1 AND kind='archived'", [id])).rows[0].n, 1)
      await db.query("UPDATE procurement_catalog SET status='Ожидание торгов',monitoring=true,archived_at=NULL WHERE id=$1", [id])
      assert.equal(row.status, 'Ожидание торгов')
      assert.equal(Number(row.price), 12345)
      assert.equal(row.monitoring, true)
      assert.deepEqual(row.lot_statuses, [])
      assert.equal(
        await refreshFromListing(db, row, {
          ...item,
          status: 'Завершен',
        }),
        true,
      )
      row = (
        await db.query('SELECT * FROM procurement_catalog WHERE id=$1', [id])
      ).rows[0]
      assert.equal(row.monitoring, false)
      assert.ok(row.archived_at)
      assert.equal(await refreshFromListing(db, row, item), false)
      const events = (
        await db.query(
          "SELECT old_status,new_status FROM procurement_events WHERE tender_id=$1 AND kind='status_changed' ORDER BY id",
          [id],
        )
      ).rows
      assert.deepEqual(events, [
        { old_status: 'Подача предложений', new_status: 'Ожидание торгов' },
        { old_status: 'Ожидание торгов', new_status: 'Завершен' },
        { old_status: 'Завершен', new_status: 'Ожидание торгов' },
        { old_status: 'Ожидание торгов', new_status: 'Завершен' },
      ])
    } finally {
      if (id)
        await db.query('DELETE FROM procurement_catalog WHERE id=$1', [id])
      db.release()
      await pool.end()
    }
  },
)

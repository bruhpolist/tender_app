import { setTimeout as sleep } from 'node:timers/promises'
import { browserStatus, fetchBrowserHtml } from './browser-bridge'
import { assertTenderPage } from '../tenders/source-response'
import type { PoolClient } from 'pg'
import { pool } from '../db'
import { fetchTenderHtml } from '../tenders/tender-import.service'
import {
  discoveryFrom,
  isTerminal,
  listingUrl,
  parseDetails,
  parseIcetradeCardFields,
  parseListing,
  type Source,
  type Listing,
} from './catalog.parser'

export function catalogTransport(): 'firefox' | 'http' {
  const value = process.env.CATALOG_TRANSPORT ?? 'firefox'
  if (!['firefox', 'http'].includes(value)) throw new Error('Неизвестный CATALOG_TRANSPORT')
  return value as 'firefox' | 'http'
}
const INTERVAL = 20 * 60 * 1000
const MIN_REQUEST_DELAY_MS = 3000
const nextRequestAt: Record<Source, number> = { goszakupki: 0, icetrade: 0 }

function catalogRequestDelay(source: Source) {
  if (source === 'icetrade') return 20_000
  const configured = Number(process.env.CATALOG_REQUEST_DELAY_MS)
  return Number.isFinite(configured)
    ? Math.max(MIN_REQUEST_DELAY_MS, configured)
    : MIN_REQUEST_DELAY_MS
}
let running = false
let activeAbort: AbortController | null = null
const cancelled = () =>
  new DOMException('Парсер остановлен пользователем', 'AbortError')
const isCancelled = (error: unknown) =>
  error instanceof Error && error.name === 'AbortError'
export function abortCatalogOnShutdown() {
  activeAbort?.abort(cancelled())
}
export async function getCatalogControl() {
  const result = await pool.query(`SELECT enabled,stop_requested,updated_at,
    EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=0 AND objid=72610423 AND granted
      AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS running
    FROM procurement_control WHERE id=true`)
  return {
    ...result.rows[0],
    transport: catalogTransport(),
    browser: await browserStatus(),
  } as {
    enabled: boolean
    stop_requested: boolean
    running: boolean
    updated_at: Date
    transport: 'firefox' | 'http'
    browser: Awaited<ReturnType<typeof browserStatus>>
  }
}
export async function startCatalog() {
  const state = await getCatalogControl()
  if (state.running && state.stop_requested)
    throw Object.assign(new Error('Дождитесь остановки текущего обхода'), {
      statusCode: 409,
    })
  if (state.transport === 'firefox' && !state.browser.connected)
    throw Object.assign(
      new Error('Сначала подключите расширение Firefox в каталоге.'),
      { statusCode: 503 },
    )
  await pool.query(
    'UPDATE procurement_control SET enabled=true,stop_requested=false,updated_at=now() WHERE id=true',
  )
  void syncCatalog({ respectControl: true }).catch((error) =>
    console.error('Catalog synchronization failed:', error.message),
  )
  return getCatalogControl()
}
export async function stopCatalog() {
  await pool.query(
    'UPDATE procurement_control SET enabled=false,stop_requested=true,updated_at=now() WHERE id=true',
  )
  activeAbort?.abort(cancelled())
  return getCatalogControl()
}
export async function saveListing(
  db: PoolClient,
  source: Source,
  item: Listing,
) {
  const r = await db.query(
    `WITH inserted AS (
      INSERT INTO procurement_catalog(source,external_id,url,number,title,customer,price,currency,deadline,status,procedure,funding,monitoring,archived_at,last_checked_at,ai_next_attempt_at,ai_notify)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOT $13::boolean,CASE WHEN $13 THEN now() END,CASE WHEN $13 THEN now() END,now(),NOT $13::boolean)
      ON CONFLICT(source,external_id) DO NOTHING RETURNING id,status,number,title
    ) INSERT INTO procurement_events(tender_id,kind,new_status,payload)
      SELECT id,'discovered',status,jsonb_build_object('number',number,'title',title) FROM inserted RETURNING tender_id`,
    [
      source,
      item.externalId,
      item.url,
      item.number,
      item.title,
      item.customer,
      item.price,
      item.currency,
      item.deadline,
      item.status ?? 'Статус уточняется',
      item.procedure,
      item.funding,
      isTerminal(item.status ?? ''),
    ],
  )
  return Boolean(r.rowCount)
}
async function refreshIcetradeListing(db: PoolClient, item: Listing) {
  // The list exposes card summary fields but no publication date or status.
  await db.query(
    `UPDATE procurement_catalog
      SET url=$2,number=$3,title=$4,customer=$5,price=$6,currency=$7,
        deadline=COALESCE($8,deadline)
      WHERE source='icetrade' AND external_id=$1 AND
        (url,number,title,customer,price,currency,deadline) IS DISTINCT FROM
        ($2::text,$3::text,$4::text,$5::text,$6::numeric,$7::text,COALESCE($8::date,deadline))`,
    [
      item.externalId, item.url, item.number, item.title, item.customer,
      item.price, item.currency, item.deadline,
    ],
  )
}

// A goszakupki listing carries the authoritative overall status and current list fields.
// Keep separate card requests for first hydration, mixed lots, and records missing from the list.
export async function refreshFromListing(
  db: PoolClient,
  row: Record<string, any>,
  item: Listing,
) {
  if (!item.status) throw new Error('В выдаче не указан статус закупки')
  await db.query('BEGIN')
  try {
    const current = (
      await db.query(
        'SELECT * FROM procurement_catalog WHERE id=$1 FOR UPDATE',
        [row.id],
      )
    ).rows[0]
    if (!current.monitoring) {
      await db.query('COMMIT')
      return false
    }
    const statusChanged = current.status !== item.status
    const terminal = isTerminal(item.status)
    await db.query(
      `UPDATE procurement_catalog SET status=$2,title=$3,customer=$4,price=$5,currency=$6,
      deadline=COALESCE($7,deadline),procedure=COALESCE($8,procedure),funding=COALESCE(funding,$9),
      monitoring=NOT $10::boolean,archived_at=CASE WHEN $10 THEN now() ELSE archived_at END,
      lot_statuses=CASE WHEN $11 THEN '[]'::jsonb ELSE lot_statuses END,
      last_checked_at=now(),last_attempt_at=now(),last_error=NULL WHERE id=$1`,
      [
        row.id,
        item.status,
        item.title,
        item.customer,
        item.price,
        item.currency,
        item.deadline,
        item.procedure,
        item.funding,
        terminal,
        statusChanged,
      ],
    )
    await db.query('COMMIT')
    return statusChanged
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  }
}
export async function refreshTender(
  db: PoolClient,
  row: Record<string, any>,
  html?: string,
  listing?: Listing,
  fetchHtml = fetchTenderHtml,
) {
  if (!row.monitoring) return false
  await db.query(
    'UPDATE procurement_catalog SET last_attempt_at=now() WHERE id=$1',
    [row.id],
  )
  try {
    if (listing?.status && isTerminal(listing.status)) {
      await db.query('BEGIN')
      const current = (
        await db.query(
          'SELECT * FROM procurement_catalog WHERE id=$1 FOR UPDATE',
          [row.id],
        )
      ).rows[0]
      if (!current.monitoring) {
        await db.query('COMMIT')
        return false
      }
      await db.query(
        `UPDATE procurement_catalog SET status=$2,monitoring=false,archived_at=now(),last_checked_at=now(),last_error=NULL,title=$3,customer=$4,deadline=COALESCE($5,deadline),price=$6,currency=$7 WHERE id=$1`,
        [
          row.id,
          listing.status,
          listing.title,
          listing.customer,
          listing.deadline,
          listing.price,
          listing.currency,
        ],
      )
      await db.query('COMMIT')
      return true
    }
    const detail = parseDetails(html ?? (await fetchHtml(row.url)), row.source)
    if (!detail.industry.includes('Информационные технологии'))
      throw new Error(
        'В карточке не подтверждена отрасль «Информационные технологии»',
      )
    const allLotsTerminal =
      detail.lotStatuses.length > 0 && detail.lotStatuses.every(isTerminal)
    const status = allLotsTerminal
      ? detail.status
      : listing?.status || detail.status
    const archived = isTerminal(status) || allLotsTerminal
    await db.query('BEGIN')
    const locked = await db.query(
      'SELECT * FROM procurement_catalog WHERE id=$1 FOR UPDATE',
      [row.id],
    )
    const old = locked.rows[0]
    if (!old.monitoring && old.last_checked_at) {
      await db.query('COMMIT')
      return false
    }
    const changed = old.status !== status
    await db.query(
      `UPDATE procurement_catalog SET status=$2,lot_statuses=$3,published=COALESCE($4,published),deadline=COALESCE($5,deadline),region=COALESCE(region,$6),funding=COALESCE(funding,$7),complaint=COALESCE($8,complaint),procedure=COALESCE($9,procedure),industry=$10,linked_url=COALESCE($11,linked_url),monitoring=$12,archived_at=CASE WHEN $12 THEN NULL ELSE COALESCE(archived_at,now()) END,last_checked_at=now(),last_error=NULL,title=COALESCE($13,title),customer=COALESCE($14,customer),price=CASE WHEN $15 THEN $16 ELSE price END,currency=COALESCE($17,currency),description=COALESCE($18,description),description_checked_at=now(),
       delivery_terms=COALESCE($19,delivery_terms),delivery_terms_checked_at=now(),
       ai_next_attempt_at=CASE WHEN ai_next_attempt_at IS NULL AND ai_assessment IS NOT NULL
         AND (($18::text IS NOT NULL AND description IS DISTINCT FROM $18)
           OR ($19::text IS NOT NULL AND delivery_terms IS DISTINCT FROM $19))
         THEN now() ELSE ai_next_attempt_at END WHERE id=$1`,
      [
        row.id,
        status,
        JSON.stringify(detail.lotStatuses),
        detail.published,
        detail.deadline,
        detail.region,
        detail.funding ?? listing?.funding,
        detail.complaint,
        listing?.procedure ?? detail.procedure,
        detail.industry,
        detail.linkedUrl,
        !archived,
        listing?.title,
        listing?.customer,
        Boolean(listing),
        listing?.price,
        listing?.currency,
        detail.description,
        detail.deliveryTerms,
      ],
    )
    await db.query('COMMIT')
    return changed
  } catch (error) {
    await db.query('ROLLBACK')
    if (isCancelled(error)) throw error
    await db.query('UPDATE procurement_catalog SET last_error=$2 WHERE id=$1', [
      row.id,
      error instanceof Error ? error.message : 'Ошибка загрузки',
    ])
    throw error
  }
}
// One dedicated PostgreSQL session owns the lock for the entire run, including across API replicas.
export async function syncCatalog(
  options: {
    fetchHtml?: typeof fetchTenderHtml
    now?: Date
    pause?: () => Promise<unknown>
    respectControl?: boolean
    signal?: AbortSignal
  } = {},
) {
  const fetchHtml =
    options.fetchHtml ??
    (options.respectControl
      ? catalogTransport() === 'firefox' ? fetchBrowserHtml : fetchTenderHtml
      : fetchTenderHtml)
  if (options.respectControl && !(await getCatalogControl()).enabled)
    return false
  const abort = new AbortController()
  const signal = options.signal
    ? AbortSignal.any([abort.signal, options.signal])
    : abort.signal
  if (running) return false
  running = true
  let db: PoolClient
  try {
    db = await pool.connect()
  } catch (error) {
    running = false
    throw error
  }
  let locked = false
  let poll: ReturnType<typeof setInterval> | undefined
  try {
    locked = (await db.query('SELECT pg_try_advisory_lock(72610423) AS locked'))
      .rows[0].locked
    if (!locked) return false
    activeAbort = abort
    if (options.respectControl) {
      const check = async () => {
        const control = await getCatalogControl()
        if (!control.enabled || control.stop_requested) abort.abort(cancelled())
      }
      await check()
      let checking = false
      poll = setInterval(() => {
        if (checking) return
        checking = true
        void check()
          .catch(() =>
            abort.abort(
              new DOMException(
                'Не удалось проверить управление парсером',
                'AbortError',
              ),
            ),
          )
          .finally(() => {
            checking = false
          })
      }, 500)
      poll.unref()
    }
    const runSource = async (source: Source) => {
      if (signal.aborted) return
      const db = await pool.connect()
      try {
        const state = (
          await db.query('SELECT * FROM procurement_sync WHERE source=$1', [
            source,
          ])
        ).rows[0]
        await db.query(
          "UPDATE procurement_sync SET started_at=now(),finished_at=NULL,last_error=NULL,stage='Поиск закупок',pages=0,checked=0,scanned=0,discovered=0,changed=0,errors=0 WHERE source=$1",
          [source],
        )
        const seen = new Set<string>()
        const pendingListings = new Map<string, Listing>()
        let consecutiveNetworkErrors = 0
        let circuitOpen = false
        const fetchSource = async (url: string) => {
          signal.throwIfAborted()
          if (circuitOpen)
            throw new Error(
              'Источник временно недоступен. Повтор в следующем цикле.',
            )
          if (options.pause) {
            await options.pause()
          } else {
            const remaining = nextRequestAt[source] - performance.now()
            if (remaining > 0) await sleep(Math.ceil(remaining), undefined, { signal })
          }
          signal.throwIfAborted()
          try {
            const html = await fetchHtml(url, signal)
            assertTenderPage(html)
            consecutiveNetworkErrors = 0
            return html
          } catch (error) {
            signal.throwIfAborted()
            const detail = error as Error & {
              code?: string
              page?: unknown
              diagnostics?: { response?: unknown }
            }
            console.warn(
              '[catalog:request-failed]',
              JSON.stringify({
                source,
                path: new URL(url).pathname,
                code: detail.code,
                message: detail.message,
                page: detail.page,
                response: detail.diagnostics?.response,
              }),
            )
            if (
              detail.code?.startsWith('SOURCE_') ||
              detail.code?.startsWith('FIREFOX_')
            )
              circuitOpen = true
            consecutiveNetworkErrors++
            if (consecutiveNetworkErrors >= 3) circuitOpen = true
            throw error
          } finally {
            if (!options.pause)
              nextRequestAt[source] = performance.now() + catalogRequestDelay(source)
          }
        }
        let sourceFailed = false
        let errors = 0
        let cardsProcessed = false
        const processPendingCards = async () => {
          cardsProcessed = true
          // Old active tenders remain in this queue even after their publication month ends.
          await db.query(
            "UPDATE procurement_sync SET stage='Проверка отслеживаемых закупок' WHERE source=$1",
            [source],
          )
          const pending = await db.query(
            `SELECT c.* FROM procurement_catalog c WHERE source=$1 AND monitoring=true
             ORDER BY (c.ai_next_attempt_at IS NOT NULL AND c.delivery_terms_checked_at IS NULL) DESC,
               (last_checked_at IS NULL) DESC,last_attempt_at ASC NULLS FIRST,first_seen_at,id`,
            [source],
          )
          for (const row of pending.rows) {
            if (signal.aborted) break
            if (circuitOpen) {
              sourceFailed = true
              break
            }
            if (seen.has(row.id)) continue
            try {
              const changed = await refreshTender(
                db,
                row,
                undefined,
                pendingListings.get(row.id),
                fetchSource,
              )
              if (changed)
                await db.query(
                  'UPDATE procurement_sync SET changed=changed+1 WHERE source=$1',
                  [source],
                )
              await db.query(
                'UPDATE procurement_sync SET checked=checked+1 WHERE source=$1',
                [source],
              )
            } catch (error) {
              if (signal.aborted || isCancelled(error)) break
              errors++
              await db.query(
                'UPDATE procurement_sync SET errors=errors+1 WHERE source=$1',
                [source],
              )
            }
          }
        }
        try {
          const initial = !state.initialized_at
          let from = state.cursor?.from ?? discoveryFrom(initial, options.now)
          const earliest = (
            await db.query(
              'SELECT min(published)::text AS day FROM procurement_catalog WHERE source=$1 AND monitoring',
              [source],
            )
          ).rows[0].day
          // Scan the whole publication window of tracked goszakupki records in bulk.
          let resumeCursor = state.cursor
          if (source === 'icetrade' && resumeCursor) {
            // A cursor from the old page size would skip rows at the new page size.
            const resumeUrl = resumeCursor.url ? new URL(resumeCursor.url) : null
            if (resumeUrl?.pathname !== '/search/auctions' || resumeUrl.searchParams.get('onPage') !== '100')
              resumeCursor = null
          }
          if (source === 'goszakupki' && earliest && earliest < from) {
            from = earliest
            // A saved month-only cursor belongs to the old per-card scan strategy.
            // Restart that list in the wider window; upserts keep this idempotent.
            resumeCursor = null
          }
          const facetFrom =
            resumeCursor?.facetFrom ??
            (earliest && earliest < from ? earliest : from)
          const regions = [
            'Брестская область',
            'Витебская область',
            'Гомельская область',
            'Гродненская область',
            'Минская область',
            'Могилевская область',
            'г. Минск',
          ]
          const paths: Array<{
            param?: string
            value?: string
            field?: string
            label?: string
          }> =
            source === 'icetrade'
              ? [{}]
              : [
                  {},
                  ...regions.map((label, i) => ({
                    param: 'region',
                    value: String(i + 1),
                    field: 'region',
                    label,
                  })),
                  {
                    param: 'appeal',
                    value: '4',
                    field: 'complaint',
                    label: 'Рассмотрены',
                  },
                  {
                    param: 'appeal',
                    value: '2',
                    field: 'complaint',
                    label: 'Ожидают рассмотрения',
                  },
                  {
                    param: 'funds',
                    value: '1',
                    field: 'funding',
                    label: 'Государственные закупки',
                  },
                  {
                    param: 'funds',
                    value: '2',
                    field: 'funding',
                    label: 'Закупки за собственные средства',
                  },
                ]
          const pathUrl = (index: number) => {
            const spec = paths[index]
            const u = new URL(
              listingUrl(source, spec.field ? facetFrom : from),
            )
            if (spec.param)
              u.searchParams.set(`TendersSearch[${spec.param}][]`, spec.value!)
            return u.toString()
          }
          for (let path = resumeCursor?.path ?? 0; path < paths.length; path++) {
            let url: string | null =
              path === resumeCursor?.path ? resumeCursor.url : pathUrl(path)
            const visited = new Set<string>()
            signal.throwIfAborted()
            const facet = paths[path]
            await db.query(
              'UPDATE procurement_sync SET stage=$2 WHERE source=$1',
              [
                source,
                facet.field
                  ? 'Уточнение фильтров: ' +
                    (
                      {
                        region: 'регионы',
                        complaint: 'жалобы',
                        funding: 'финансирование',
                      } as Record<string, string>
                    )[facet.field]
                  : 'Поиск закупок',
              ],
            )
            const firstOfField =
              facet.field && paths[path - 1]?.field !== facet.field
            const firstPage = !new URL(url!).searchParams.has('page')
            if (firstOfField && firstPage)
              await db.query(
                'DELETE FROM procurement_facet_matches WHERE source=$1 AND field=$2',
                [source, facet.field],
              )
            while (url) {
              signal.throwIfAborted()
              if (visited.has(url))
                throw new Error('Повтор страницы выдачи: обход остановлен')
              visited.add(url)
              await db.query(
                'UPDATE procurement_sync SET cursor=$2 WHERE source=$1',
                [source, JSON.stringify({ from, facetFrom, path, url })],
              )
              const page = parseListing(await fetchSource(url), source, url)
              await db.query(
                'UPDATE procurement_sync SET pages=pages+1 WHERE source=$1',
                [source],
              )
              for (const item of page.items) {
                signal.throwIfAborted()
                if (circuitOpen)
                  throw new Error(
                    'Источник временно недоступен. Повтор в следующем цикле.',
                  )
                if (paths[path].field) {
                  const facet = paths[path]
                  await db.query(
                    `INSERT INTO procurement_facet_matches(source,field,external_id,value) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
                    [source, facet.field, item.externalId, facet.label],
                  )
                  continue
                }
                const discovered = await saveListing(db, source, item)
                await db.query(
                  'UPDATE procurement_sync SET scanned=scanned+1,discovered=discovered+$2 WHERE source=$1',
                  [source, discovered ? 1 : 0],
                )
                if (source === 'icetrade') {
                  if (!discovered) await refreshIcetradeListing(db, item)
                  continue
                }
                const row = (
                  await db.query(
                    'SELECT * FROM procurement_catalog WHERE source=$1 AND external_id=$2',
                    [source, item.externalId],
                  )
                ).rows[0]
                if ((!row.monitoring) || seen.has(row.id))
                  continue
                const useListing =
                  item.status &&
                  (isTerminal(item.status) ||
                    (!discovered && row.last_checked_at && row.published &&
                      (row.delivery_terms_checked_at || !(row.ai_next_attempt_at || row.ai_assessment)) &&
                      row.industry && !/различен.*лот/i.test(item.status)))
                if (!useListing) {
                  pendingListings.set(row.id, item)
                  continue
                }
                seen.add(row.id)
                try {
                  const changed = await refreshFromListing(db, row, item)
                  if (changed)
                    await db.query(
                      'UPDATE procurement_sync SET changed=changed+1 WHERE source=$1',
                      [source],
                    )
                  await db.query(
                    'UPDATE procurement_sync SET checked=checked+1 WHERE source=$1',
                    [source],
                  )
                } catch (error) {
                  if (isCancelled(error)) throw error
                  errors++
                  await db.query(
                    'UPDATE procurement_sync SET errors=errors+1 WHERE source=$1',
                    [source],
                  )
                }
              }
              url = page.nextUrl
            }
            if (source === 'goszakupki' && path === 0)
              await processPendingCards()
            if (facet.field && paths[path + 1]?.field !== facet.field) {
              // Publish a categorical snapshot only after ALL its pages/values succeeded.
              // Thus a resolved complaint disappears from "waiting" and a failed scan cannot erase data.
              const column = facet.field // internal fixed allowlist
              await db.query(
                `UPDATE procurement_catalog c SET ${column}=(SELECT string_agg(DISTINCT value, '; ' ORDER BY value) FROM procurement_facet_matches m WHERE m.source=c.source AND m.external_id=c.external_id AND m.field=$2) WHERE c.source=$1 AND (c.published >= $3::date OR c.published IS NULL)`,
                [source, column, facetFrom],
              )
            }
            // Persist next path so an interrupted backfill resumes without starting over.
            await db.query(
              'UPDATE procurement_sync SET cursor=$2 WHERE source=$1',
              [
                source,
                JSON.stringify({
                  from,
                  facetFrom,
                  path: path + 1,
                  url: paths[path + 1] !== undefined ? pathUrl(path + 1) : null,
                }),
              ],
            )
          }
          signal.throwIfAborted()
          await db.query(
            'UPDATE procurement_sync SET initialized_at=COALESCE(initialized_at,now()),cursor=NULL WHERE source=$1',
            [source],
          )
        } catch (error) {
          if (signal.aborted || isCancelled(error)) {
            await db.query(
              "UPDATE procurement_sync SET finished_at=now(),stage='Остановлен' WHERE source=$1",
              [source],
            )
            return
          }
          sourceFailed = true
          const detail = error as Error & { code?: string; page?: unknown }
          console.warn(
            '[catalog:scan-failed]',
            JSON.stringify({
              source,
              code: detail.code,
              message: detail.message,
              page: detail.page,
            }),
          )
          await db.query(
            'UPDATE procurement_sync SET last_error=$2,errors=errors+1 WHERE source=$1',
            [source, error instanceof Error ? error.message : 'Ошибка выдачи'],
          )
        }
        if (source === 'goszakupki' && !cardsProcessed) await processPendingCards()
        if (source === 'icetrade' && !signal.aborted && !circuitOpen) {
          const pending = await db.query<{ id: string; url: string }>(
            `SELECT c.id,c.url FROM procurement_catalog c
             WHERE c.source='icetrade' AND c.delivery_terms_checked_at IS NULL
               AND (c.ai_next_attempt_at IS NOT NULL OR (c.monitoring AND c.ai_assessment IS NOT NULL))
             ORDER BY c.ai_requested_at DESC NULLS LAST,c.first_seen_at DESC`,
          )
          for (const { id, url } of pending.rows) {
            if (signal.aborted || circuitOpen) break
            try {
              const { description, deliveryTerms } = parseIcetradeCardFields(await fetchSource(url))
              await db.query(`UPDATE procurement_catalog SET description=COALESCE($2,description),description_checked_at=now(),
                delivery_terms=COALESCE($3,delivery_terms),delivery_terms_checked_at=now(),
                ai_next_attempt_at=CASE WHEN ai_next_attempt_at IS NULL AND ai_assessment IS NOT NULL
                  AND (($2::text IS NOT NULL AND description IS DISTINCT FROM $2)
                    OR ($3::text IS NOT NULL AND delivery_terms IS DISTINCT FROM $3))
                  THEN now() ELSE ai_next_attempt_at END
                WHERE id=$1`,
                [id, description, deliveryTerms])
            } catch (error) {
              if (signal.aborted || isCancelled(error)) break
              errors++
              await db.query(
                'UPDATE procurement_sync SET errors=errors+1 WHERE source=$1',
                [source],
              )
            }
          }
        }
        if (signal.aborted) {
          await db.query(
            "UPDATE procurement_sync SET finished_at=now(),stage='Остановлен' WHERE source=$1",
            [source],
          )
          return
        }
        await db.query(
          `UPDATE procurement_sync SET finished_at=now(),stage=CASE WHEN $2 THEN 'Завершён с ошибкой' ELSE 'Обход завершён' END,last_success_at=CASE WHEN $2 THEN last_success_at ELSE now() END,last_error=COALESCE(last_error,$3) WHERE source=$1`,
          [
            source,
            sourceFailed || errors > 0,
            errors
              ? `Не удалось обновить карточки: ${errors}. Повтор в следующем цикле.`
              : null,
          ],
        )
      } finally { db.release() }
    }
    const sources: Source[] = ['goszakupki', 'icetrade']
    const results = await Promise.allSettled(sources.map(runSource))
    const failed = results.find((result) => result.status === 'rejected')
    if (failed?.status === 'rejected') throw failed.reason
    return true
  } finally {
    if (poll) clearInterval(poll)
    if (activeAbort === abort) activeAbort = null
    try {
      if (locked) await db.query('SELECT pg_advisory_unlock(72610423)')
    } finally {
      db.release()
      running = false
    }
  }
}
export function startCatalogScheduler() {
  if (process.env.CATALOG_SYNC_ENABLED === 'false') return
  const tick = () => {
    void syncCatalog({ respectControl: true }).catch((e) =>
      console.error('Catalog synchronization failed:', e.message),
    )
  }
  tick()
  setInterval(tick, INTERVAL).unref()
}

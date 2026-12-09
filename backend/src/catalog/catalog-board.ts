import { pool } from '../db'
import { createTenderChecklist } from '../tenders/tender-import.service'

function tenderUrlKey(column: string) {
  return `rtrim(split_part(split_part(${column},'?',1),'#',1),'/')`
}

// Accept entries previously imported by URL and linked records from the other marketplace.
export const boardTenderId = `(
  SELECT t.id FROM tenders t
  LEFT JOIN procurement_catalog imported ON imported.id=t.catalog_id
  WHERE t.catalog_id=c.id OR (
    t.tender_url<>'' AND ${tenderUrlKey('t.tender_url')} IN (
      ${tenderUrlKey('c.url')}, ${tenderUrlKey('c.linked_url')}
    )
  ) OR ${tenderUrlKey('imported.linked_url')}=${tenderUrlKey('c.url')}
  ORDER BY (t.catalog_id=c.id) DESC NULLS LAST,t.created_at,t.id
  LIMIT 1
)`

export async function importCatalogTender(id: string) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    // Serialize catalog imports, including linked records that share no catalog ID.
    await db.query('SELECT pg_advisory_xact_lock(72610424)')
    const { rows: [entry] } = await db.query<{ board_tender_id: string | null }>(`
      SELECT ${boardTenderId} AS board_tender_id FROM procurement_catalog c WHERE c.id=$1
    `, [id])
    let result = null
    if (entry?.board_tender_id) {
      result = { boardTenderId: entry.board_tender_id, created: false }
    } else if (entry) {
      const { rows: [created] } = await db.query<{ id: string }>(`
        INSERT INTO tenders (
          catalog_id,customer,title,deadline,declared_price,our_price,documents,tender_url,tender_source,
          description,implementation_deadline,checklist,position
        )
        SELECT c.id,c.title,COALESCE(NULLIF(c.customer,''),'Заказчик не указан'),c.deadline,
          COALESCE(b.amount_byn,0),0,'',c.url,c.source,
          concat_ws(E'\\n\\n',NULLIF(c.description,''),
            CASE WHEN c.number<>'' THEN 'Номер закупки: ' || c.number END,
            CASE WHEN c.price IS NOT NULL AND b.amount_byn IS NULL
              THEN 'Стоимость на площадке: ' || c.price::text || ' ' || COALESCE(NULLIF(c.currency,''),'(валюта не указана)') END),
          COALESCE(c.delivery_terms,''),$2::jsonb,
          (SELECT COALESCE(MAX(position),0)+1 FROM tenders WHERE status='active')
        FROM procurement_catalog c
        CROSS JOIN LATERAL (
          SELECT CASE WHEN upper(c.currency)='BYN' AND c.price BETWEEN 0 AND 999999999999.99
            THEN c.price END AS amount_byn
        ) b WHERE c.id=$1
        RETURNING id
      `, [id, JSON.stringify(createTenderChecklist())])
      if (created) result = { boardTenderId: created.id, created: true }
    }
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

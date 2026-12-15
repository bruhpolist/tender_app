import { config } from '../config'
import { pool } from '../db'
import {
  analyzeCatalogTender, CloudAssessmentUnavailable, formatCatalogAssessment,
  hasCatalogCloudAdvisor, supplyOnlyAssessment, type AdvisorTender, type CatalogAssessment,
} from './catalog-advisor'
import { listingNotification } from './catalog-telegram'

export async function reconcileSupplyOnlyApprovals() {
  const { rows } = await pool.query<{ id: string; title: string; description: string | null }>(`
    SELECT id,title,description FROM procurement_catalog WHERE ai_assessment->>'verdict'='review'
  `)
  const exclusions = rows.flatMap((card) => {
    const assessment = supplyOnlyAssessment(card)
    return assessment ? [{ ...card, assessment }] : []
  })
  if (!exclusions.length) return 0
  const updated = await pool.query(`
    UPDATE procurement_catalog c SET ai_assessment=e.assessment,ai_assessed_at=now()
    FROM jsonb_to_recordset($1::jsonb) AS e(id uuid,title text,description text,assessment jsonb)
    WHERE c.id=e.id AND c.title=e.title AND c.description IS NOT DISTINCT FROM e.description
      AND c.ai_assessment->>'verdict'='review'
  `, [JSON.stringify(exclusions)])
  return updated.rowCount ?? 0
}

export async function queueCatalogAssessment(id: string) {
  await pool.query(`
    UPDATE procurement_catalog
    SET ai_requested_at=now(),ai_next_attempt_at=now(),ai_claim=NULL,ai_error=NULL
    WHERE id=$1 AND (ai_claim IS NULL OR ai_next_attempt_at<=now())
  `, [id])
}

export async function processCatalogAssessment(analyze = analyzeCatalogTender) {
  const { rows: [job] } = await pool.query<{
    id: string
    ai_claim: string
    ai_notify: boolean
    tender: AdvisorTender
  }>(`
    WITH next AS (
      SELECT id FROM procurement_catalog
      WHERE ai_next_attempt_at<=now() AND (
        ai_requested_at IS NOT NULL OR delivery_terms_checked_at IS NOT NULL
        OR first_seen_at<=now()-interval '5 minutes'
      )
      ORDER BY ai_requested_at DESC NULLS LAST,ai_next_attempt_at,id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE procurement_catalog c SET ai_claim=gen_random_uuid(),
      ai_next_attempt_at=now()+interval '4 minutes',ai_error=NULL
    FROM next WHERE c.id=next.id
    RETURNING c.id,c.ai_claim,c.ai_notify,jsonb_build_object(
      'source',c.source,'number',c.number,'url',c.url,'linked_url',c.linked_url,
      'title',c.title,'customer',c.customer,'description',c.description,'deliveryTerms',c.delivery_terms,
      'price',c.price::text,'currency',c.currency,'published',c.published::text,
      'deadline',c.deadline::text,'status',c.status,'lot_statuses',c.lot_statuses,
      'procedure',c.procedure,'region',c.region,'funding',c.funding,
      'complaint',c.complaint,'industry',c.industry
    ) AS tender
  `)
  if (!job) return false

  let assessment: CatalogAssessment
  try {
    assessment = await analyze(job.tender)
  } catch (error) {
    const retryAt = error instanceof CloudAssessmentUnavailable ? error.retryAt : null
    await pool.query(`
      UPDATE procurement_catalog SET ai_claim=NULL,ai_error='ИИ-оценка временно недоступна',
        ai_next_attempt_at=GREATEST(now()+interval '1 minute',COALESCE($3,now()+interval '5 minutes'))
      WHERE id=$1 AND ai_claim=$2
    `, [job.id, job.ai_claim, retryAt ? new Date(retryAt) : null])
    return true
  }

  const notification = job.ai_notify && assessment.verdict === 'review' && listingNotification({
    title: job.tender.title, customer: job.tender.customer, deadline: job.tender.deadline,
    url: job.tender.url ?? '', number: job.tender.number ?? '',
  })
  await pool.query(`
    WITH current_card AS (
      SELECT id,(description IS NOT DISTINCT FROM $7::text AND
        delivery_terms IS NOT DISTINCT FROM $8::text) AS same_card_details
      FROM procurement_catalog WHERE id=$1 AND ai_claim=$2 FOR UPDATE
    ), saved AS (
      UPDATE procurement_catalog c SET
        ai_assessment=CASE WHEN same_card_details THEN $3 ELSE c.ai_assessment END,
        ai_assessed_at=CASE WHEN same_card_details THEN now() ELSE c.ai_assessed_at END,
        ai_next_attempt_at=CASE WHEN NOT same_card_details THEN now() END,
        ai_claim=NULL,ai_error=NULL,
        ai_requested_at=CASE WHEN NOT same_card_details THEN c.ai_requested_at END,
        ai_notify=c.ai_notify AND NOT same_card_details
      FROM current_card WHERE c.id=current_card.id
      RETURNING c.id,c.monitoring,current_card.same_card_details
    ), sent_to_queue AS (
      INSERT INTO procurement_telegram_outbox(notification_key,message,tender_id,assessment)
      SELECT $4,$5,id,$6 FROM saved WHERE same_card_details AND monitoring AND $4::text IS NOT NULL
      ON CONFLICT (notification_key) DO NOTHING
    )
    SELECT id FROM saved
  `, [
    job.id, job.ai_claim, JSON.stringify(assessment), notification ? notification.key : null,
    notification ? notification.message : null, formatCatalogAssessment(assessment), job.tender.description ?? null,
    job.tender.deliveryTerms ?? null,
  ])
  return true
}

export function startCatalogAssessmentWorker() {
  if (!(hasCatalogCloudAdvisor() || config.groqApiKey || config.catalogOllamaModel)) return
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await processCatalogAssessment()
    } catch (error) {
      console.error('[catalog:advisor] Не удалось обработать очередь', error instanceof Error ? error.name : '')
    } finally {
      running = false
    }
  }
  void tick()
  setInterval(() => void tick(), 2000).unref()
}

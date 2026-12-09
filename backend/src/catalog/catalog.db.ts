import { pool } from '../db'
import { isTerminal } from './catalog.parser'

export async function archiveTerminalCatalogRows() {
  const statuses = (await pool.query('SELECT DISTINCT status FROM procurement_catalog WHERE monitoring')).rows
    .map((row) => row.status as string).filter(isTerminal)
  if (!statuses.length) return 0
  const result = await pool.query(`
    WITH archived AS (
      UPDATE procurement_catalog SET monitoring=false, archived_at=COALESCE(archived_at,now()),
        updated_at=now(), last_error=NULL
      WHERE monitoring AND status=ANY($1::text[]) RETURNING id,status
    )
    INSERT INTO procurement_events(tender_id,kind,old_status,new_status,payload)
    SELECT id,'archived',status,status,'{"reason":"terminal_status_policy"}'::jsonb FROM archived
  `, [statuses])
  return result.rowCount ?? 0
}

export async function initCatalogDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS procurement_catalog (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), source TEXT NOT NULL CHECK(source IN ('icetrade','goszakupki')),
      external_id TEXT NOT NULL, url TEXT NOT NULL, number TEXT NOT NULL, title TEXT NOT NULL, customer TEXT NOT NULL,
      price NUMERIC, currency TEXT NOT NULL DEFAULT '', deadline DATE, published DATE,
      status TEXT NOT NULL DEFAULT 'Статус уточняется', lot_statuses JSONB NOT NULL DEFAULT '[]',
      procedure TEXT, region TEXT, funding TEXT, complaint TEXT, industry TEXT NOT NULL DEFAULT '', linked_url TEXT,
      monitoring BOOLEAN NOT NULL DEFAULT true, archived_at TIMESTAMPTZ,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_checked_at TIMESTAMPTZ, last_attempt_at TIMESTAMPTZ, last_error TEXT,
      UNIQUE(source,external_id)
    );
    CREATE INDEX IF NOT EXISTS procurement_catalog_scan ON procurement_catalog(source, monitoring, last_attempt_at);
    CREATE INDEX IF NOT EXISTS procurement_catalog_dates ON procurement_catalog(source,published DESC);
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS description TEXT;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS description_checked_at TIMESTAMPTZ;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS delivery_terms TEXT;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS delivery_terms_checked_at TIMESTAMPTZ;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS ai_assessment JSONB;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS ai_assessed_at TIMESTAMPTZ;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS ai_next_attempt_at TIMESTAMPTZ;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS ai_claim UUID;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS ai_requested_at TIMESTAMPTZ;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS ai_error TEXT;
    ALTER TABLE procurement_catalog ADD COLUMN IF NOT EXISTS ai_notify BOOLEAN NOT NULL DEFAULT false;
    CREATE INDEX IF NOT EXISTS procurement_catalog_ai_queue
      ON procurement_catalog(ai_next_attempt_at) WHERE ai_next_attempt_at IS NOT NULL;
    CREATE TABLE IF NOT EXISTS procurement_events (
      id BIGSERIAL PRIMARY KEY, tender_id UUID NOT NULL REFERENCES procurement_catalog(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, old_status TEXT, new_status TEXT NOT NULL, payload JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS procurement_events_tender ON procurement_events(tender_id,id DESC);
    CREATE OR REPLACE FUNCTION record_procurement_changes() RETURNS trigger AS $$
    DECLARE
      before_values jsonb := to_jsonb(OLD);
      after_values jsonb := to_jsonb(NEW);
      changes jsonb;
    BEGIN
      SELECT jsonb_agg(
        jsonb_build_object('field', field, 'before', before_values -> field, 'after', after_values -> field)
        ORDER BY position
      ) INTO changes
      FROM unnest(ARRAY[
        'status', 'deadline', 'price', 'currency', 'title', 'customer', 'published',
        'procedure', 'region', 'funding', 'complaint', 'industry', 'lot_statuses',
        'number', 'url', 'linked_url', 'delivery_terms'
      ]) WITH ORDINALITY AS fields(field, position)
      WHERE (before_values -> field) IS DISTINCT FROM (after_values -> field);

      IF changes IS NOT NULL THEN
        INSERT INTO procurement_events(tender_id,kind,old_status,new_status,payload)
        VALUES (
          NEW.id, CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'status_changed' ELSE 'updated' END,
          OLD.status, NEW.status, jsonb_build_object('changes', changes)
        );
        NEW.updated_at := now();
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
    CREATE OR REPLACE TRIGGER procurement_catalog_change_history
      BEFORE UPDATE OF status,deadline,price,currency,title,customer,published,procedure,
        region,funding,complaint,industry,lot_statuses,number,url,linked_url,delivery_terms
      ON procurement_catalog FOR EACH ROW EXECUTE FUNCTION record_procurement_changes();
    CREATE TABLE IF NOT EXISTS procurement_telegram_outbox (
      notification_key TEXT PRIMARY KEY,
      message TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      sent_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE procurement_telegram_outbox ADD COLUMN IF NOT EXISTS tender_id UUID
      REFERENCES procurement_catalog(id) ON DELETE SET NULL;
    ALTER TABLE procurement_telegram_outbox ADD COLUMN IF NOT EXISTS assessment TEXT;
    ALTER TABLE procurement_telegram_outbox ADD COLUMN IF NOT EXISTS assessment_retry_at TIMESTAMPTZ;
    ALTER TABLE procurement_telegram_outbox ADD COLUMN IF NOT EXISTS assessment_attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE procurement_telegram_outbox ADD COLUMN IF NOT EXISTS telegram_message_id BIGINT;
    CREATE INDEX IF NOT EXISTS procurement_telegram_pending
      ON procurement_telegram_outbox(next_attempt_at,created_at) WHERE sent_at IS NULL;
    CREATE INDEX IF NOT EXISTS procurement_telegram_assessment_pending
      ON procurement_telegram_outbox(assessment_retry_at) WHERE telegram_message_id IS NOT NULL;
    WITH pending_legacy AS (
      DELETE FROM procurement_telegram_outbox q USING procurement_catalog c
      WHERE q.tender_id=c.id AND q.sent_at IS NULL AND c.ai_assessment IS NULL
      RETURNING c.id
    )
    UPDATE procurement_catalog c SET ai_next_attempt_at=COALESCE(c.ai_next_attempt_at,now()),ai_notify=true
    FROM pending_legacy WHERE c.id=pending_legacy.id;
    CREATE TABLE IF NOT EXISTS procurement_facet_matches (
      source TEXT NOT NULL, field TEXT NOT NULL, external_id TEXT NOT NULL, value TEXT NOT NULL,
      PRIMARY KEY(source,field,external_id,value)
    );
    CREATE TABLE IF NOT EXISTS procurement_sync (
      source TEXT PRIMARY KEY, initialized_at TIMESTAMPTZ, started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ,
      last_success_at TIMESTAMPTZ, last_error TEXT, cursor JSONB, scanned INTEGER NOT NULL DEFAULT 0,
      discovered INTEGER NOT NULL DEFAULT 0, changed INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0
    );
    ALTER TABLE procurement_sync ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT '';
    ALTER TABLE procurement_sync ADD COLUMN IF NOT EXISTS pages INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE procurement_sync ADD COLUMN IF NOT EXISTS checked INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS procurement_control (
      id BOOLEAN PRIMARY KEY DEFAULT true CHECK(id), enabled BOOLEAN NOT NULL DEFAULT false,
      stop_requested BOOLEAN NOT NULL DEFAULT false, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS procurement_browser_clients (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL, revoked_at TIMESTAMPTZ, last_seen_at TIMESTAMPTZ, state TEXT NOT NULL DEFAULT 'Ожидание подключения'
    );
    CREATE TABLE IF NOT EXISTS procurement_browser_jobs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), client_id UUID NOT NULL REFERENCES procurement_browser_clients(id) ON DELETE CASCADE,
      url TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','leased','done','failed','cancelled')),
      html TEXT, error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS procurement_browser_jobs_queue ON procurement_browser_jobs(client_id,state,created_at);
    INSERT INTO procurement_control(id) VALUES(true) ON CONFLICT DO NOTHING;
    INSERT INTO procurement_sync(source) VALUES ('icetrade'),('goszakupki') ON CONFLICT DO NOTHING;
  `)
  await archiveTerminalCatalogRows()
}

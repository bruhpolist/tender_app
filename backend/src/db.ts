import { Pool } from 'pg'
import { config } from './config'

export const pool = new Pool({
  connectionString: config.databaseUrl,
})

export let dbReady = false

const seedChecklist = [
  { id: 'seed-check-1', title: 'Подготовить заявку', checked: true },
  { id: 'seed-check-2', title: 'Проверить документы', checked: false },
  { id: 'seed-check-3', title: 'Согласовать стоимость', checked: false },
]

export async function initDb() {
  await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;')

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT NOT NULL UNIQUE,
      nickname TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_tokens (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL
    );
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tenders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      customer TEXT NOT NULL,
      deadline DATE NOT NULL,
      deadline_time TEXT NOT NULL DEFAULT '',
      submission_method TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      declared_price NUMERIC(14, 2) NOT NULL,
      preferred_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
      our_price NUMERIC(14, 2) NOT NULL,
      documents TEXT NOT NULL,
      tender_url TEXT NOT NULL DEFAULT '',
      tender_source TEXT NOT NULL DEFAULT '',
      technical_proposal TEXT NOT NULL DEFAULT '',
      reduction BOOLEAN NOT NULL DEFAULT false,
      is_ready BOOLEAN NOT NULL DEFAULT false,
      documents_ready BOOLEAN NOT NULL DEFAULT false,
      workflow_status TEXT NOT NULL CHECK (workflow_status IN ('in_progress', 'ready_to_submit', 'awaiting_result', 'passed', 'not_passed', 'not_held', 'cancelled')) DEFAULT 'in_progress',
      outcome_reason TEXT NOT NULL DEFAULT '',
      outcome_competitor TEXT NOT NULL DEFAULT '',
      assignee_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'archived')) DEFAULT 'active',
      description TEXT NOT NULL DEFAULT '',
      implementation_deadline TEXT NOT NULL DEFAULT '',
      provided_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
      checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `)

  await pool.query(`
    ALTER TABLE tenders ALTER COLUMN deadline DROP NOT NULL;
    ALTER TABLE tenders ADD COLUMN IF NOT EXISTS catalog_id UUID;
    CREATE UNIQUE INDEX IF NOT EXISTS tenders_catalog_id ON tenders(catalog_id);
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tender_comments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tender_attachments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      file_size INTEGER NOT NULL,
      file_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tender_bookmarks (
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tender_id UUID NOT NULL REFERENCES tenders(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, tender_id)
    );
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tender_analysis (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL DEFAULT '',
      generated_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS tender_url TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS tender_source TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS preferred_price NUMERIC(14, 2) NOT NULL DEFAULT 0;
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS submission_method TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS deadline_time TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS technical_proposal TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS is_ready BOOLEAN NOT NULL DEFAULT false;
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS documents_ready BOOLEAN NOT NULL DEFAULT false;
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS workflow_status TEXT NOT NULL DEFAULT 'in_progress';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS outcome_reason TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS outcome_competitor TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS assignee_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
  `)

  await pool.query(`
    UPDATE tenders
    SET workflow_status = 'awaiting_result'
    WHERE workflow_status = 'completed';
  `)

  await pool.query(`
    ALTER TABLE tenders
    DROP CONSTRAINT IF EXISTS tenders_workflow_status_check;
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD CONSTRAINT tenders_workflow_status_check
    CHECK (workflow_status IN ('in_progress', 'ready_to_submit', 'awaiting_result', 'passed', 'not_passed', 'not_held', 'cancelled'));
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS implementation_deadline TEXT NOT NULL DEFAULT '';
  `)

  await pool.query(`
    ALTER TABLE tenders
    ADD COLUMN IF NOT EXISTS provided_documents JSONB NOT NULL DEFAULT '[]'::jsonb;
  `)

  await pool.query(`
    UPDATE tenders
    SET workflow_status = CASE
      WHEN is_ready THEN 'awaiting_result'
      WHEN documents_ready THEN 'ready_to_submit'
      ELSE 'in_progress'
    END
    WHERE workflow_status IS NULL OR workflow_status = 'in_progress';
  `)

  await pool.query(`
    INSERT INTO tenders (
      customer,
      deadline,
      title,
      declared_price,
      preferred_price,
      our_price,
      documents,
      tender_url,
      tender_source,
      technical_proposal,
      reduction,
      status,
      description,
      checklist,
      position
    )
    SELECT
      'Городская инфраструктура',
      CURRENT_DATE + INTERVAL '14 days',
      'Поставка серверного оборудования для ЦОД',
      14800000,
      13500000,
      13650000,
      'Техническое задание, форма заявки, смета',
      'https://zakupki.gov.ru',
      '',
      '',
      true,
      'active',
      'Требуется проверить гарантийные сроки и приложить подтверждение партнерского статуса поставщика.',
      $1::jsonb,
      1
    WHERE NOT EXISTS (SELECT 1 FROM tenders);
  `, [JSON.stringify(seedChecklist)])

  dbReady = true
}

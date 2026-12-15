import { createHash } from 'node:crypto'
import { config } from '../config'
import { pool } from '../db'
import { assessCatalogTender, CloudAssessmentUnavailable, hasCatalogCloudAdvisor, type AdvisorTender } from './catalog-advisor'
import { startTelegramCommands } from './catalog-telegram-commands'
import { minskDate, type Listing } from './catalog.parser'
import { softwareTenderReason } from './software-tender'

function normalizedKey(value: string) {
  return value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function listingNotification(item: Pick<Listing, 'title' | 'customer' | 'deadline' | 'url' | 'number'>) {
  if (!config.telegramBotToken || (item.deadline && item.deadline < minskDate()))
    return null

  const customer = normalizedKey(item.customer)
  const title = normalizedKey(item.title)
  const identity = item.deadline && customer
    ? JSON.stringify([title, customer, item.deadline])
    : item.url
  const key = createHash('sha256').update(identity).digest('hex')
  const deadline = item.deadline?.split('-').reverse().join('.')
  const message = [
    'Новая закупка · Разработка',
    '',
    item.title.slice(0, 1700),
    item.customer && `Заказчик: ${item.customer.slice(0, 500)}`,
    item.number && `№ ${item.number.slice(0, 100)}`,
    deadline && `Срок подачи: ${deadline}`,
    item.url,
  ].filter((line) => line !== undefined).join('\n')
  return { key, message }
}

function rulesAssessment(tender: AdvisorTender) {
  const reason = softwareTenderReason(tender.title)
  return [
    'Предварительная оценка по правилам',
    reason ? `Стоит изучить ТЗ. По названию подходит под профиль «${reason}».` : 'Нужно уточнить состав работ в ТЗ.',
    'В ТЗ проверьте состав работ с ПО и требования к участникам.',
  ].join('\n')
}

export async function deliverTelegramNotification(
  token: string,
  chatId: string,
  send = fetch,
  assess = assessCatalogTender,
) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await db.query<{
      notification_key: string
      message: string
      attempts: number
      assessment: string | null
      assessment_attempts: number
      telegram_message_id: string | null
      sent_at: Date | null
      tender: AdvisorTender | null
    }>(`SELECT q.notification_key,q.message,q.attempts,q.assessment,q.assessment_attempts,
           q.telegram_message_id,q.sent_at,
           CASE WHEN c.id IS NOT NULL THEN jsonb_build_object(
             'title',c.title,'customer',c.customer,'price',c.price::text,
             'currency',c.currency,'deadline',c.deadline::text,'procedure',c.procedure,'description',c.description,
             'deliveryTerms',c.delivery_terms
           ) END AS tender
       FROM procurement_telegram_outbox q LEFT JOIN procurement_catalog c ON c.id=q.tender_id
       WHERE (c.ai_assessment->>'verdict') IS DISTINCT FROM 'skip' AND (
             (q.sent_at IS NULL AND q.next_attempt_at <= now() AND (
                q.assessment IS NOT NULL OR c.id IS NULL OR c.description_checked_at IS NOT NULL
                OR q.created_at <= now() - interval '5 minutes'))
          OR (q.sent_at IS NOT NULL AND q.telegram_message_id IS NOT NULL AND q.assessment_retry_at <= now()))
       ORDER BY (q.sent_at IS NOT NULL),
         CASE WHEN q.sent_at IS NULL THEN q.next_attempt_at ELSE q.assessment_retry_at END,q.created_at
       LIMIT 1 FOR UPDATE OF q SKIP LOCKED`)
    const pending = result.rows[0]
    if (pending) {
      let assessment = pending.assessment
      const editing = pending.sent_at !== null
      const retryingAssessment = editing && !assessment?.startsWith('ИИ-оценка:')
      const mayAssess = hasCatalogCloudAdvisor() || config.groqApiKey || config.catalogOllamaModel
      if (pending.tender && mayAssess && (assessment === null || retryingAssessment)) {
        let failed = false
        let retryAt: number | null = null
        try {
          assessment = await assess(pending.tender)
        } catch (error) {
          failed = true
          assessment = rulesAssessment(pending.tender)
          retryAt = error instanceof CloudAssessmentUnavailable ? error.retryAt : null
        }
        await db.query(
          `UPDATE procurement_telegram_outbox SET assessment=$2,
           assessment_retry_at=CASE WHEN $3 THEN $4 ELSE assessment_retry_at END,
           assessment_attempts=assessment_attempts+CASE WHEN $3 THEN 1 ELSE 0 END
           WHERE notification_key=$1`,
          [pending.notification_key, assessment, failed,
            retryAt !== null && pending.assessment_attempts < 3 ? new Date(retryAt) : null],
        )
      }
      if (editing && !assessment?.startsWith('ИИ-оценка:')) {
        if (!pending.tender || !mayAssess)
          await db.query('UPDATE procurement_telegram_outbox SET assessment_retry_at=NULL WHERE notification_key=$1',
            [pending.notification_key])
        await db.query('COMMIT')
        return
      }

      let delivered = false
      let status: number | undefined
      let retryAfter = 0
      let messageId: number | null = null
      try {
        const method = editing ? 'editMessageText' : 'sendMessage'
        const response = await send(`https://api.telegram.org/bot${token}/${method}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            ...(editing && { message_id: Number(pending.telegram_message_id) }),
            text: assessment ? `${pending.message}\n\n${assessment}` : pending.message,
            link_preview_options: { is_disabled: true },
          }),
          signal: AbortSignal.timeout(8000),
        })
        status = response.status
        const body = await response.json() as {
          ok?: boolean
          result?: { message_id?: number }
          parameters?: { retry_after?: number }
          description?: string
        }
        delivered = response.ok && body.ok === true
        if (editing && status === 400 && body.description?.includes('message is not modified')) delivered = true
        messageId = body.result?.message_id ?? null
        retryAfter = body.parameters?.retry_after ?? 0
      } catch {
        // Network errors may include the URL with the bot token.
      }

      if (editing) {
        const retryEdit = !delivered && (status === undefined || status === 429 || status >= 500)
        await db.query(
          `UPDATE procurement_telegram_outbox
           SET assessment_retry_at=CASE WHEN $2 THEN now()+make_interval(secs => $3) END
           WHERE notification_key=$1`,
          [pending.notification_key, retryEdit, Math.max(retryAfter, 60)],
        )
      } else if (delivered) {
        await db.query(
          `UPDATE procurement_telegram_outbox SET sent_at=now(),telegram_message_id=$2,
           assessment_retry_at=CASE WHEN $2::bigint IS NOT NULL THEN assessment_retry_at END
           WHERE notification_key=$1`,
          [pending.notification_key, messageId],
        )
      } else {
        const delay = Math.max(retryAfter, Math.min(3600, 30 * 2 ** Math.min(7, pending.attempts)))
        await db.query(
          `UPDATE procurement_telegram_outbox SET attempts=attempts+1,
           next_attempt_at=now()+make_interval(secs => $2)
           WHERE notification_key=$1`,
          [pending.notification_key, delay],
        )
        console.warn('[catalog:telegram] Уведомление отложено', status ?? 'ошибка сети')
      }
    }
    await db.query('COMMIT')
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

export function startCatalogTelegram() {
  const { telegramBotToken, telegramChatId } = config
  if (!telegramBotToken || !telegramChatId) return
  void startTelegramCommands(telegramBotToken, telegramChatId)
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await deliverTelegramNotification(telegramBotToken, telegramChatId)
    } catch {
      console.error('[catalog:telegram] Не удалось обработать очередь уведомлений')
    } finally {
      running = false
    }
  }
  void tick()
  setInterval(() => void tick(), 5000).unref()
}

import { config } from '../config'
import { pool } from '../db'
import { mapTender } from './tender.mapper'

type TenderDto = ReturnType<typeof mapTender>

const ANALYSIS_KEY = 'daily'
let activeRefresh: Promise<TenderAnalysisRecord> | null = null

export type TenderAnalysisRecord = {
  text: string
  generatedAt: string | null
}

export async function getTenderAnalysis(): Promise<TenderAnalysisRecord> {
  const result = await pool.query(
    'SELECT text, generated_at FROM tender_analysis WHERE id = $1',
    [ANALYSIS_KEY],
  )

  if (!result.rowCount) {
    return { text: '', generatedAt: null }
  }

  return {
    text: result.rows[0].text ?? '',
    generatedAt: result.rows[0].generated_at ?? null,
  }
}

export async function refreshTenderAnalysis() {
  if (!activeRefresh) {
    activeRefresh = generateAndSaveTenderAnalysis().finally(() => {
      activeRefresh = null
    })
  }

  return activeRefresh
}

async function generateAndSaveTenderAnalysis(): Promise<TenderAnalysisRecord> {
  const tenders = await getLostTenders()
  const text =
    tenders.length === 0
      ? 'Пока недостаточно проигранных тендеров для анализа. Заполните причины проигрыша, и здесь появятся закономерности и рекомендации.'
      : await generateAnalysisText(tenders)

  const result = await pool.query(
    `
      INSERT INTO tender_analysis (id, text, generated_at, updated_at)
      VALUES ($1, $2, now(), now())
      ON CONFLICT (id)
      DO UPDATE SET text = EXCLUDED.text, generated_at = now(), updated_at = now()
      RETURNING text, generated_at;
    `,
    [ANALYSIS_KEY, text],
  )

  return {
    text: result.rows[0].text,
    generatedAt: result.rows[0].generated_at,
  }
}

async function getLostTenders() {
  const result = await pool.query(`
    SELECT *
    FROM tenders
    WHERE workflow_status = 'not_passed'
    ORDER BY updated_at DESC
    LIMIT 80;
  `)

  return result.rows.map(mapTender)
}

async function generateAnalysisText(tenders: TenderDto[]) {
  if (!config.openRouterApiKey) {
    throw Object.assign(new Error('OpenRouter API key is not configured'), {
      statusCode: 503,
    })
  }

  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.openRouterApiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:5173',
      'X-Title': 'TenderApp',
    },
    body: JSON.stringify({
      model: config.openRouterModel,
      messages: [
        {
          role: 'system',
          content:
            'Ты опытный руководитель тендерного отдела и бизнес-аналитик. Пиши по-русски, деловым и практичным языком. Не используй markdown-разметку, таблицы, #, **, code fences. Дай конкретный анализ причин проигрышей и рекомендации, которые помогут чаще выигрывать тендеры.',
        },
        {
          role: 'user',
          content: buildAnalysisPrompt(tenders),
        },
      ],
      temperature: 0.25,
      max_tokens: 1600,
    }),
  })

  if (!response.ok) {
    const rawText = await response.text()
    throw Object.assign(new Error(`OpenRouter request failed: ${rawText}`), {
      statusCode: response.status === 429 ? 429 : 502,
    })
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = data.choices?.[0]?.message?.content?.trim()

  if (!content) {
    throw Object.assign(new Error('OpenRouter returned empty response'), {
      statusCode: 502,
    })
  }

  return content
}

function buildAnalysisPrompt(tenders: TenderDto[]) {
  const rows = tenders
    .map((tender, index) => {
      return `
${index + 1}. ${tender.customer} — ${tender.title}
Срок подачи: ${tender.deadline}
Заявленная цена: ${tender.declaredPrice}
Наша цена: ${tender.ourPrice}
Предпочтительная цена: ${tender.preferredPrice}
Кому проиграли: ${tender.outcomeCompetitor || 'не указано'}
Причина проигрыша: ${tender.outcomeReason || 'не указано'}
Доп. информация: ${tender.description || 'не указано'}
`
    })
    .join('\n')

  return `
Проанализируй проигранные тендеры и подготовь управленческий анализ.

Нужно:
1. Выделить повторяющиеся причины проигрышей.
2. Отдельно отметить ценовые, технические, документальные, сроковые и конкурентные факторы, если они видны из данных.
3. Сформулировать, что стоит улучшить в подготовке заявок и коммерческих предложений.
4. Дать короткий список практических действий на ближайшие 2 недели.
5. Если данных недостаточно, явно скажи, каких данных не хватает.

Пиши структурировано обычным текстом с короткими абзацами и понятными подзаголовками без markdown.

Данные:
${rows}
`
}

export function startTenderAnalysisScheduler() {
  const scheduleNext = () => {
    const now = new Date()
    const next = new Date(now)
    next.setHours(24, 0, 0, 0)
    const delay = next.getTime() - now.getTime()

    setTimeout(() => {
      void refreshTenderAnalysis().catch((error) => {
        console.error('Failed to refresh tender analysis', error)
      })
      scheduleNext()
    }, delay)
  }

  scheduleNext()
}

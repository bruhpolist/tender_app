import { config } from '../config'
import type { mapTender } from './tender.mapper'

type TenderDto = ReturnType<typeof mapTender>
type GenerationMode = 'base' | 'keyPoints'
type ChecklistItem = {
  title: string
  checked: boolean
}

type OpenRouterErrorPayload = {
  error?: {
    message?: string
    code?: number
    metadata?: {
      retry_after_seconds?: number
      provider_name?: string
      raw?: string
    }
  }
}

export async function generateTechnicalProposal(
  tender: TenderDto,
  mode: GenerationMode,
) {
  const response = await fetchOpenRouter(tender, mode, false)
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

export async function createTechnicalProposalTextStream(
  tender: TenderDto,
  mode: GenerationMode,
) {
  const response = await fetchOpenRouter(tender, mode, true)

  if (!response.body) {
    throw Object.assign(new Error('OpenRouter returned empty stream'), {
      statusCode: 502,
    })
  }

  return parseOpenRouterStream(response.body)
}

async function fetchOpenRouter(
  tender: TenderDto,
  mode: GenerationMode,
  stream: boolean,
) {
  if (!config.openRouterApiKey) {
    throw Object.assign(new Error('OpenRouter API key is not configured'), {
      statusCode: 503,
    })
  }

  let lastError: Error | null = null

  for (let attempt = 0; attempt <= config.openRouterMaxRetries; attempt += 1) {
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
              'You are a senior bid manager and technical analyst. Write in Russian, in a concise business tone, as plain text only. Do not use markdown, markdown tables, headings with #, bold, italics, code fences, or bullet syntax. Produce a persuasive technical proposal for tender participation.',
          },
          {
            role: 'user',
            content: buildPrompt(tender, mode),
          },
        ],
        temperature: 0.35,
        max_tokens: 1800,
        stream,
      }),
    })

    if (response.ok) {
      return response
    }

    const rawText = await response.text()
    const errorPayload = parseErrorPayload(rawText)

    if (response.status === 429) {
      const retryAfterSeconds =
        (
          errorPayload.error?.metadata?.retry_after_seconds ??
          Number(response.headers.get('Retry-After') ?? 0)
        ) || 5

      if (attempt < config.openRouterMaxRetries) {
        await sleep(retryAfterSeconds * 1000)
        continue
      }

      const provider = errorPayload.error?.metadata?.provider_name
      const providerText = provider ? ` Provider: ${provider}.` : ''
      throw Object.assign(
        new Error(
          `OpenRouter temporarily rate-limited the selected free model.${providerText} Try again in ${retryAfterSeconds} seconds.`,
        ),
        { statusCode: 429 },
      )
    }

    lastError = Object.assign(
      new Error(`OpenRouter request failed: ${rawText}`),
      { statusCode: 502 },
    )
    break
  }

  throw lastError ?? Object.assign(new Error('OpenRouter request failed'), { statusCode: 502 })
}

async function* parseOpenRouterStream(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue

      const payload = trimmed.slice('data:'.length).trim()
      if (!payload || payload === '[DONE]') continue

      try {
        const data = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>
        }
        const content = data.choices?.[0]?.delta?.content
        if (content) yield content
      } catch {
        // OpenRouter streaming frames are best-effort parsed; malformed frames are skipped.
      }
    }
  }
}

function buildPrompt(tender: TenderDto, mode: GenerationMode) {
  const declaredPrice =
    tender.declaredPrice > 0 ? `${tender.declaredPrice} RUB` : 'not specified'
  const preferredPrice =
    tender.preferredPrice > 0 ? `${tender.preferredPrice} RUB` : 'not specified'

  const priceInstruction = `
Analyze pricing carefully:
- If declared price is below preferred price, adapt the offer: suggest a leaner, faster, phased, or simpler execution plan while preserving value.
- If declared price is above preferred price, produce a strong, confident response that maximizes tender win probability.
- If declared price is missing but preferred price exists, package the offer attractively based on the available project data and it is acceptable to include support, small enhancements, or extra helpful functionality.
- In all scenarios, support, maintenance, and sensible improvements can be offered when they strengthen the proposal.
`

  const keyPointsInstruction =
    mode === 'keyPoints'
      ? `
Additionally include a section named "Ключевые опоры предложения" and explicitly highlight the main factors that strengthen the offer.
`
      : ''

  return `
Generate the strongest possible technical proposal in Russian based on all tender information below.

Tender data:
- Title: ${tender.title}
- Customer: ${tender.customer}
- Submission deadline: ${tender.deadline}
- Submission method: ${tender.submissionMethod || 'not specified'}
- Declared price: ${declaredPrice}
- Preferred price: ${preferredPrice}
- Our price: ${tender.ourPrice} RUB
- Documents: ${tender.documents}
- Link: ${tender.tenderUrl || 'not specified'}
- Reduction: ${tender.reduction ? 'yes' : 'no'}
- Additional information: ${tender.description || 'not specified'}
- Implementation deadline: ${tender.implementationDeadline || 'not specified'}
- Checklist: ${(tender.checklist as ChecklistItem[])
    .map((item) => `${item.checked ? '[x]' : '[ ]'} ${item.title}`)
    .join('; ')}

${priceInstruction}
${keyPointsInstruction}

Required structure:
Write as plain text with short paragraphs. Do not use markdown markers, headings, bullets, or numbering.
Cover these topics naturally in order:
Brief introduction and understanding of the task.
Proposed solution.
Scope of work or supply.
Timing and execution approach.
Support, maintenance, and additional improvements.
Final summary explaining why this offer is beneficial for the customer.
`
}

function parseErrorPayload(rawText: string) {
  try {
    return JSON.parse(rawText) as OpenRouterErrorPayload
  } catch {
    return {}
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

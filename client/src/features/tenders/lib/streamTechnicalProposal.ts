import { getAuthToken } from '../../../services/authToken'
import { apiUrl } from '../../../services/apiConfig'

export type TechnicalProposalMode = 'base' | 'keyPoints'

type StreamTechnicalProposalParams = {
  tenderId: string
  mode: TechnicalProposalMode
  onChunk: (chunk: string) => void
}

type ApiErrorPayload = {
  message?: string
}

export async function streamTechnicalProposal({
  tenderId,
  mode,
  onChunk,
}: StreamTechnicalProposalParams) {
  const token = getAuthToken()
  const response = await fetch(apiUrl(`/api/tenders/${tenderId}/technical-proposal/generate/stream`), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ mode }),
  })

  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }

  if (!response.body) {
    throw new Error('Сервер не вернул поток генерации.')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    onChunk(decoder.decode(value, { stream: true }))
  }

  const tail = decoder.decode()
  if (tail) {
    onChunk(tail)
  }
}

async function readErrorMessage(response: Response) {
  const fallback = getFallbackError(response.status)

  try {
    const contentType = response.headers.get('content-type') ?? ''
    if (contentType.includes('application/json')) {
      const data = (await response.json()) as ApiErrorPayload
      return data.message || fallback
    }

    const text = await response.text()
    return text || fallback
  } catch {
    return fallback
  }
}

function getFallbackError(status: number) {
  if (status === 401) {
    return 'Нужно заново авторизоваться, чтобы запрашивать генерацию.'
  }

  if (status === 429) {
    return 'Бесплатная модель OpenRouter временно перегружена. Подождите несколько секунд и попробуйте снова.'
  }

  if (status === 503) {
    return 'На сервере не настроен OPENROUTER_API_KEY или backend не был перезапущен после настройки.'
  }

  if (status === 502) {
    return 'OpenRouter отклонил запрос. Проверьте модель, ключ и доступность бесплатной модели.'
  }

  return 'Не удалось сгенерировать тех предложение. Проверьте настройки OpenRouter и попробуйте еще раз.'
}

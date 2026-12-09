import { setTimeout as pause } from 'node:timers/promises'

type TelegramUpdate = {
  update_id: number
  message?: { text?: string; chat: { id: number; type: string } }
}

class TelegramApiError extends Error {
  constructor(readonly status: number, readonly retryAfter?: number) {
    super('Telegram Bot API request failed')
  }
}

async function telegramCall<T>(
  request: typeof fetch, token: string, method: string, body: object, timeout: number,
): Promise<T> {
  const response = await request(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  })
  const data = await response.json() as {
    ok?: boolean
    result?: T
    error_code?: number
    parameters?: { retry_after?: number }
  }
  if (!response.ok || !data.ok || data.result === undefined)
    throw new TelegramApiError(data.error_code ?? response.status, data.parameters?.retry_after)
  return data.result
}

export async function pollTelegramCommands(
  token: string, groupId: string, username: string, cursor: { offset?: number }, request = fetch,
) {
  const updates = await telegramCall<TelegramUpdate[]>(request, token, 'getUpdates', {
    offset: cursor.offset, timeout: 25, allowed_updates: ['message'],
  }, 35_000)

  for (const { update_id, message } of updates) {
    const command = /^\/start(?:@([a-z0-9_]+))?(?:\s|$)/i.exec(message?.text ?? '')
    if (message && command &&
      (message.chat.type === 'private' || String(message.chat.id) === groupId) &&
      (!command[1] || command[1].toLowerCase() === username.toLowerCase())) {
      try {
        await telegramCall(request, token, 'sendMessage', {
          chat_id: message.chat.id,
          text: 'TenderBoard на связи. Бот работает и принимает команды.',
        }, 8000)
      } catch (error) {
        if (!(error instanceof TelegramApiError && [400, 403].includes(error.status))) throw error
      }
    }
    cursor.offset = update_id + 1
  }
}

export async function startTelegramCommands(token: string, groupId: string) {
  const cursor: { offset?: number } = {}
  let username: string | undefined
  while (true) {
    try {
      username ??= (await telegramCall<{ username: string }>(fetch, token, 'getMe', {}, 8000)).username
      await pollTelegramCommands(token, groupId, username, cursor)
    } catch (error) {
      const status = error instanceof TelegramApiError ? error.status : undefined
      const retryAfter = error instanceof TelegramApiError ? error.retryAfter : undefined
      console.warn('[catalog:telegram] Не удалось обработать команды', status ?? 'ошибка сети')
      await pause(Math.max(status === 409 ? 30 : 5, retryAfter ?? 0) * 1000, undefined, { ref: false })
    }
  }
}

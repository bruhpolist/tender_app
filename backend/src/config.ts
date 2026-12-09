import 'dotenv/config'
import { config as loadEnv } from 'dotenv'
import { resolve } from 'node:path'

loadEnv({ path: resolve(__dirname, '../../.env'), quiet: true })

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgres://tender:tender@localhost:5433/tender_board',
  openRouterApiKey: process.env.OPENROUTER_API_KEY ?? '',
  openRouterModel: process.env.OPENROUTER_MODEL ?? 'meta-llama/llama-3.2-3b-instruct:free',
  openRouterMaxRetries: Number(process.env.OPENROUTER_MAX_RETRIES ?? 1),
  cloudflareAccountId: (process.env.CLOUDFLARE_ACCOUNT_ID ?? '').trim(),
  cloudflareApiToken: (process.env.CLOUDFLARE_API_TOKEN ?? '').trim(),
  catalogCloudflareModel: process.env.CATALOG_CLOUDFLARE_MODEL?.trim() || '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
  catalogOpenRouterApiKey: (process.env.CATALOG_OPENROUTER_API_KEY ?? process.env.OPENROUTER_API_KEY ?? '').trim(),
  catalogOpenRouterModel: process.env.CATALOG_OPENROUTER_MODEL?.trim() || 'particle-ai/particle-1:free',
  telegramBotToken: (process.env.TELEGRAM_BOT_TOKEN ?? process.env.telegram_bot_key ?? '').trim(),
  telegramChatId: (process.env.TELEGRAM_CHAT_ID ?? '').trim(),
  groqApiKey: (process.env.GROQ_API_KEY ?? '').trim(),
  catalogGroqModel: (process.env.CATALOG_GROQ_MODEL?.trim() || 'qwen/qwen3.8-27b'),
  catalogOllamaModel: (process.env.CATALOG_OLLAMA_MODEL ?? 'qwen3:4b-instruct').trim(),
  catalogOllamaUrl: (process.env.CATALOG_OLLAMA_URL ?? 'http://127.0.0.1:11434').trim(),
}

import 'dotenv/config'

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgres://tender:tender@localhost:5433/tender_board',
  openRouterApiKey: process.env.OPENROUTER_API_KEY ?? '',
  openRouterModel: process.env.OPENROUTER_MODEL ?? 'meta-llama/llama-3.2-3b-instruct:free',
  openRouterMaxRetries: Number(process.env.OPENROUTER_MAX_RETRIES ?? 1),
}

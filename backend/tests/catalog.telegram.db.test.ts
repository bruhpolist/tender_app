import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { config } from '../src/config'
import { pool } from '../src/db'
import { initCatalogDb } from '../src/catalog/catalog.db'
import { minskDate, type Listing } from '../src/catalog/catalog.parser'
import { saveListing } from '../src/catalog/catalog.service'
import { deliverTelegramNotification } from '../src/catalog/catalog-telegram'
import { softwareTenderReason, supplyOnlyTenderReason } from '../src/catalog/software-tender'
import { analyzeCatalogTender, assessCatalogTender, CloudAssessmentUnavailable, type AdvisorTender } from '../src/catalog/catalog-advisor'
import { pollTelegramCommands } from '../src/catalog/catalog-telegram-commands'
import { processCatalogAssessment, queueCatalogAssessment, reconcileSupplyOnlyApprovals } from '../src/catalog/catalog-assessments'

test('purchases and renewals without software work cannot get a positive assessment', async () => {
  for (const [title, description] of [
    ['Закупка программного обеспечения'],
    ['Закупка ноутбуков для разработки приложений'],
    ['Закупка CRM', 'Поставка лицензий без внедрения и доработки.'],
    ['Продление сертификата электронной подписи'],
    ['Закупка услуг по продлению лицензий ПО'],
  ] as const) {
    const result = await analyzeCatalogTender({
      title, description, customer: '', price: null, currency: '', deadline: null, procedure: null,
    }, async () => { throw new Error('Supply-only tenders should not require a model call') })
    assert.equal(result.verdict, 'skip', title)
  }
  for (const [title, description] of [
    ['Закупка услуг по разработке сайта'],
    ['Закупка из одного источника услуг технической поддержки и доработки электронной системы'],
    ['Закупка оборудования, включая разработку веб-приложений'],
    ['Закупка CRM', 'В предмет входят внедрение и перенос данных.'],
    ['Продление лицензий CRM', 'Также предусмотрена доработка системы.'],
  ] as const) assert.equal(supplyOnlyTenderReason(title, description), null, title)
})

test('advisor falls back from Cloudflare to OpenRouter and skips Cloudflare until daily quota resets', async (t) => {
  const timeouts: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    timeouts.push(ms)
    return new AbortController().signal
  })
  const { cloudflareAccountId, cloudflareApiToken, catalogOpenRouterApiKey } = config
  Object.assign(config, {
    cloudflareAccountId: 'fixture-account',
    cloudflareApiToken: 'fixture-cloudflare-token',
    catalogOpenRouterApiKey: 'fixture-openrouter-key',
  })
  const tender: AdvisorTender = {
    title: 'Внедрение CRM', customer: 'Заказчик', price: null,
    currency: '', deadline: null, procedure: null,
    description: 'Миграция данных из старой CRM.', deliveryTerms: 'До 31.03.2027',
  }
  const domains: string[] = []
  let attempts = 0
  const request: typeof fetch = async (url, init) => {
    const domain = new URL(String(url)).hostname
    domains.push(domain)
    if (domain === 'api.cloudflare.com') {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-cloudflare-token')
      assert.equal(JSON.parse(String(init?.body)).response_format.type, 'json_object')
      assert.equal(JSON.parse(JSON.parse(String(init?.body)).messages[1].content).description, tender.description)
      assert.equal(JSON.parse(JSON.parse(String(init?.body)).messages[1].content).deliveryTerms, tender.deliveryTerms)
      if (attempts++ === 0) return Response.json({ choices: [{ message: { content: JSON.stringify({
        verdict: 'review', reason: 'Профильное внедрение', check: 'Состав интеграций',
      }) } }] })
      if (attempts === 2) return Response.json({ choices: [{ message: { content: '{}' } }] })
      return Response.json({ errors: [{ code: 3036 }] }, { status: 429 })
    }
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-openrouter-key')
    assert.equal(JSON.parse(String(init?.body)).provider.max_price.completion, 0)
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      verdict: 'review', reason: 'Профильное внедрение', check: 'Миграция данных',
    }) } }] })
  }
  try {
    assert.match(await assessCatalogTender(tender, request), /Состав интеграций/)
    for (let i = 0; i < 3; i++) assert.match(await assessCatalogTender(tender, request), /Миграция данных/)
    assert.deepEqual(domains, ['api.cloudflare.com', 'api.cloudflare.com', 'openrouter.ai', 'api.cloudflare.com', 'openrouter.ai', 'openrouter.ai'])
    assert.deepEqual(timeouts, [40_000, 40_000, 120_000, 40_000, 120_000, 120_000])
  } finally {
    Object.assign(config, { cloudflareAccountId, cloudflareApiToken, catalogOpenRouterApiKey })
  }
})

test('advisor uses Groq when configured and stops calling it during a rate limit', async () => {
  const { groqApiKey, catalogGroqModel, cloudflareAccountId, catalogOpenRouterApiKey } = config
  config.cloudflareAccountId = ''
  config.catalogOpenRouterApiKey = ''
  config.groqApiKey = 'fixture-groq-key'
  config.catalogGroqModel = 'qwen/qwen3.8-27b'
  const tender: AdvisorTender = {
    title: 'Внедрение CRM',
    customer: 'Тестовый заказчик',
    price: null,
    currency: '',
    deadline: null,
    procedure: null,
  }
  try {
    const outcome = await assessCatalogTender(tender, async (url, init) => {
      assert.equal(String(url), 'https://api.groq.com/openai/v1/chat/completions')
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-groq-key')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.model, 'qwen/qwen3.8-27b')
      assert.equal(body.response_format.json_schema.strict, true)
      assert.equal(JSON.parse(body.messages[1].content).title, tender.title)
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        verdict: 'review', reason: 'Профильное внедрение', check: 'Состав интеграций',
      }) } }] })
    })
    assert.match(outcome, /Стоит взять в работу\nПочему: Профильное внедрение/)
    assert.match(outcome, /Состав интеграций/)
    await assert.rejects(assessCatalogTender(tender, async () =>
      new Response(null, { status: 429, headers: { 'Retry-After': '60' } })), /Groq HTTP 429/)
    let requests = 0
    await assert.rejects(assessCatalogTender(tender, async () => {
      requests++
      return new Response()
    }), /Groq rate limit/)
    assert.equal(requests, 0)
  } finally {
    config.groqApiKey = groqApiKey
    config.catalogGroqModel = catalogGroqModel
    config.cloudflareAccountId = cloudflareAccountId
    config.catalogOpenRouterApiKey = catalogOpenRouterApiKey
  }
})

test('Telegram responds to /start in private and configured chats and confirms ignored updates too', async () => {
  const cursor = { offset: 10 }
  const replies: { chat_id: number; text: string }[] = []
  const request: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body))
    if (String(url).endsWith('/getUpdates')) {
      assert.equal(body.offset, 10)
      return Response.json({ ok: true, result: [
        { update_id: 10, message: { text: '/start', chat: { id: 42, type: 'private' } } },
        { update_id: 11, message: { text: '/start@TenderTestBot', chat: { id: -100, type: 'group' } } },
        { update_id: 12, message: { text: '/start@OtherBot', chat: { id: -100, type: 'group' } } },
        { update_id: 13, message: { text: '/start', chat: { id: -101, type: 'group' } } },
      ] })
    }
    assert.match(String(url), /\/sendMessage$/)
    replies.push(body)
    return Response.json({ ok: true, result: { message_id: 1 } })
  }
  await pollTelegramCommands('fixture-token', '-100', 'tendertestbot', cursor, request)
  assert.deepEqual(replies.map(({ chat_id }) => chat_id), [42, -100])
  assert.match(replies[0].text, /Бот работает/)
  assert.equal(cursor.offset, 14)
})

test('software notification rules separate software work from purchase and routine support', () => {
  for (const title of [
    'Разработка туристического веб-сервиса',
    'Сопровождение, эксплуатация и модификация ПО Белорусской железной дороги',
    'Поставка оборудования и разработка программного обеспечения ПЛК',
    'Лицензии программного обеспечения и услуги по внедрению CRM',
    'Внедрение системы оптимизации маршрутов',
    'Расширение функциональности информационной системы',
  ]) assert.ok(softwareTenderReason(title), title)

  for (const title of [
    'Доработка и внедрение автоматизированной системы 1C:Предприятие',
    'Разработка сайта на 1С-Битрикс',
    'Закупка лицензии на ПО для разработки приложений',
    'Расширение лицензии на программное обеспечение',
    'Закупка компьютеров и комплектующих',
    'Продление срока действия сертификата юридического лица',
    'Разработка проектной документации спортивного зала',
    'Предпроектное обследование для внедрения CRM',
    'Сопровождение сайта',
  ]) assert.equal(softwareTenderReason(title), null, title)
})

test('discovery queues one Telegram message for a cross-post and retries a failed send',
  { skip: !process.env.DATABASE_URL?.includes('tender_catalog_test') },
  async () => {
    const token = config.telegramBotToken
    config.telegramBotToken = 'test-token'
    try {
      await initCatalogDb()
      await pool.query('TRUNCATE procurement_telegram_outbox')
      await pool.query('UPDATE procurement_catalog SET ai_next_attempt_at=NULL')
      const db = await pool.connect()
      const externalId = String(Date.now())
      try {
        const listing: Listing = {
          externalId,
          url: `https://goszakupki.by/request/view/${externalId}`,
          number: 'fixture-gos',
          title: 'Внедрение CRM',
          customer: 'ООО «Тест»',
          price: 600,
          currency: 'BYN',
          deadline: minskDate(),
          status: 'Подача предложений',
          procedure: null,
          funding: null,
        }
        assert.ok(await saveListing(db, 'goszakupki', listing))
        assert.ok(await saveListing(db, 'icetrade', {
          ...listing, url: `https://icetrade.by/tenders/all/view/${externalId}`,
          number: 'fixture-ice', status: null,
        }))
        assert.equal(await saveListing(db, 'goszakupki', listing), false)
        assert.ok(await saveListing(db, 'icetrade', {
          ...listing, externalId: externalId + '1', title: 'Продление лицензии на антивирус',
        }))
      } finally {
        db.release()
      }

      assert.equal(await processCatalogAssessment(async () => { throw new Error('card is still pending') }), false)
      await pool.query(`UPDATE procurement_catalog SET description='Миграция данных из старой CRM.',
        description_checked_at=now(),delivery_terms='До 31.03.2027',delivery_terms_checked_at=now()
        WHERE external_id IN ($1,$2)`, [externalId, externalId + '1'])
      const analyzed: string[] = []
      for (let i = 0; i < 3; i++) {
        assert.ok(await processCatalogAssessment(async (tender) => {
          assert.equal(tender.description, 'Миграция данных из старой CRM.')
          assert.equal(tender.deliveryTerms, 'До 31.03.2027')
          assert.equal(tender.price, '600')
          assert.ok(tender.url)
          assert.ok(tender.status)
          analyzed.push(tender.title)
          return {
            verdict: tender.title.includes('лицензии') ? 'skip' : 'review',
            reason: 'Профильное внедрение',
            check: 'Состав работ',
          }
        }))
      }
      assert.equal(analyzed.length, 3)
      assert.equal((await pool.query(`SELECT count(*)::int AS n FROM procurement_catalog
        WHERE external_id IN ($1,$2) AND ai_assessment->>'verdict'='review'`,
        [externalId, externalId + '1'])).rows[0].n, 2)
      const { rows: [renewal] } = await pool.query(`
        UPDATE procurement_catalog SET ai_assessment='{"verdict":"review"}'
        WHERE source='icetrade' AND external_id=$1 RETURNING id
      `, [externalId + '1'])
      assert.ok(await reconcileSupplyOnlyApprovals())
      assert.equal((await pool.query('SELECT ai_assessment FROM procurement_catalog WHERE id=$1', [renewal.id])).rows[0].ai_assessment.verdict, 'skip')
      const initial = await pool.query('SELECT * FROM procurement_telegram_outbox')
      assert.equal(initial.rowCount, 1)
      const sent: { chat_id: string; text: string }[] = []
      const telegram: typeof fetch = async (_url, init) => {
        sent.push(JSON.parse(String(init?.body)))
        return sent.length === 1
          ? Response.json({ ok: false, parameters: { retry_after: 60 } }, { status: 429 })
          : Response.json({ ok: true, result: { message_id: 42 } })
      }
      let analyses = 0
      const assess = async (tender: AdvisorTender) => {
        assert.equal(tender.description, 'Миграция данных из старой CRM.')
        analyses++
        return 'ИИ-оценка: Стоит взять в работу\nПочему: Профильное внедрение'
      }
      const deliver = () => deliverTelegramNotification('test-token', '-100123', telegram, assess)
      await deliver()
      await deliver()
      assert.equal(sent.length, 1)
      const failed = (await pool.query('SELECT attempts,sent_at FROM procurement_telegram_outbox')).rows[0]
      assert.deepEqual(failed, { attempts: 1, sent_at: null })
      await pool.query('UPDATE procurement_telegram_outbox SET next_attempt_at=now()')
      await deliver()
      await deliver()
      assert.equal(sent.length, 2)
      assert.equal(analyses, 0)
      assert.equal(sent[1].chat_id, '-100123')
      assert.match(sent[1].text, /Внедрение CRM/)
      assert.match(sent[1].text, /ИИ-оценка: Стоит взять в работу\nПочему: Профильное внедрение/)
      assert.ok((await pool.query('SELECT sent_at FROM procurement_telegram_outbox')).rows[0].sent_at)

      const reviewed = (await pool.query('SELECT id FROM procurement_catalog WHERE external_id=$1 LIMIT 1', [externalId])).rows[0]
      await queueCatalogAssessment(reviewed.id)
      assert.ok(await processCatalogAssessment(async () => {
        throw new CloudAssessmentUnavailable(Date.now() + 90_000)
      }))
      const retrying = (await pool.query('SELECT ai_assessment,ai_error,ai_next_attempt_at FROM procurement_catalog WHERE id=$1', [reviewed.id])).rows[0]
      assert.equal(retrying.ai_assessment.verdict, 'review')
      assert.ok(retrying.ai_error)
      assert.ok(retrying.ai_next_attempt_at.getTime() > Date.now())
      await queueCatalogAssessment(reviewed.id)
      assert.ok(await processCatalogAssessment(async () => {
        await pool.query("UPDATE procurement_catalog SET delivery_terms='До 30.04.2027' WHERE id=$1", [reviewed.id])
        return { verdict: 'skip', reason: 'Ответ по прежнему сроку поставки', check: 'Состав работ' }
      }))
      assert.equal((await pool.query('SELECT ai_assessment FROM procurement_catalog WHERE id=$1', [reviewed.id])).rows[0].ai_assessment.verdict, 'review')
      assert.ok(await processCatalogAssessment(async (tender) => {
        assert.equal(tender.deliveryTerms, 'До 30.04.2027')
        return { verdict: 'needs_details', reason: 'Надо уточнить условия', check: 'Доступ к API' }
      }))
      assert.equal((await pool.query('SELECT ai_assessment FROM procurement_catalog WHERE id=$1', [reviewed.id])).rows[0].ai_assessment.verdict, 'needs_details')
      assert.equal((await pool.query('SELECT * FROM procurement_telegram_outbox')).rowCount, 1)

      await pool.query('UPDATE procurement_telegram_outbox SET sent_at=NULL, assessment=NULL')
      await deliverTelegramNotification('test-token', '-100123', telegram, async () => {
        throw new CloudAssessmentUnavailable(Date.now() + 60_000)
      })
      assert.match(sent[2].text, /Предварительная оценка по правилам/)
      assert.ok((await pool.query('SELECT sent_at FROM procurement_telegram_outbox')).rows[0].sent_at)
      await pool.query('UPDATE procurement_telegram_outbox SET assessment_retry_at=now()')
      await deliverTelegramNotification('test-token', '-100123', async (url, init) => {
        assert.match(String(url), /\/editMessageText$/)
        const edit = JSON.parse(String(init?.body))
        assert.equal(edit.message_id, 42)
        assert.match(edit.text, /ИИ-оценка: Стоит взять в работу/)
        return Response.json({ ok: true })
      }, assess)
      assert.equal((await pool.query('SELECT assessment_retry_at FROM procurement_telegram_outbox')).rows[0].assessment_retry_at, null)
    } finally {
      config.telegramBotToken = token
      await pool.end()
    }
  },
)

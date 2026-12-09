import { sourceHttpError } from '../src/tenders/source-response'
import { createServer } from 'node:http'
import { fetchTenderHtml } from '../src/tenders/tender-import.service'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  parseListing,
  dateOnly,
  parseDetails,
  parseIcetradeCardFields,
  isTerminal,
  aggregateStatuses,
  discoveryFrom,
  listingUrl,
} from '../src/catalog/catalog.parser'
const fixture = (name: string) =>
  readFileSync(`${__dirname}/fixtures/${name}.html`, 'utf8')
for (const source of ['goszakupki', 'icetrade'] as const) {
  test(`${source}: actual HAR listing and detail`, () => {
    const page = parseListing(
      fixture(`${source}-listing`),
      source,
      listingUrl(source, '2026-09-01'),
    )
    assert.ok(page.items.length >= 20)
    assert.ok(page.nextUrl)
    const item = page.items.find((i) =>
      i.url.includes(source === 'goszakupki' ? '3895140' : '1418006'),
    )!
    assert.equal(item.price, 34104)
    assert.equal(item.currency, 'BYN')
    assert.equal(item.deadline, '2026-12-03')
    const detail = parseDetails(fixture(`${source}-detail`), source)
    assert.equal(detail.status, 'Подача предложений')
    assert.equal(detail.published, '2026-12-01')
    assert.equal(detail.region, 'г. Минск')
    assert.equal(detail.funding, 'Закупки за собственные средства')
    assert.match(detail.industry, /Информационные технологии/)
    assert.match(detail.description ?? '', /Услуга по предоставлению доступа к серверу обновлений/)
    assert.match(detail.deliveryTerms ?? '', /07\.12\.2026 по 11\.12\.2026/)
    if (source === 'icetrade')
      assert.equal(detail.procedure, 'Запрос о предоставлении сведений')
  })
}
test('ICETRADE captures the actual short description and omits surrounding card data', () => {
  const html = readFileSync(`${__dirname}/../../dom icetrade.html`, 'utf8')
  const { description } = parseIcetradeCardFields(html)
  assert.match(description ?? '', /закупка услуг по разработке и внедрению программного обеспечения/i)
  assert.doesNotMatch(description ?? '', /Фамилии, имена и отчества/)
})
test('ICETRADE keeps different delivery terms associated with their lots', () => {
  const html = `<div id="auctBlockCont"><table id="lots_list">
    <tr id="lotRow1"><td>1</td><td>Поставка</td></tr>
    <tr class="lotSubRow"><th>Срок поставки</th><td>В течение<br>10 рабочих дней</td></tr>
    <tr id="lotRow2"><td>2</td><td>Интеграция</td></tr>
    <tr class="lotSubRow"><th>Срок выполнения работ:</th><td>До 15.01.2027</td></tr>
  </table></div>`
  assert.equal(parseIcetradeCardFields(html).deliveryTerms, 'Лот 1: В течение 10 рабочих дней\nЛот 2: До 15.01.2027')
})
test('terminal states are explicit, not inferred from deadline', () => {
  for (const s of ['Отменен', 'Отменён', 'Признан несостоявшимся', 'Завершен', 'Завершен без выбора', 'Закупка завершена', '  ЗАВЕРШЁН  '])
    assert.equal(isTerminal(s), true)
  for (const s of [
    'Ожидание торгов',
    'Подписание договора',
    'Различен по лотам',
    'Победитель выбран',
  ])
    assert.equal(isTerminal(s), false)
  assert.equal(
    aggregateStatuses(['Отменен', 'Подача предложений']),
    'Различен по лотам',
  )
  assert.equal(
    isTerminal(aggregateStatuses(['Отменен', 'Признан несостоявшимся'])),
    true,
  )
  assert.equal(aggregateStatuses(['Завершен', 'Отменен']), 'Все лоты завершены')
  assert.equal(aggregateStatuses(['Завершен', 'Подписание договора']), 'Различен по лотам')
  assert.throws(() => aggregateStatuses([]))
})
test('Minsk month and backfill handle timezone and end-of-month', () => {
  assert.equal(
    discoveryFrom(false, new Date('2026-11-30T22:00:00Z')),
    '2026-12-01',
  )
  assert.equal(
    discoveryFrom(true, new Date('2026-05-31T12:00:00Z')),
    '2026-02-28',
  )
})
test('unexpected HTML is an error, never a successful empty scan', () => {
  assert.throws(() =>
    parseListing(
      '<html>Войдите</html>',
      'icetrade',
      listingUrl('icetrade', '2026-09-01'),
    ),
  )
  assert.throws(() => parseDetails('<html>Ошибка</html>', 'goszakupki'))
})

test('DATE stays on the same calendar day in PostgreSQL serialization', () => {
  assert.equal(dateOnly(new Date(2026, 11, 1)), '2026-12-01')
  assert.equal(dateOnly('2026-12-03'), '2026-12-03')
  assert.equal(dateOnly(null), null)
})

test('cancel interrupts a pending HTTP request without waiting for the timeout', async () => {
  let received!: () => void
  const requestReceived = new Promise<void>((resolve) => {
    received = resolve
  })
  const server = createServer(() => {
    received()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as { port: number }
  const controller = new AbortController()
  const pending = fetchTenderHtml(
    `http://127.0.0.1:${address.port}/`,
    controller.signal,
  )
  const rejected = assert.rejects(
    pending,
    (error) => error instanceof Error && error.name === 'AbortError',
  )
  try {
    await requestReceived
    controller.abort(new DOMException('Stopped', 'AbortError'))
    await rejected
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('blocked HTML is identified even with a successful HTTP status', () => {
  const html =
    '<html><title>Access denied</title><body>Доступ к сайту ограничен для пользователей из вашего региона. Если вы используете VPN, попробуйте отключить его.</body></html>'
  assert.throws(
    () => parseListing(html, 'icetrade', listingUrl('icetrade', '2026-09-01')),
    (e: unknown) => (e as { code: string }).code === 'SOURCE_REGION_BLOCKED',
  )
  assert.throws(
    () =>
      parseListing(
        '<html><title>Service maintenance</title><body>Unavailable</body></html>',
        'goszakupki',
        listingUrl('goszakupki', '2026-09-01'),
      ),
    /Service maintenance/,
  )
})

test('HTTP body diagnostics distinguish region blocking and decode compressed responses', async () => {
  const { gzipSync, brotliCompressSync, deflateSync } =
    await import('node:zlib')
  const html = '<html><title>Закупки</title><body>Тестовая выдача</body></html>'
  const server = createServer((req, res) => {
    if (req.url === '/blocked') {
      res.writeHead(403, { 'Content-Type': 'text/html' })
      res.end(
        '<html><title>Access denied</title><body>Доступ к сайту ограничен для пользователей из вашего региона</body></html>',
      )
      return
    }
    const encoding = req.url!.slice(1)
    const compress =
      encoding === 'gzip'
        ? gzipSync
        : encoding === 'br'
          ? brotliCompressSync
          : deflateSync
    res.writeHead(200, {
      'Content-Encoding': encoding,
      'Content-Type': 'text/html; charset=utf-8',
    })
    res.end(compress(Buffer.from(html)))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as { port: number }
  const base = `http://127.0.0.1:${address.port}`
  try {
    for (const encoding of ['gzip', 'br', 'deflate'])
      assert.equal(await fetchTenderHtml(base + '/' + encoding), html)
    await assert.rejects(
      fetchTenderHtml(base + '/blocked'),
      (e: unknown) => (e as { code: string }).code === 'SOURCE_REGION_BLOCKED',
    )
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('Verification page is a browser check, not a missing tender table', () => {
  assert.throws(
    () =>
      parseListing(
        '<html><title>Verification</title><body><script>void 0</script></body></html>',
        'icetrade',
        listingUrl('icetrade', '2026-09-01'),
      ),
    (e: unknown) => (e as { code: string }).code === 'SOURCE_BROWSER_CHECK',
  )
})

test('captcha mentions in a normal page do not imply a browser challenge', () => {
  const html = '<html><title>icetrade.by-Главная</title><body>Captcha <div hidden>captcha</div><table id="auctions-list"><tr><td>Нет закупок</td></tr></table></body></html>'
  assert.doesNotThrow(() => parseListing(html, 'icetrade', listingUrl('icetrade', '2026-09-01')))
  for (const body of ['<title>CAPTCHA</title>', '<title>Verification</title>', '<title>Проверка</title><body>Verify you are human</body>']) {
    assert.throws(() => parseListing(body, 'icetrade', listingUrl('icetrade', '2026-09-01')),
      (error: unknown) => (error as {code: string}).code === 'SOURCE_BROWSER_CHECK')
  }
})

test('verification widgets in procurement layouts do not override real tables or lot statuses', () => {
  for (const source of ['icetrade', 'goszakupki'] as const) {
    for (const kind of ['listing', 'detail']) {
      const original = readFileSync(`${__dirname}/fixtures/${source}-${kind}.html`, 'utf8')
      const html = '<html><body><div>Проверка браузера · Checking your browser</div><div hidden>Verify you are human</div>' + original + '</body></html>'
      assert.doesNotThrow(() => kind === 'listing'
        ? parseListing(html, source, listingUrl(source, '2026-09-01'))
        : parseDetails(html, source))
    }
  }
})

test('HTTP denial preserves region/check diagnostics and otherwise remains an unexplained 403', () => {
  for (const [html, expected] of [
    ['<title>Forbidden</title>', 'SOURCE_HTTP_403'],
    ['<title>Verification</title>', 'SOURCE_BROWSER_CHECK'],
    ['<body>Доступ к сайту ограничен для вашего региона</body>', 'SOURCE_REGION_BLOCKED'],
  ]) {
    const error = sourceHttpError(html, 403, 'https://icetrade.by/search/auctions?token=secret') as Error & { code: string; diagnostics: unknown }
    assert.equal(error.code, expected)
    assert.doesNotMatch(JSON.stringify(error.diagnostics), /secret/)
  }
})

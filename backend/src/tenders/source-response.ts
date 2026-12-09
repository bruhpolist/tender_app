import { load } from 'cheerio'

export function pageSummary(html: string) {
  const $ = load(html)
  const title = $('title').text().replace(/\s+/g, ' ').trim().slice(0, 180)
  $('script,style,noscript,[hidden],[aria-hidden="true"],template').remove()
  $('[style]').each((_, element) => {
    if (/(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test($(element).attr('style') ?? '')) $(element).remove()
  })
  const text = $('body').text().replace(/\s+/g, ' ').trim()
  return { title, bytes: Buffer.byteLength(html), text }
}
export function assertTenderPage(html: string) {
  const summary = pageSummary(html)
  const $ = load(html)
  // Shared layouts may include verification widgets even on real procurement pages.
  const hasTenderContent = Boolean(
    $('#auctions-list').find('tr').length ||
    $('table').filter((_, table) => /Номер закупки/i.test($(table).find('th').text())).length ||
    $('[id^="lotRow"], .lot-status').length ||
    $('#auctBlockCont').find('table').length ||
    $('tr').filter((_, row) => {
      const cells = $(row).children('th,td')
      return cells.length === 2 && /^Статус(?: процедуры| закупки)?\s*:?$/i.test(cells.eq(0).text().trim()) && Boolean(cells.eq(1).text().trim())
    }).length
  )
  let code = '',
    message = ''
  if (
    /доступ к сайту ограничен.*регион|access.*restricted.*region/i.test(
      summary.text,
    )
  ) {
    code = 'SOURCE_REGION_BLOCKED'
    message =
      'Площадка ограничила доступ из региона исходящего IP сервера. Отключите VPN на компьютере, где работает API, и повторите запуск.'
  } else if (
    /access denied|доступ (?:запрещ[её]н|ограничен)|доступ к странице был заблокирован|403 forbidden/i.test(
      summary.title + ' ' + summary.text,
    )
  ) {
    code = 'SOURCE_ACCESS_DENIED'
    message =
      'Площадка вернула страницу запрета доступа вместо закупок. Проверьте доступ с компьютера, где запущен API.'
  } else if (
    /^(?:verification|just a moment(?:\.{3})?)$/i.test(summary.title) ||
    /captcha/i.test(summary.title) ||
    /just a moment|checking your browser|проверка браузера|verify you are human/i.test(
      summary.title + ' ' + (hasTenderContent ? '' : summary.text.slice(0, 1800)),
    )
  ) {
    code = 'SOURCE_BROWSER_CHECK'
    message =
      'Площадка вернула проверку браузера вместо закупок; серверный запрос не получил данные.'
  }
  if (code)
    throw Object.assign(new Error(message), {
      code,
      statusCode: 502,
      page: { title: summary.title, bytes: summary.bytes },
    })
}
export function unexpectedTenderPage(html: string) {
  const { title, bytes } = pageSummary(html)
  return Object.assign(
    new Error(
      `Не найдена таблица выдачи. Получена страница «${title || 'без заголовка'}» (${bytes} байт).`,
    ),
    { code: 'SOURCE_UNEXPECTED_HTML', page: { title, bytes } },
  )
}

// Keep HTTP denial distinct from parsing failures and expose no cookies or tokens.
export function sourceHttpError(html: string, status: number, address: string) {
  const summary = pageSummary(html)
  const url = new URL(address)
  const diagnostics = { response: { status, url: url.origin + url.pathname } }
  try { assertTenderPage(html) } catch (error) {
    return Object.assign(error as Error, { diagnostics })
  }
  return Object.assign(new Error(status === 403
    ? 'Площадка отказала фоновому браузеру: HTTP 403. По этому ответу нельзя определить, связан ли отказ с IP, сессией или режимом браузера.'
    : `Источник вернул HTTP ${status}`), {
    code: `SOURCE_HTTP_${status}`, statusCode: 502,
    page: { title: summary.title, bytes: summary.bytes }, diagnostics,
  })
}

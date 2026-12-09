import {
  assertTenderPage,
  unexpectedTenderPage,
} from '../tenders/source-response'
import { load, type CheerioAPI } from 'cheerio'

export type Source = 'icetrade' | 'goszakupki'
export type Listing = {
  externalId: string
  url: string
  number: string
  title: string
  customer: string
  price: number | null
  currency: string
  deadline: string | null
  status: string | null
  procedure: string | null
  funding: string | null
}
export type Details = {
  description: string | null
  deliveryTerms: string | null
  status: string
  lotStatuses: string[]
  published: string | null
  deadline: string | null
  region: string | null
  funding: string | null
  complaint: string | null
  procedure: string | null
  industry: string
  linkedUrl: string | null
}
export const clean = (s: string) =>
  s
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
export const date = (s: string) => {
  const m = s.match(/\b(\d{2})\.(\d{2})\.(\d{4})\b/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}
// PostgreSQL DATE is parsed as local midnight by pg; serialize its calendar date, not its UTC day.
export function dateOnly(value: unknown): string | null {
  if (!value) return null
  if (value instanceof Date)
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  return String(value).slice(0, 10)
}
export function isTerminal(status: string) {
  if (/^(?:заверш[её]н(?: без выбора)?|закупка завершена|все лоты завершены|все лоты отменены или признаны несостоявшимися)$/i.test(clean(status))) return true
  return /^(?:отмен[её]н[аоы]?|признан[аоы]? несостоявш(?:имся|ейся|имися))$/i.test(
    clean(status),
  )
}
export function aggregateStatuses(statuses: string[]) {
  const unique = [...new Set(statuses.map(clean).filter(Boolean))]
  if (!unique.length)
    throw new Error(
      'Не удалось определить статус закупки: разметка карточки изменилась или недоступна',
    )
  // A mixed tender is still monitored unless EVERY lot has a terminal outcome.
  if (unique.length === 1) return unique[0]
  return unique.every(isTerminal)
    ? 'Все лоты завершены'
    : 'Различен по лотам'
}
export function parseListing(html: string, source: Source, pageUrl: string) {
  assertTenderPage(html)
  const $ = load(html)
  const items: Listing[] = []
  const table =
    source === 'icetrade'
      ? $('#auctions-list')
      : $('table')
          .filter((_, el) => $(el).find('th').text().includes('Номер закупки'))
          .first()
  if (!table.length) throw unexpectedTenderPage(html)
  table.find('tr').each((_, tr) => {
    const cells = $(tr).children('td')
    if (cells.length < 6) return
    const a = cells
      .eq(source === 'icetrade' ? 0 : 1)
      .find('a[href*="/view/"]')
      .first()
    const href = a.attr('href')
    if (!href) return
    const url = new URL(href, pageUrl)
    const externalId = url.pathname.match(/\/view\/(\d+)/)?.[1]
    if (!externalId) return
    const priceText = clean(cells.eq(source === 'icetrade' ? 4 : 5).text())
    const priceValue = priceText.replace(/[^\d.,]/g, '').replace(',', '.')
    const customerCell = cells.eq(source === 'icetrade' ? 1 : 1).clone()
    customerCell.find('a').remove()
    const procCell = cells.eq(2).clone()
    procCell.find('span').remove()
    items.push({
      externalId,
      url: url.toString(),
      number: clean(cells.eq(source === 'icetrade' ? 3 : 0).text())
        .split(/в (?:ГИАС|ИС)/)[0]
        .trim(),
      title: clean(a.text()),
      customer: clean(customerCell.text()),
      price:
        priceValue && Number.isFinite(Number(priceValue))
          ? Number(priceValue)
          : null,
      currency: priceText.match(/\b(?:BYN|USD|EUR|RUB)\b/)?.[0] ?? '',
      deadline: date(cells.eq(source === 'icetrade' ? 5 : 4).text()),
      status:
        source === 'goszakupki' ? clean(cells.eq(3).text()) || null : null,
      procedure: source === 'goszakupki' ? clean(procCell.text()) : null,
      funding:
        source === 'goszakupki' && cells.eq(2).text().includes('собст.')
          ? 'Закупки за собственные средства'
          : null,
    })
  })
  let nextUrl: string | null = null
  const pageKey = source === 'icetrade' ? 'p' : 'page'
  const current = Number(new URL(pageUrl).searchParams.get(pageKey) || 1)
  $('a[href]').each((_, a) => {
    try {
      const u = new URL($(a).attr('href')!, pageUrl)
      if (
        u.origin === new URL(pageUrl).origin &&
        u.pathname === new URL(pageUrl).pathname &&
        Number(u.searchParams.get(pageKey)) === current + 1
      )
        nextUrl = u.toString()
    } catch {
      /* non URL link */
    }
  })
  if (
    !items.length &&
    !/ничего не найдено|нет (?:данных|закупок|результатов)|результат[а-я]* не найден|no results/i.test(
      table.text() + $('body').text(),
    )
  )
    throw new Error(
      'Пустая таблица без признака пустой выдачи; сбор остановлен для проверки',
    )
  return { items, nextUrl }
}
function cardDescription($: CheerioAPI, source: Source) {
  const summary = source === 'icetrade'
    ? $('.af-title').children('td.afv')
    : $('tr, li.list-group-item').filter((_, row) => {
        const label = $(row).children('th,td,b').first()
        return /^(?:Краткое )?Описание (?:предмета )?закупки\s*:?$/i.test(clean(label.text()))
      }).children('td:last-child, span')
  const lots = source === 'icetrade'
    ? $('#lots_list tr[id^="lotRow"]').children('td:nth-child(2)')
    : $('#lotsList .lot-description')
  const parts = [...summary.toArray(), ...lots.toArray()]
    .map((node) => clean($(node).clone().find('script,style').remove().end().text()))
    .filter(Boolean)
  return [...new Set(parts)].join('\n').slice(0, 32_000) || null
}

function cardDeliveryTerms($: CheerioAPI) {
  const entries = $('tr, li.list-group-item').toArray().flatMap((element) => {
    const row = $(element)
    const cells = row.children('td')
    const labels = row.children('th, b').add(cells.length === 2 ? cells.first() : [])
    const label = labels.filter((_, node) =>
      /^(?:общий\s+)?срок(?:и)?\s+(?:поставки|выполнения работ|оказания услуг|исполнения (?:договора|обязательств))(?=[\s:(]|$)/iu
        .test(clean($(node).text())),
    ).first()
    if (!label.length) return []
    const value = label.next('td, span').clone()
    value.find('br').replaceWith(' ')
    const term = clean(value.text())
    if (!term) return []
    const gosLot = row.closest('tr.lot-inf').prevAll('tr.lot-row').first().find('.lot-num').text()
    const iceLot = row.is('tr.lotSubRow')
      ? row.prevAll('tr[id^="lotRow"]').first().children('td').first().text()
      : ''
    return [{ term, lot: clean(gosLot || iceLot) }]
  })
  const distinguishLots = new Set(entries.map(({ lot }) => lot)).size > 1
  return [...new Set(entries.map(({ term, lot }) =>
    distinguishLots && lot ? `Лот ${lot}: ${term}` : term,
  ))].join('\n') || null
}

export function parseIcetradeCardFields(html: string) {
  assertTenderPage(html)
  const $ = load(html)
  if (!$('#auctBlockCont, #lots_list').length) throw unexpectedTenderPage(html)
  return { description: cardDescription($, 'icetrade'), deliveryTerms: cardDeliveryTerms($) }
}

export function parseDetails(html: string, source: Source): Details {
  assertTenderPage(html)
  const $ = load(html)
  const fields: Array<[string, string]> = []
  $('tr').each((_, tr) => {
    const c = $(tr).children('th,td')
    if (c.length === 2)
      fields.push([clean(c.eq(0).text()), clean(c.eq(1).text())])
  })
  $('li.list-group-item').each((_, li) => {
    fields.push([
      clean($(li).find('b').text()),
      clean($(li).find('span').text()),
    ])
  })
  const field = (re: RegExp) => fields.find(([k]) => re.test(k))?.[1] ?? ''
  const lotStatuses: string[] = []
  if (source === 'icetrade')
    $('[id^="lotRow"]').each((_, tr) => {
      const c = $(tr).children('td')
      if (c.length >= 4) lotStatuses.push(clean(c.eq(3).text()))
    })
  else
    $('.lot-status').each((_, el) => {
      lotStatuses.push(clean($(el).text()))
    })
  const overall = field(/^Статус(?: процедуры| закупки)?\s*:?(?:$)/i)
  const status = overall || aggregateStatuses(lotStatuses)
  const address = field(
    /Место нахождения закупающей|Наименование, место нахождения.*закупающей/i,
  )
  const regions: Array<[RegExp, string]> = [
    [/Брестск(?:ая|ой) обл/i, 'Брестская область'],
    [/Витебск(?:ая|ой) обл/i, 'Витебская область'],
    [/Гомельск(?:ая|ой) обл/i, 'Гомельская область'],
    [/Гродненск(?:ая|ой) обл/i, 'Гродненская область'],
    [/Минск(?:ая|ой) обл/i, 'Минская область'],
    [/Могил[её]вск(?:ая|ой) обл/i, 'Могилевская область'],
    [/г\.?\s*Минск\b|г\.?\s*Минск(?=,|\s|$)/i, 'г. Минск'],
  ]
  const region =
    field(/^Область заказчика|^Регион/i) ||
    regions.find(([re]) => re.test(address))?.[1] ||
    null
  const fundingValues = fields
    .filter(([k]) => /Источник финансирования/i.test(k))
    .map(([, v]) => v)
  const funding =
    [
      ...new Set(
        fundingValues.flatMap((v) => {
          const out: string[] = []
          if (/собственн/i.test(v)) out.push('Закупки за собственные средства')
          if (/бюджет|государственн/i.test(v))
            out.push('Государственные закупки')
          return out
        }),
      ),
    ].join('; ') || null
  const linkedUrl =
    $('a[href]')
      .toArray()
      .map((a) => $(a).attr('href')!)
      .find((u) =>
        source === 'goszakupki'
          ? /icetrade\.by\/tenders\/all\/view\/\d+/.test(u)
          : /goszakupki\.by\/.*\d+/.test(u),
      ) ?? null
  return {
    description: cardDescription($, source),
    deliveryTerms: cardDeliveryTerms($),
    status,
    lotStatuses,
    published: date(field(/Дата размещения/i)),
    deadline: date(field(/Дата окончания приема|Срок.*подачи/i)),
    region,
    funding,
    complaint: field(/^Статус жалоб|^Жалобы/i) || null,
    procedure:
      field(/^Вид процедуры/i) ||
      (source === 'icetrade'
        ? clean(
            $('#auctBlockCont table').first().find('tr.fst b').first().text(),
          ) || null
        : null),
    industry: field(/^Отрасль/i),
    linkedUrl,
  }
}
export function minskDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Minsk' }).format(
    now,
  )
}
export function discoveryFrom(initial: boolean, now = new Date()) {
  const day = minskDate(now)
  if (!initial) return day.slice(0, 7) + '-01'
  const d = new Date(day + 'T12:00:00Z')
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 3, 1))
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate()
  target.setUTCDate(Math.min(d.getUTCDate(), last))
  return target.toISOString().slice(0, 10)
}
export function listingUrl(source: Source, from: string, archive = false) {
  const formatted = from.split('-').reverse().join('.')
  const u = new URL(
    source === 'goszakupki'
      ? 'https://goszakupki.by/tenders/posted'
      : `https://icetrade.by/search/${archive ? 'aucArchive' : 'auctions'}`,
  )
  if (source === 'goszakupki') {
    u.searchParams.set(
      'TendersSearch[industry]',
      '105,106,107,108,109,110,111,112,113,114,115',
    )
    u.searchParams.set('TendersSearch[created_from]', formatted)
  } else {
    u.searchParams.set('industries', '105.106-115')
    u.searchParams.set('created_from', formatted)
    u.searchParams.set('sort', 'num:desc')
    u.searchParams.set('onPage', '100')
    u.searchParams.set('sbm', '1')
    for (const id of ['1', '2']) u.searchParams.set(`zakup_type[${id}]`, '1')
    for (const type of [
      'Trade',
      'eTrade',
      'socialOrder',
      'singleSource',
      'Auction',
      'Request',
      'contractingTrades',
      'negotiations',
      'Other',
      'Limited',
      'twoStageFirst',
      'twoStageSecond',
      'Marketing',
      'MarketingForPrice',
    ])
      u.searchParams.set(`t[${type}]`, '1')
    for (const r of ['1', '2', '3', '4', '5', '6', '7'])
      u.searchParams.set(`r[${r}]`, r)
  }
  return u.toString()
}

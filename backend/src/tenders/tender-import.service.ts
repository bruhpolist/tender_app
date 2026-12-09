import { assertTenderPage } from './source-response'
import { createGunzip, createInflate, createBrotliDecompress } from 'zlib'
import type { z } from 'zod'
import { randomUUID } from 'crypto'
import { lookup as systemDnsLookup } from 'dns'
import { Resolver } from 'dns/promises'
import { request as httpRequest } from 'http'
import { request as httpsRequest } from 'https'
import type { tenderImportSchema } from './tender.schema'

type ImportPayload = z.infer<typeof tenderImportSchema>
type RequestDiagnostics = {
  stage: string
  url: string
  hostname: string
  protocol: string
  rejectUnauthorized: boolean
  redirectCount: number
  startedAt: string
  elapsedMs?: number
  dns?: Record<string, unknown>
  socket?: Record<string, unknown>
  response?: Record<string, unknown>
  events: string[]
}
type DnsLookupOptions = { family?: number | 'IPv4' | 'IPv6'; all?: boolean }
type DnsLookupCallback = (error: NodeJS.ErrnoException | null, address: string, family: number) => void

const fallbackDnsResolver = new Resolver()
fallbackDnsResolver.setServers(['1.1.1.1', '8.8.8.8'])

export type ParsedTenderPayload = {
  customer: string
  deadline: string
  deadlineTime: string
  submissionMethod: string
  title: string
  declaredPrice: number
  preferredPrice: number
  ourPrice: number
  documents: string
  tenderUrl: string
  tenderSource: 'icetrade' | 'goszakupki'
  technicalProposal: string
  reduction: boolean
  isReady: boolean
  documentsReady: boolean
  workflowStatus: 'in_progress'
  outcomeReason: string
  outcomeCompetitor: string
  assigneeUserId: null
  status: 'active'
  description: string
  implementationDeadline: string
  providedDocuments: Array<{ name: string; href: string }>
  checklist: Array<{ id: string; title: string; checked: boolean }>
}

export async function parseTenderFromUrl({ source, url, html: providedHtml }: ImportPayload): Promise<ParsedTenderPayload> {
  const normalizedUrl = url.trim()
  const html = providedHtml?.trim() || (await fetchTenderHtml(normalizedUrl))
  const pageUrl = normalizedUrl || extractTenderUrlFromHtml(html)
  const resolvedSource = detectTenderSource(pageUrl) ?? detectTenderSourceFromHtml(html) ?? source
  const parsed = resolvedSource === 'icetrade'
    ? parseIcetrade(html, pageUrl, resolvedSource)
    : parseGoszakupki(html, pageUrl, resolvedSource)

  if (!parsed.customer || !parsed.deadline) {
    throw createTenderParseError(html, pageUrl, resolvedSource, parsed)
  }

  return parsed
}

function detectTenderSource(url: string) {
  if (!url) return null

  const hostname = new URL(url).hostname.toLowerCase()

  if (hostname.includes('goszakupki.by')) return 'goszakupki'
  if (hostname.includes('icetrade.by')) return 'icetrade'

  return null
}

function detectTenderSourceFromHtml(html: string) {
  const normalizedHtml = html.toLowerCase()

  if (normalizedHtml.includes('goszakupki.by') || normalizedHtml.includes('lot-description')) {
    return 'goszakupki'
  }

  if (normalizedHtml.includes('icetrade.by') || normalizedHtml.includes('lots_list')) {
    return 'icetrade'
  }

  return null
}

function extractTenderUrlFromHtml(html: string) {
  const candidates = [
    html.match(/\bREQUEST_FROM["'][^>]*\bvalue=["']([^"']+)["']/i)?.[1],
    html.match(/<form\b[^>]*\baction=["']([^"']*\/tenders\/all\/view\/\d+[^"']*)["']/i)?.[1],
    html.match(/\bhref=["']([^"']*\/tenders\/all\/view\/\d+[^"']*)["']/i)?.[1],
    html.match(/https?:\/\/icetrade\.by\/tenders\/all\/view\/\d+/i)?.[0],
    html.match(/\/tenders\/all\/view\/\d+/i)?.[0],
  ]

  for (const candidate of candidates) {
    const url = normalizeExtractedTenderUrl(candidate)
    if (url) return url
  }

  return ''
}

function normalizeExtractedTenderUrl(value?: string) {
  if (!value) return ''

  const decoded = decodeHtml(value.trim())
  try {
    return new URL(decoded, 'https://icetrade.by').toString()
  } catch {
    return ''
  }
}

export async function fetchTenderHtml(url: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  let lastError: unknown = null

  for (const candidateUrl of getRequestCandidates(url)) {
    const rejectUnauthorized = !shouldSkipCertificateCheck(candidateUrl)

    try {
      return await fetchTenderHtmlWithGet(candidateUrl, rejectUnauthorized, 0, signal)
    } catch (error) {
      signal?.throwIfAborted()
      lastError = error

      if (!rejectUnauthorized || !isCertificateError(error)) {
        continue
      }

      try {
        return await fetchTenderHtmlWithGet(candidateUrl, false, 0, signal)
      } catch (fallbackError) {
        signal?.throwIfAborted()
        lastError = fallbackError
      }
    }
  }

  throw normalizeRequestError(lastError)
}

function fetchTenderHtmlWithGet(url: string, rejectUnauthorized = true, redirectCount = 0, signal?: AbortSignal): Promise<string> {
  if (redirectCount > 5) {
    return Promise.reject(Object.assign(new Error('Too many redirects while fetching tender page'), { statusCode: 502 }))
  }

  return new Promise((resolve, reject) => {
    const requestUrl = new URL(url)
    const startedAt = Date.now()
    const diagnostics: RequestDiagnostics = {
      stage: 'request:init',
      url,
      hostname: requestUrl.hostname,
      protocol: requestUrl.protocol,
      rejectUnauthorized,
      redirectCount,
      startedAt: new Date(startedAt).toISOString(),
      events: [],
    }
    const requestFn = requestUrl.protocol === 'http:' ? httpRequest : httpsRequest
    const req = requestFn(
      requestUrl,
      {
        method: 'GET',
        signal,
        family: 4,
        lookup: (hostname: string, options: DnsLookupOptions, callback: DnsLookupCallback) =>
          lookupWithDnsFallback(hostname, options, callback, diagnostics),
        ...(requestUrl.protocol === 'https:' ? { rejectUnauthorized } : {}),
        headers: getBrowserLikeHeaders(url),
      },
      (res) => {
        diagnostics.stage = 'response:headers'
        diagnostics.response = {
          statusCode: res.statusCode ?? 0,
          statusMessage: res.statusMessage,
          location: res.headers.location,
          contentType: res.headers['content-type'],
          contentLength: res.headers['content-length'],
        }
        const statusCode = res.statusCode ?? 0
        const location = res.headers.location

        if (statusCode >= 300 && statusCode < 400 && location) {
          res.resume()
          diagnostics.events.push(`redirect:${statusCode}:${location}`)
          resolve(fetchTenderHtmlWithGet(new URL(location, requestUrl).toString(), rejectUnauthorized, redirectCount + 1, signal))
          return
        }

        diagnostics.stage = 'response:body'
        res.on('error', reject)
        const encoding=String(res.headers['content-encoding'] ?? '').toLowerCase()
        const decoder=encoding==='gzip'?createGunzip():encoding==='deflate'?createInflate():encoding==='br'?createBrotliDecompress():null
        const stream=decoder?res.pipe(decoder):res
        stream.on('error',reject)
        stream.setEncoding('utf8')
        let body = ''
        stream.on('data', (chunk) => {
          body += chunk
        })
        stream.on('end', () => {
          diagnostics.stage = 'response:end'
          diagnostics.elapsedMs = Date.now() - startedAt
          diagnostics.response = {
            ...diagnostics.response,
            bodyLength: body.length,
          }
          try {
            assertTenderPage(body)
            if(statusCode < 200 || statusCode >= 300)throw createHttpStatusError(statusCode,diagnostics)
            resolve(body)
          } catch(error) {reject(Object.assign(error as Error,{diagnostics}))}
        })
      },
    )

    // Bound DNS/connect/TLS as well as an already-connected socket's idle time.
    const requestDeadline = setTimeout(() => {
      req.destroy(createTenderRequestError('Tender page request timed out', { code: 'ETIMEDOUT' }, diagnostics))
    }, 45000)
    req.once('close', () => clearTimeout(requestDeadline))

    req.on('socket', (socket) => {
      diagnostics.stage = 'socket:assigned'
      diagnostics.events.push('socket:assigned')
      socket.on('lookup', (error, address, family, host) => {
        const lookupError = error as NodeJS.ErrnoException | null
        diagnostics.events.push(lookupError ? `socket:lookup:error:${lookupError.code}` : `socket:lookup:${address}:${family}`)
        diagnostics.dns = {
          ...diagnostics.dns,
          socketHost: host,
          socketAddress: address,
          socketFamily: family,
          socketErrorCode: lookupError?.code,
          socketErrorMessage: lookupError?.message,
        }
      })
      socket.on('connect', () => {
        diagnostics.stage = 'socket:connect'
        diagnostics.events.push('socket:connect')
        diagnostics.socket = {
          ...diagnostics.socket,
          remoteAddress: socket.remoteAddress,
          remotePort: socket.remotePort,
          localAddress: socket.localAddress,
          localPort: socket.localPort,
        }
      })
      socket.on('secureConnect', () => {
        diagnostics.stage = 'socket:secureConnect'
        diagnostics.events.push('socket:secureConnect')
        diagnostics.socket = {
          ...diagnostics.socket,
          authorized: 'authorized' in socket ? socket.authorized : undefined,
          authorizationError: 'authorizationError' in socket ? socket.authorizationError : undefined,
        }
      })
      socket.on('timeout', () => {
        diagnostics.events.push('socket:timeout')
      })
    })
    req.on('error', (requestError) => {
      const requestErrno = requestError as NodeJS.ErrnoException
      diagnostics.stage = 'request:error'
      diagnostics.elapsedMs = Date.now() - startedAt
      diagnostics.events.push(`request:error:${requestErrno.code ?? 'UNKNOWN'}`)
      reject(createTenderRequestError(requestError.message, requestError, diagnostics))
    })
    req.setTimeout(45000, () => {
      diagnostics.stage = 'request:timeout'
      diagnostics.elapsedMs = Date.now() - startedAt
      diagnostics.events.push('request:timeout')
      req.destroy(createTenderRequestError('Tender page request timed out', { code: 'ETIMEDOUT' }, diagnostics))
    })
    req.end()
  })
}

function shouldSkipCertificateCheck(url: string) {
  const hostname = new URL(url).hostname.toLowerCase()
  return hostname.includes('icetrade.by') || hostname.includes('goszakupki.by')
}

function lookupWithDnsFallback(
  hostname: string,
  options: DnsLookupOptions,
  callback: DnsLookupCallback,
  diagnostics: RequestDiagnostics,
) {
  diagnostics.stage = 'dns:system'
  diagnostics.events.push(`dns:system:${hostname}`)
  systemDnsLookup(hostname, { ...options, family: 4, all: false }, (error, address, family) => {
    if (!error) {
      diagnostics.dns = {
        resolver: 'system',
        hostname,
        address: String(address),
        family: Number(family) || 4,
      }
      callback(null, String(address), Number(family) || 4)
      return
    }

    if (error.code !== 'ENOTFOUND') {
      diagnostics.dns = {
        resolver: 'system',
        hostname,
        errorCode: error.code,
        errorMessage: error.message,
      }
      callback(error, '', 4)
      return
    }

    diagnostics.stage = 'dns:fallback'
    diagnostics.events.push(`dns:fallback:${hostname}`)
    fallbackDnsResolver
      .resolve4(hostname)
      .then((addresses) => {
        const address = addresses[0]
        if (!address) {
          diagnostics.dns = {
            resolver: 'fallback',
            hostname,
            errorCode: 'NO_ADDRESSES',
            previousErrorCode: error.code,
            previousErrorMessage: error.message,
          }
          callback(error, '', 4)
          return
        }

        diagnostics.dns = {
          resolver: 'fallback',
          hostname,
          address,
          family: 4,
          allAddresses: addresses,
        }
        callback(null, address, 4)
      })
      .catch((fallbackError) => {
        diagnostics.dns = {
          resolver: 'fallback',
          hostname,
          errorCode: fallbackError?.code,
          errorMessage: fallbackError?.message,
          previousErrorCode: error.code,
          previousErrorMessage: error.message,
        }
        callback(error, '', 4)
      })
  })
}

function getBrowserLikeHeaders(url: string) {
  const parsedUrl = new URL(url)

  return {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
    'Accept-Encoding': 'identity',
    'Cache-Control': 'no-cache',
    Connection: 'close',
    Pragma: 'no-cache',
    Referer: `${parsedUrl.origin}/`,
    'Upgrade-Insecure-Requests': '1',
  }
}

function getRequestCandidates(url: string) {
  return [url]
}

function throwHttpStatusError(statusCode: number): never {
  throw createHttpStatusError(statusCode)
}

function createHttpStatusError(statusCode: number, diagnostics?: RequestDiagnostics) {
  const message =
    statusCode === 403
      ? 'Tender site refused server-side access. Try again or use a deployed backend/browser-based parser.'
      : `Tender page request failed: ${statusCode}`

  return Object.assign(new Error(message), {
    statusCode: statusCode === 403 ? 403 : 502,
    code: `HTTP_${statusCode}`,
    diagnostics,
  })
}

function getHttpStatusCode(error: unknown) {
  return typeof error === 'object' && error && 'statusCode' in error
    ? Number((error as { statusCode?: unknown }).statusCode)
    : 0
}

function normalizeRequestError(error: unknown) {
  if (error instanceof Error && getHttpStatusCode(error)) {
    return error
  }

  if (isNetworkRequestError(error) || isTimeoutError(error)) {
    return Object.assign(new Error('Tender page request failed: site is unavailable from this backend or request timed out'), {
      statusCode: 502,
    })
  }

  return error instanceof Error
    ? Object.assign(error, { statusCode: getHttpStatusCode(error) || 502 })
    : Object.assign(new Error('Tender page request failed'), { statusCode: 502 })
}

function createTenderRequestError(
  message: string,
  cause: unknown,
  diagnostics: RequestDiagnostics,
) {
  const code =
    typeof cause === 'object' && cause && 'code' in cause
      ? String((cause as { code?: unknown }).code)
      : 'REQUEST_FAILED'

  return Object.assign(new Error(message), {
    statusCode: 502,
    code,
    cause,
    diagnostics,
  })
}

function isCertificateError(error: unknown) {
  const cause = typeof error === 'object' && error && 'cause' in error ? (error as { cause?: unknown }).cause : null
  const code =
    typeof cause === 'object' && cause && 'code' in cause
      ? String((cause as { code?: unknown }).code)
      : typeof error === 'object' && error && 'code' in error
        ? String((error as { code?: unknown }).code)
        : ''

  return [
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'DEPTH_ZERO_SELF_SIGNED_CERT',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  ].includes(code)
}

function isNetworkRequestError(error: unknown) {
  const cause = typeof error === 'object' && error && 'cause' in error ? (error as { cause?: unknown }).cause : null
  const code =
    typeof cause === 'object' && cause && 'code' in cause
      ? String((cause as { code?: unknown }).code)
      : typeof error === 'object' && error && 'code' in error
        ? String((error as { code?: unknown }).code)
        : ''

  return [
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_HEADERS_TIMEOUT',
    'UND_ERR_BODY_TIMEOUT',
    'ECONNRESET',
    'ETIMEDOUT',
    'ESOCKETTIMEDOUT',
    'ENOTFOUND',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'ECONNREFUSED',
  ].includes(code)
}

function isTimeoutError(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  return message.toLowerCase().includes('timed out') || message.toLowerCase().includes('timeout')
}

const tenderBuyerLabels = [
  'Заказчик',
  'Организатор',
  'Наименование заказчика',
  'Полное наименование заказчика',
  'Наименование организатора',
  'Покупатель',
  'Организация',
]

const goszakupkiDeadlineLabels = [
  'Дата и время начала торгов',
  'Срок подачи',
  'Срок окончания подачи предложений',
  'Дата и время окончания подачи предложений',
  'Дата окончания подачи предложений',
  'Окончание приема предложений',
  'Дата и время окончания приема предложений',
  'Дата окончания приема предложений',
  'Дата окончания приема сведений',
]

function parseIcetrade(html: string, url: string, tenderSource: 'icetrade' | 'goszakupki'): ParsedTenderPayload {
  const lotRow = matchFirst(html, /<tr[^>]*id=["']lotRow\d+["'][\s\S]*?<\/tr>/i)
  const cells = getCells(lotRow)
  const subject = text(cells[1])
  const lotPrice = parseMoney(text(cells[2]))
  const requestEnd = text(lastCell(matchFirst(html, /<tr[^>]*class=["'][^"']*af-request_end[^"']*["'][\s\S]*?<\/tr>/i)))
  const deadline = parseDateTime(requestEnd)
  const implementationDeadline = valueAfterTh(html, 'Срок поставки')
  const submissionMethod = submissionMethodFromIcetrade(html)
  const buyerName = valueFromIcetradeCustomerData(html) || valueByLabels(html, tenderBuyerLabels)
  const currencyRowPrice = parseMoney(
    text(lastCell(matchFirst(html, /<tr[^>]*class=["'][^"']*af-currency[^"']*["'][\s\S]*?<\/tr>/i))),
  )
  const providedDocuments = parseIcetradeDocuments(html, url)

  return basePayload({
    url,
    tenderSource,
    subject,
    buyerName,
    deadline,
    declaredPrice: currencyRowPrice || lotPrice,
    implementationDeadline,
    submissionMethod,
    providedDocuments,
  })
}

function parseGoszakupki(html: string, url: string, tenderSource: 'icetrade' | 'goszakupki'): ParsedTenderPayload {
  const subject =
    text(firstElementByClass(html, 'lot-description')) ||
    valueByLabels(html, ['Предмет закупки', 'Наименование закупки'])
  const lotCountPrice = text(firstElementByClass(html, 'lot-count-price'))
  const deadline = parseDateTime(valueByLabels(html, goszakupkiDeadlineLabels))
  const implementationDeadline = valueByLabels(html, ['Срок поставки'])
  const submissionMethod = submissionMethodFromGoszakupki(html)
  const buyerName =
    valueFromPanelByHeading(html, 'Сведения о заказчике', 'Наименование организации') ||
    valueByLabels(html, tenderBuyerLabels)
  const providedDocuments = parseGoszakupkiDocuments(html, url)

  return basePayload({
    url,
    tenderSource,
    subject,
    buyerName,
    deadline,
    declaredPrice: parseMoney(lotCountPrice),
    implementationDeadline,
    submissionMethod,
    providedDocuments,
  })
}

function basePayload({
  url,
  tenderSource,
  subject,
  buyerName,
  deadline,
  declaredPrice,
  implementationDeadline,
  submissionMethod,
  providedDocuments,
}: {
  url: string
  tenderSource: 'icetrade' | 'goszakupki'
  subject: string
  buyerName: string
  deadline: { date: string; time: string }
  declaredPrice: number
  implementationDeadline: string
  submissionMethod: string
  providedDocuments: Array<{ name: string; href: string }>
}): ParsedTenderPayload {
  return {
    customer: subject,
    deadline: deadline.date,
    deadlineTime: deadline.time,
    submissionMethod,
    title: buyerName || subject,
    declaredPrice,
    preferredPrice: 0,
    ourPrice: 0,
    documents: '',
    tenderUrl: url,
    tenderSource,
    technicalProposal: '',
    reduction: false,
    isReady: false,
    documentsReady: false,
    workflowStatus: 'in_progress',
    outcomeReason: '',
    outcomeCompetitor: '',
    assigneeUserId: null,
    status: 'active',
    description: '',
    implementationDeadline,
    providedDocuments,
    checklist: createTenderChecklist(),
  }
}

export function createTenderChecklist() {
  return ['Подготовить заявку', 'Проверить документы', 'Согласовать стоимость']
    .map((title) => ({ id: randomUUID(), title, checked: false }))
}

function createTenderParseError(
  html: string,
  url: string,
  source: 'icetrade' | 'goszakupki',
  parsed: ParsedTenderPayload,
) {
  return Object.assign(new Error('Could not parse required tender fields'), {
    statusCode: 422,
    code: 'TENDER_PARSE_REQUIRED_FIELDS',
    diagnostics: {
      stage: 'parse:required-fields',
      url,
      source,
      parsedFields: {
        customer: parsed.customer,
        deadline: parsed.deadline,
        deadlineTime: parsed.deadlineTime,
        title: parsed.title,
        submissionMethod: parsed.submissionMethod,
        implementationDeadline: parsed.implementationDeadline,
        declaredPrice: parsed.declaredPrice,
        providedDocumentsCount: parsed.providedDocuments.length,
      },
      htmlHints: getHtmlHints(html),
    },
  })
}

function getHtmlHints(html: string) {
  return {
    length: html.length,
    hasLotsList: html.includes('lotsList'),
    hasLotDescription: html.includes('lot-description'),
    hasLotCountPrice: html.includes('lot-count-price'),
    hasIcetradeLotsList: html.includes('lots_list'),
    title: text(matchFirst(html, /<title[^>]*>[\s\S]*?<\/title>/i)).slice(0, 300),
    bodyStart: text(html.slice(0, 2000)).slice(0, 500),
    matchingLabels: [
      ...goszakupkiDeadlineLabels,
      'Срок поставки',
      'Место поставки',
      'Предмет закупки',
      ...tenderBuyerLabels,
    ].filter((label) => html.includes(label)),
  }
}

function getCells(rowHtml = '') {
  return Array.from(rowHtml.matchAll(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi)).map((match) => match[0])
}

function firstElementByClass(html: string, className: string) {
  return matchFirst(
    html,
    new RegExp(`<([a-z][\\w:-]*)[^>]*class=["'][^"']*${escapeRegExp(className)}[^"']*["'][^>]*>[\\s\\S]*?<\\/\\1>`, 'i'),
  )
}

function lastCell(rowHtml = '') {
  const cells = getCells(rowHtml)
  return cells[cells.length - 1] ?? ''
}

function valueFromIcetradeCustomerData(html: string) {
  const row = firstElementByClass(html, 'af-customer_data')
  return text(lastCell(row))
}

function submissionMethodFromIcetrade(html: string) {
  const row = firstElementByClass(html, 'af-proposals_data')
  if (!row) return ''
  return normalizeSubmissionMethod(text(lastCell(row)))
}

function submissionMethodFromGoszakupki(html: string) {
  if (hasText(html, 'Размер платы оператору за обеспечение проведения процедуры закупки')) {
    return 'площадка'
  }

  const details = valueFromTableRowByLabel(html, 'Порядок предоставления сведений')
  if (details) {
    return emailPattern.test(details) ? 'email' : 'нарочно'
  }

  return ''
}

const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i

function normalizeSubmissionMethod(value: string) {
  if (/нарочн/i.test(value)) return 'нарочно'
  if (emailPattern.test(value) || /\be-?mail\b/i.test(value) || /имейл/i.test(value)) return 'email'
  return 'площадка'
}

function hasText(html: string, value: string) {
  return normalizeLabel(text(html)).includes(normalizeLabel(value))
}

function valueAfterTh(html: string, label: string) {
  const escaped = escapeRegExp(label)
  const row = matchFirst(
    html,
    new RegExp(`<tr[^>]*>[\\s\\S]*?<th[^>]*>[\\s\\S]*?${escaped}[\\s\\S]*?<\\/th>[\\s\\S]*?<td[^>]*>[\\s\\S]*?<\\/td>[\\s\\S]*?<\\/tr>`, 'i'),
  )
  return text(lastCell(row))
}

function valueFromListItem(html: string, label: string) {
  const escaped = escapeRegExp(label)
  const item = matchFirst(
    html,
    new RegExp(`<li[^>]*>[\\s\\S]*?<b[^>]*>[\\s\\S]*?${escaped}[\\s\\S]*?<\\/b>[\\s\\S]*?<span[^>]*>[\\s\\S]*?<\\/span>[\\s\\S]*?<\\/li>`, 'i'),
  )
  const span = matchFirst(item, /<span[^>]*>[\s\S]*?<\/span>/i)
  return text(span)
}

function valueByLabels(html: string, labels: string[]) {
  for (const label of labels) {
    const rowValue = valueFromTableRowByLabel(html, label)
    if (rowValue) return rowValue

    const listValue = valueFromListItemByLabel(html, label)
    if (listValue) return listValue
  }

  return ''
}

function valueFromTableRowByLabel(html: string, label: string) {
  const rows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? []
  const normalizedLabel = normalizeLabel(label)

  for (const row of rows) {
    const cells = getCells(row)
    const cellTexts = cells.map(text)
    const labelIndex = cellTexts.findIndex((cellText) =>
      normalizeLabel(cellText).includes(normalizedLabel),
    )

    if (labelIndex === -1) continue

    const nextValue = cellTexts.slice(labelIndex + 1).find((cellText) => cellText.trim())
    if (nextValue) return nextValue

    const lastValue = cellTexts.slice().reverse().find((cellText) => {
      const normalizedCell = normalizeLabel(cellText)
      return normalizedCell && !normalizedCell.includes(normalizedLabel)
    })
    if (lastValue) return lastValue
  }

  return ''
}

function valueFromListItemByLabel(html: string, label: string) {
  const items = html.match(/<li[^>]*>[\s\S]*?<\/li>/gi) ?? []
  const normalizedLabel = normalizeLabel(label)

  for (const item of items) {
    const boldText = text(matchFirst(item, /<b[^>]*>[\s\S]*?<\/b>/i))
    if (!normalizeLabel(boldText).includes(normalizedLabel)) continue

    const spans = Array.from(item.matchAll(/<span[^>]*>[\s\S]*?<\/span>/gi)).map((match) => text(match[0]))
    const spanValue = spans.find((spanText) => spanText.trim())
    if (spanValue) return spanValue

    const itemText = text(item)
    const labelPosition = normalizeLabel(itemText).indexOf(normalizedLabel)
    if (labelPosition !== -1) {
      return itemText.slice(labelPosition + label.length).replace(/^[:\s]+/, '').trim()
    }
  }

  return ''
}

function valueFromPanelByHeading(html: string, heading: string, label: string) {
  const panel = panelByHeading(html, heading)
  return panel ? valueFromTableRowByLabel(panel, label) : ''
}

function panelByHeading(html: string, heading: string) {
  const escaped = escapeRegExp(heading)
  const headingMatch = new RegExp(`<div[^>]*class=["'][^"']*panel-heading[^"']*["'][^>]*>[\\s\\S]*?${escaped}[\\s\\S]*?<\\/div>`, 'i').exec(html)
  if (!headingMatch?.index && headingMatch?.index !== 0) return ''

  const panelStart = html.lastIndexOf('<div', headingMatch.index)
  if (panelStart === -1) return ''

  const nextPanel = html.indexOf('<div class="panel', headingMatch.index + headingMatch[0].length)
  return html.slice(panelStart, nextPanel === -1 ? undefined : nextPanel)
}

function normalizeLabel(value: string) {
  return value.replace(/[:：]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function parseIcetradeDocuments(html: string, pageUrl: string) {
  const section = sectionAfterHeading(html, 'Конкурсные документы')

  return Array.from(section.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi))
    .map((match) => ({
      href: decodeHtml(match[0].match(/\bhref=["']([^"']+)["']/i)?.[1] ?? ''),
      name: text(match[0]),
    }))
    .filter((link) => /\/auction\/getFile\//i.test(link.href))
    .map((link) => {
      const href = absolutizeUrl(link.href.replace(/\/auction\/getFile\//i, '/auction/download/'), pageUrl)
      return {
        href,
        name: link.name || href,
      }
    })
}

function sectionAfterHeading(html: string, heading: string) {
  const normalizedHeading = normalizeLabel(heading)
  const rows = Array.from(html.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/gi))
  const headingRowIndex = rows.findIndex((rowMatch) => {
    const thTexts = Array.from(rowMatch[0].matchAll(/<th[^>]*>[\s\S]*?<\/th>/gi)).map((match) => text(match[0]))
    return thTexts.some((thText) => normalizeLabel(thText).includes(normalizedHeading))
  })

  if (headingRowIndex === -1) return ''

  const headingRow = rows[headingRowIndex]
  const sectionStart = (headingRow.index ?? 0) + headingRow[0].length
  const nextHeadingRow = rows.slice(headingRowIndex + 1).find((rowMatch) => /<th\b/i.test(rowMatch[0]))
  const sectionEnd = nextHeadingRow?.index ?? html.length

  return html.slice(sectionStart, sectionEnd)
}

function parseGoszakupkiDocuments(html: string, pageUrl: string) {
  const panel = panelByHeading(html, 'Документы')

  return Array.from(panel.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi))
    .map((match) => ({
      anchor: match[0],
      href: decodeHtml(match[0].match(/\bhref=["']([^"']+)["']/i)?.[1] ?? ''),
      name: text(match[0]),
    }))
    .filter((link) => link.anchor.includes('modal-link') && getGoszakupkiFileEndpoint(link.href))
    .map((link) => {
      const href = addQueryParam(absolutizeUrl(link.href, pageUrl), 'downloadZip', '1')
      return {
        href,
        name: link.name || href,
      }
    })
}

function getGoszakupkiFileEndpoint(href: string) {
  return href.match(/\/([^/?#]+)\/get-file\//i)?.[1] ?? ''
}

function parseDateTime(raw = '') {
  const normalized = raw.replace(/\s+/g, ' ').trim()
  const match = normalized.match(/(\d{2})[./](\d{2})[./](\d{4})(?:\s+(\d{2}:\d{2}))?/)
  if (!match) return { date: '', time: '' }

  return {
    date: `${match[3]}-${match[2]}-${match[1]}`,
    time: match[4] ?? '',
  }
}

function parseMoney(raw = '') {
  const matches = Array.from(raw.matchAll(/(\d[\d\s]*(?:[,.]\d{1,2})?)\s*BYN/gi))
  const value = matches[matches.length - 1]?.[1]
  if (!value) return 0
  return Number(value.replace(/\s/g, '').replace(',', '.')) || 0
}

function text(html = '') {
  return decodeHtml(
    html
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

function decodeHtml(value: string) {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function matchFirst(value: string, pattern: RegExp) {
  return value.match(pattern)?.[0] ?? ''
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function absolutizeUrl(href: string, pageUrl: string) {
  try {
    return new URL(href, pageUrl).toString()
  } catch {
    return href
  }
}

function addQueryParam(href: string, key: string, value: string) {
  try {
    const url = new URL(href)
    url.searchParams.set(key, value)
    return url.toString()
  } catch {
    const separator = href.includes('?') ? '&' : '?'
    return `${href}${separator}${encodeURIComponent(key)}=${encodeURIComponent(value)}`
  }
}

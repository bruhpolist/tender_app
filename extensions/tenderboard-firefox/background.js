/* global browser */
'use strict'
let config = null
const activeJobs = new Map()
let workerTabs = {}
let polling = false
let state = 'Не подключён'
const allowedApi = (value) => {
  const u = new URL(value)
  if (
    u.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost'].includes(u.hostname) ||
    u.port !== '4000' ||
    u.username ||
    u.password
  )
    throw new Error('Разрешён только локальный API на порту 4000')
  return u.origin
}
const allowedPage = (value) => {
  const u = new URL(value)
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    !(
      (u.hostname === 'icetrade.by' &&
        (/^\/search\/(auctions|aucArchive)$/.test(u.pathname) ||
          /^\/tenders\/all\/view\/\d+$/.test(u.pathname))) ||
      (u.hostname === 'goszakupki.by' &&
        (u.pathname === '/tenders/posted' ||
          /^\/[a-z-]+\/view\/\d+$/.test(u.pathname)))
    )
  )
    throw new Error('Недопустимый адрес задания')
  return u
}
const samePage = (a, b) => {
  try {
    const x = allowedPage(a),
      y = allowedPage(b)
    if (x.origin !== y.origin || x.pathname !== y.pathname) return false
    return [...new Set(x.searchParams.keys())].every(
      (key) =>
        key === 'csrftoken' ||
        JSON.stringify(x.searchParams.getAll(key).sort()) ===
          JSON.stringify(y.searchParams.getAll(key).sort()),
    )
  } catch {
    return false
  }
}
async function api(path, body) {
  const r = await fetch(config.api + '/api/catalog/browser' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + config.token,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  })
  if (!r.ok) {
    const e = new Error('API: ' + r.status)
    e.status = r.status
    throw e
  }
  return r.json()
}
async function cancelJob(job) {
  if (activeJobs.get(job.host) !== job) return
  clearTimeout(job.timer)
  activeJobs.delete(job.host)
  if (job.tabId) await browser.tabs.update(job.tabId, { url: 'about:blank' }).catch(() => {})
}
async function cancelActive() {
  await Promise.all([...activeJobs.values()].map(cancelJob))
}
async function finish(job, payload) {
  if (activeJobs.get(job.host) !== job || job.sending) return
  job.sending = true
  try {
    await api('/result', { id: job.id, url: job.url, ...payload })
    state = payload.error ? 'Ошибка страницы' : 'Готов к следующей странице'
    clearTimeout(job.timer)
    if (activeJobs.get(job.host) === job) activeJobs.delete(job.host)
  } catch (e) {
    if (e.status === 409) {
      clearTimeout(job.timer)
      if (activeJobs.get(job.host) === job) activeJobs.delete(job.host)
    } else {
      job.sending = false
      state = 'Не удалось передать страницу: ' + e.message
    }
  }
}
async function run(job) {
  const u = allowedPage(job.url)
  if (activeJobs.has(u.hostname)) return
  const current = { ...job, host: u.hostname, tabId: null, sending: false, timer: null }
  activeJobs.set(u.hostname, current)
  state = 'Загрузка ' + u.hostname
  let tab
  try {
    if (workerTabs[u.hostname]) {
      try {
        tab = await browser.tabs.get(workerTabs[u.hostname])
      } catch {
        delete workerTabs[u.hostname]
      }
    }
    if (!tab) {
      tab = await browser.tabs.create({ url: 'about:blank', active: false })
      workerTabs[u.hostname] = tab.id
    }
    if (activeJobs.get(current.host) !== current) return
    current.tabId = tab.id
    current.timer = setTimeout(() => {
      if (activeJobs.get(current.host) === current)
        void finish(current, {
          error:
            'Страница не загрузилась за 60 секунд. Откройте служебную вкладку Firefox и проверьте доступ или ручную проверку сайта.',
        })
    }, 60000)
    await browser.tabs.update(tab.id, { url: job.url })
  } catch (e) {
    if (activeJobs.get(current.host) === current) await finish(current, { error: e.message.slice(0, 400) })
  }
}
async function poll() {
  if (!config || polling) return
  polling = true
  try {
    const reply = await api('/poll', {
      busy: activeJobs.size > 0, parallel: true, busyHosts: [...activeJobs.keys()], state,
    })
    for (const job of [...activeJobs.values()])
      if (!reply.activeIds.includes(job.id)) await cancelJob(job)
    const jobs = reply.jobs ?? (reply.job ? [reply.job] : [])
    await Promise.all(jobs.map(run))
    if (!activeJobs.size && !jobs.length && !state.startsWith('Ошибка'))
      state = 'Подключён; ожидаем запуск из каталога'

  } catch (e) {
    state = 'Нет связи с локальным API: ' + e.message
    if (e.status === 401) {
      config = null
      await browser.storage.local.remove('connection')
      await cancelActive()
    }
  } finally {
    polling = false
  }
}
browser.runtime.onMessage.addListener(async (message, sender) => {
  if (message.type === 'TB_PAIR') {
    const origin = new URL(sender.url || 'about:blank')
    if (
      origin.protocol !== 'http:' ||
      !['localhost', '127.0.0.1'].includes(origin.hostname) ||
      origin.port !== '5173'
    )
      throw new Error(
        'Подключение разрешено только из локального каталога на порту 5173',
      )
    const apiOrigin = allowedApi(message.api)
    if (
      typeof message.token !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(message.token)
    )
      throw new Error('Некорректный ключ подключения')
    await cancelActive()
    config = { api: apiOrigin, token: message.token }
    await browser.storage.local.set({ connection: config })
    state = 'Подключён'
    await poll()
    return { ok: true }
  }
  const job = [...activeJobs.values()].find((item) =>
    sender.tab?.id === item.tabId && samePage(item.url, sender.url || ''))
  if (message.type === 'TB_PREFLIGHT') return { capture: Boolean(job) }
  if (message.type === 'TB_CAPTURE') {
    if (!job) return
    if (message.kind === 'waiting') { state = message.message.slice(0, 240); return }
    if (message.kind === 'error') {
      await finish(job, { error: String(message.message).slice(0, 500) })
      return
    }
    if (typeof message.html === 'string' && message.html.length <= 2_000_000)
      await finish(job, { html: message.html })
    return
  }
  // Popup controls are accepted only from this extension, never a site content script.
  if (sender.url !== browser.runtime.getURL('popup.html')) return
  if (message.type === 'TB_STATUS')
    return {
      connected: Boolean(config),
      state,
      active: [...activeJobs.values()].map((job) => ({ hostname: job.host })),
    }
  if (message.type === 'TB_OPEN_WORKER') {
    const first = [...activeJobs.values()][0]
    if (first?.tabId) await browser.tabs.update(first.tabId, { active: true })
    else {
      const id = Object.values(workerTabs)[0]
      if (id) await browser.tabs.update(id, { active: true })
    }
    return { ok: true }
  }
  if (message.type === 'TB_DISCONNECT') {
    if (config) await api('/disconnect', {}).catch(() => {})
    config = null
    await browser.storage.local.remove('connection')
    await cancelActive()
    state = 'Отключён'
    return { ok: true }
  }
})
browser.tabs.onRemoved.addListener((tabId) => {
  for (const [host, id] of Object.entries(workerTabs))
    if (id === tabId) delete workerTabs[host]
  for (const job of activeJobs.values())
    if (job.tabId === tabId) void finish(job, {
      error: 'Служебная вкладка закрыта. Повторите запуск парсера.',
    })
})
browser.runtime.onSuspend?.addListener(() => {
  for (const job of activeJobs.values()) clearTimeout(job.timer)
})
void browser.storage.local.get('connection').then((saved) => {
  if (saved.connection) {
    try {
      config = {
        api: allowedApi(saved.connection.api),
        token: saved.connection.token,
      }
      state = 'Подключён'
      void poll()
    } catch {
      state = 'Нужно подключить заново'
    }
  }
})
setInterval(() => void poll(), 1000)

/* global browser */
'use strict'
;(async () => {
  // A page is captured only when the background confirms it is our active worker job.
  // Ordinary user tabs may send this message, but their contents are never included.
  const permission = await browser.runtime
    .sendMessage({ type: 'TB_PREFLIGHT' })
    .catch(() => null)
  if (!permission?.capture) return
  const origin = location.hostname
  const url = location.href
  const title = document.title
  const bodyText = document.body?.innerText || ''
  const report = (payload) =>
    browser.runtime
      .sendMessage({ type: 'TB_CAPTURE', url, ...payload })
      .catch(() => {})
  const hasTenderContent = Boolean(document.querySelector('#auctions-list, [id^="lotRow"], .lot-status, #auctBlockCont') ||
    [...document.querySelectorAll('th')].some((th) => th.textContent.includes('Номер закупки')))
  if (
    /verification|just a moment|checking your browser|captcha/i.test(title) ||
    (!hasTenderContent && /проверка браузера|verify you are human/i.test(bodyText.slice(0, 1600)))
  ) {
    await report({
      kind: 'waiting',
      message:
        'Ожидание обычной проверки сайта: ' +
        origin +
        '. При необходимости откройте служебную вкладку.',
    })
    return
  }
  if (
    /access denied|доступ к сайту ограничен|доступ к странице был заблокирован|403 forbidden/i.test(
      title + ' ' + bodyText.slice(0, 1800),
    )
  ) {
    await report({
      kind: 'error',
      message:
        'Площадка запретила доступ. Проверьте VPN и доступность ' +
        origin +
        ' в Firefox.',
    })
    return
  }
  const isList =
    location.pathname.startsWith('/search/') ||
    location.pathname === '/tenders/posted'
  let roots = []
  if (isList) {
    const table =
      origin === 'icetrade.by'
        ? document.querySelector('#auctions-list')
        : [...document.querySelectorAll('table')].find((t) =>
            [...t.querySelectorAll('th')].some((th) =>
              th.textContent.includes('Номер закупки'),
            ),
          )
    if (table) roots.push(table)
    roots.push(
      ...[...document.querySelectorAll('a[href]')].filter((a) => {
        try {
          const u = new URL(a.href)
          return (
            u.origin === location.origin &&
            u.pathname === location.pathname &&
            (u.searchParams.has('p') || u.searchParams.has('page'))
          )
        } catch {
          return false
        }
      }),
    )
    if (!table) {
      await report({
        kind: 'error',
        message:
          'Firefox получил страницу «' +
          title.slice(0, 100) +
          '» без таблицы закупок.',
      })
      return
    }
  } else {
    roots =
      origin === 'icetrade.by'
        ? [document.querySelector('#auctBlock')].filter(Boolean)
        : [...document.querySelectorAll('.panel')].filter(
            (el) => !el.parentElement.closest('.panel'),
          )
    if (!roots.length) {
      await report({
        kind: 'error',
        message:
          'В карточке «' + title.slice(0, 100) + '» не найдены данные закупки.',
      })
      return
    }
  }
  const html =
    '<html><head><title>' +
    title.replace(/[<&]/g, '') +
    '</title></head><body>' +
    roots
      .map((el) => {
        const clone = el.cloneNode(true)
        clone
          .querySelectorAll(
            'script,style,link,iframe,object,embed,img,input,textarea,button',
          )
          .forEach((node) => node.remove())
        ;[clone, ...clone.querySelectorAll('*')].forEach((node) => {
          for (const attr of [...node.attributes])
            if (attr.name.startsWith('on')) node.removeAttribute(attr.name)
        })
        ;[
          ...(clone.matches('a[href]') ? [clone] : []),
          ...clone.querySelectorAll('a[href]'),
        ].forEach((a) => {
          try {
            const u = new URL(a.getAttribute('href'), location.href)
            u.searchParams.delete('csrftoken')
            a.setAttribute('href', u.href)
          } catch {
            a.removeAttribute('href')
          }
        })
        return clone.outerHTML
      })
      .join('\n') +
    '</body></html>'
  await report({ kind: 'ready', html })
})()

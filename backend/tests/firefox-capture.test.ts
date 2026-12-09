import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import {
  parseListing,
  parseDetails,
  listingUrl,
} from '../src/catalog/catalog.parser'
const script = readFileSync(
  `${__dirname}/../../extensions/tenderboard-firefox/capture.js`,
  'utf8',
)
async function capture(html: string, url: string, permission = true) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' })
  const messages: any[] = []
  ;(dom.window as any).browser = {
    runtime: {
      sendMessage: async (message: any) => {
        if (message.type === 'TB_PREFLIGHT') return { capture: permission }
        messages.push(message)
      },
    },
  }
  await dom.window.eval(script)
  dom.window.close()
  return messages
}
for (const source of ['icetrade', 'goszakupki'] as const) {
  test(`${source}: extension capture remains parseable and sends no scripts or inputs`, async () => {
    const url = listingUrl(source, '2026-09-01')
    const listing = readFileSync(
      `${__dirname}/fixtures/${source}-listing.html`,
      'utf8',
    )
    const [message] = await capture(
      listing +
        '<input type="password" value="secret"><script>neverRun()</script>',
      url,
    )
    assert.equal(message.kind, 'ready')
    assert.ok(!message.html.includes('secret'))
    assert.ok(!message.html.includes('<script'))
    assert.ok(!message.html.includes('csrftoken='))
    const result = parseListing(message.html, source, url)
    assert.equal(result.items.length, 20)
    assert.ok(result.nextUrl)
    const detail = readFileSync(
      `${__dirname}/fixtures/${source}-detail.html`,
      'utf8',
    )
    const detailsHtml =
      source === 'goszakupki'
        ? detail
        : '<div id="auctBlock">' + detail + '</div>'
    const [card] = await capture(
      detailsHtml,
      source === 'icetrade'
        ? 'https://icetrade.by/tenders/all/view/1418006'
        : 'https://goszakupki.by/marketing/view/3895140',
    )
    assert.equal(card.kind, 'ready')
    const parsed = parseDetails(card.html, source)
    assert.equal(parsed.status, 'Подача предложений')
    assert.match(parsed.industry, /Информационные технологии/)
  })
}
test('ordinary user tabs never send page contents', async () => {
  assert.deepEqual(
    await capture(
      '<html><body>Private content</body></html>',
      'https://icetrade.by/search/auctions',
      false,
    ),
    [],
  )
})
test('Verification is allowed to reload naturally, never edited or solved by the extension', async () => {
  const [message] = await capture(
    '<html><title>Verification</title><body>Loading</body></html>',
    'https://icetrade.by/search/auctions',
  )
  assert.equal(message.kind, 'waiting')
  assert.equal(message.html, undefined)
})

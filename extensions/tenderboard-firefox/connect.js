/* global browser */
'use strict'
if (
  location.port === '5173' &&
  ['localhost', '127.0.0.1'].includes(location.hostname)
) {
  document.documentElement.dataset.tenderboardFirefox = 'ready'
  window.addEventListener('message', async (event) => {
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      event.data?.type !== 'TB_PAIR_REQUEST'
    )
      return
    const { requestId, token, api } = event.data
    try {
      const result = await browser.runtime.sendMessage({
        type: 'TB_PAIR',
        token,
        api,
      })
      window.postMessage(
        { type: 'TB_PAIR_RESULT', requestId, ok: result.ok },
        location.origin,
      )
    } catch (e) {
      window.postMessage(
        { type: 'TB_PAIR_RESULT', requestId, ok: false, error: e.message },
        location.origin,
      )
    }
  })
}

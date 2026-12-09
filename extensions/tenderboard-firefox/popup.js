/* global browser */
async function refresh() {
  const info = await browser.runtime.sendMessage({ type: 'TB_STATUS' })
  document.getElementById('status').textContent = info.state
}
document.getElementById('catalog').onclick = () =>
  browser.tabs.create({ url: 'http://127.0.0.1:5173/catalog' })
document.getElementById('worker').onclick = () =>
  browser.runtime.sendMessage({ type: 'TB_OPEN_WORKER' })
document.getElementById('disconnect').onclick = async () => {
  await browser.runtime.sendMessage({ type: 'TB_DISCONNECT' })
  await refresh()
}
void refresh()

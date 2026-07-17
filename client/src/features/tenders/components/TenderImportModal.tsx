import { useState, type FormEvent } from 'react'
import { Code2, Link, Loader2, Plus } from 'lucide-react'
import { useImportTenderMutation } from '../../../services/tendersApi'
import type { Tender } from '../../../types/tender'

type TenderImportModalProps = {
  onClose: () => void
  onImported: (tender: Tender) => void
}

export function TenderImportModal({ onClose, onImported }: TenderImportModalProps) {
  const [url, setUrl] = useState('')
  const [html, setHtml] = useState('')
  const [error, setError] = useState('')
  const [importTender, importState] = useImportTenderMutation()
  const isParsing = importState.isLoading
  const canSubmit = Boolean(url.trim() || html.trim())

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!canSubmit) return

    try {
      const tender = await importTender({
        source: detectImportSource(url, html),
        url: url.trim(),
        html: html.trim() || undefined,
      }).unwrap()
      onImported(tender)
    } catch {
      setError('Не удалось спарсить тендер. Проверьте ссылку или вставленный HTML.')
    }
  }

  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm is-entered"
      style={{ background: 'var(--surface-overlay)' }}
      role="dialog"
      aria-modal="true"
    >
      <section className="modal-panel surface-card-strong is-entered w-full max-w-2xl overflow-hidden rounded-[1.2rem]">
        <div className="flex justify-between gap-4 border-b px-5 py-4" style={{ borderColor: 'var(--border)' }}>
          <h2 className="truncate text-xl font-semibold text-primary">Добавить ссылкой</h2>
          <button
            className="btn-icon h-fit rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50"
            type="button"
            disabled={isParsing}
            onClick={onClose}
          >
            Закрыть
          </button>
        </div>

        <form className="relative max-h-[calc(87vh-73px)] overflow-y-auto p-5" onSubmit={handleSubmit}>
          {isParsing && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[color:var(--surface-overlay)]/20 backdrop-blur-[2px]">
              <Loader2 className="animate-spin text-[color:var(--accent)]" size={32} />
              <p className="text-primary text-sm font-semibold">Парсим данные тендера...</p>
            </div>
          )}

          <div className="space-y-4">
            <label className="block">
              <span className="text-secondary mb-1 flex items-center gap-2 text-sm font-semibold">
                <Link size={16} />
                Вставьте ссылку на тендер
              </span>
              <input
                className="input"
                type="url"
                value={url}
                disabled={isParsing}
                placeholder="https://icetrade.by/tenders/all/view/1343631"
                onChange={(event) => setUrl(event.target.value)}
              />
            </label>

            <label className="block">
              <span className="text-secondary mb-1 flex items-center gap-2 text-sm font-semibold">
                <Code2 size={16} />
                HTML страницы или блока
              </span>
              <textarea
                className="input min-h-40 resize-y font-mono text-xs"
                value={html}
                disabled={isParsing}
                placeholder="Опционально: вставьте HTML страницы, если сайт не открывается из локального backend."
                onChange={(event) => setHtml(event.target.value)}
              />
              <span className="text-muted mt-1 block text-xs">
                Если поле заполнено, парсер использует этот HTML и не делает сетевой запрос к площадке.
              </span>
            </label>

            {error && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
                {error}
              </p>
            )}

            <div className="flex justify-end">
              <button
                className="btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
                type="submit"
                disabled={isParsing || !canSubmit}
              >
                {isParsing ? <Loader2 className="animate-spin" size={17} /> : <Plus size={17} />}
                Добавить
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function detectImportSource(url: string, html: string) {
  const value = `${url}\n${html}`.toLowerCase()
  return value.includes('goszakupki.by') || value.includes('lot-description')
    ? 'goszakupki'
    : 'icetrade'
}

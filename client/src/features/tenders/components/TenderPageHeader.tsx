import { Link, Plus } from 'lucide-react'

type TenderPageHeaderProps = {
  onCreateTender: () => void
  onImportTender: () => void
}

export function TenderPageHeader({ onCreateTender, onImportTender }: TenderPageHeaderProps) {
  return (
    <header className="surface-card flex flex-col gap-5 rounded-[1.4rem] p-5 backdrop-blur md:flex-row md:items-end md:justify-between">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.18em]" style={{ color: 'var(--accent)' }}>
          Tender board
        </p>
        <h1 className="text-primary mt-2 text-3xl font-semibold tracking-normal sm:text-4xl">
          Доска тендеров
        </h1>
        <p className="text-secondary mt-2 max-w-2xl text-sm leading-6">
          Управляйте заявками, документами, сроками и чек-листом подготовки в одном рабочем экране.
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          className="btn-secondary inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-sm focus:outline-none"
          type="button"
          onClick={onImportTender}
        >
          <Link size={18} />
          Добавить ссылкой
        </button>
        <button
          className="btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-sm focus:outline-none"
          type="button"
          onClick={onCreateTender}
        >
          <Plus size={18} />
          Добавить тендер
        </button>
      </div>
    </header>
  )
}

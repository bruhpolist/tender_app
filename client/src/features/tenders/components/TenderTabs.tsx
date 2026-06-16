import clsx from 'clsx'
import type { TenderStatus } from '../../../types/tender'

type TenderTabsProps = {
  currentTab: TenderStatus
  stats: Record<TenderStatus, number>
  onChange: (status: TenderStatus) => void
}

const tabs: Array<{ status: TenderStatus; label: string }> = [
  { status: 'active', label: 'Активные' },
  { status: 'archived', label: 'Архивные' },
]

export function TenderTabs({ currentTab, stats, onChange }: TenderTabsProps) {
  return (
    <div className="inline-flex w-full rounded-xl p-1 sm:w-auto" style={{ background: 'var(--surface-muted)' }}>
      {tabs.map(({ status, label }) => (
        <button
          key={status}
          className={clsx(
            'flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition sm:flex-none',
            currentTab === status ? 'shadow-sm' : '',
          )}
          style={
            currentTab === status
              ? { background: 'var(--surface-strong)', color: 'var(--text-primary)' }
              : { color: 'var(--text-soft)' }
          }
          type="button"
          onClick={() => onChange(status)}
        >
          {label}
          <span
            className="ml-2 rounded-full px-2 py-0.5 text-xs"
            style={{
              background: currentTab === status ? 'var(--accent-soft)' : 'var(--surface-strong)',
              color: currentTab === status ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            {stats[status]}
          </span>
        </button>
      ))}
    </div>
  )
}

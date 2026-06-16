import type { ReactNode } from 'react'

type BoardStateProps = {
  icon: ReactNode
  title: string
  actionLabel?: string
  onAction?: () => void
}

export function BoardState({ icon, title, actionLabel, onAction }: BoardStateProps) {
  return (
    <div className="text-muted flex min-h-64 flex-col items-center justify-center gap-4 text-center">
      <div
        className="flex size-12 items-center justify-center rounded-xl"
        style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}
      >
        {icon}
      </div>
      <p className="text-secondary font-medium">{title}</p>
      {actionLabel && (
        <button className="btn-primary rounded-xl px-4 py-2 text-sm font-semibold" type="button" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}

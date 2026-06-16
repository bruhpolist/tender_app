import type { ReactNode } from 'react'

type InfoRowProps = {
  label: string
  value: ReactNode
}

export function InfoRow({ label, value }: InfoRowProps) {
  return (
    <div className="border-b py-2 last:border-0" style={{ borderColor: 'var(--border)' }}>
      <p className="text-muted text-xs font-semibold uppercase tracking-wide">{label}</p>
      <div className="text-primary mt-1 break-words text-sm">{value}</div>
    </div>
  )
}

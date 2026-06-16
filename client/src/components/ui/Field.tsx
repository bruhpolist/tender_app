import type { ReactNode } from 'react'
import clsx from 'clsx'

type FieldProps = {
  label: string
  wide?: boolean
  children: ReactNode
}

export function Field({ label, wide, children }: FieldProps) {
  return (
    <label className={clsx('block', wide && 'md:col-span-2')}>
      <span className="text-secondary mb-1 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  )
}

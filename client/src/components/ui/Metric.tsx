type MetricProps = {
  label: string
  value: string
}

export function Metric({ label, value }: MetricProps) {
  return (
    <div className="surface-muted rounded-xl p-3">
      <p className="text-muted text-xs font-semibold uppercase tracking-wide">{label}</p>
      <p className="text-primary mt-1 truncate text-sm font-bold">{value}</p>
    </div>
  )
}

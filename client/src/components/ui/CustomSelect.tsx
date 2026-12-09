import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Check, ChevronDown } from 'lucide-react'

export type CustomSelectOption<TValue extends string> = {
  value: TValue
  label: string
}

type CustomSelectProps<TValue extends string> = {
  value: TValue
  options: Array<CustomSelectOption<TValue>>
  onChange: (value: TValue) => void
  ariaLabel: string
  disabled?: boolean
  icon?: ReactNode
  className?: string
  buttonClassName?: string
  menuClassName?: string
  size?: 'sm' | 'md'
}

export function CustomSelect<TValue extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  icon,
  className,
  buttonClassName,
  menuClassName,
  size = 'md',
}: CustomSelectProps<TValue>) {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const buttonId = useId()
  const selectedOption = options.find((option) => option.value === value) ?? options[0]

  useEffect(() => {
    if (!isOpen) return

    const root = rootRef.current
    const current = root?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
      ?? root?.querySelector<HTMLElement>('[role="option"]')
    current?.focus()

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
        if (rootRef.current?.contains(document.activeElement)) triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  return (
    <div
      ref={rootRef}
      className={clsx('relative inline-flex min-w-0', className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false)
      }}
    >
      <button
        ref={triggerRef}
        id={buttonId}
        className={clsx(
          'inline-flex min-w-0 items-center gap-2 rounded-xl border text-left font-semibold shadow-sm transition focus:border-[color:var(--accent)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
          size === 'sm' ? 'h-10 px-3 text-sm' : 'h-11 px-3 text-sm',
          buttonClassName,
        )}
        style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        disabled={disabled}
        onClick={() => setIsOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setIsOpen(true)
          }
        }}
      >
        {icon && <span className="shrink-0 text-[color:var(--accent)]">{icon}</span>}
        <span className="min-w-0 truncate">{selectedOption?.label ?? ''}</span>
        <ChevronDown
          className={clsx('ml-auto shrink-0 text-[color:var(--text-soft)] transition', isOpen && 'rotate-180')}
          size={16}
        />
      </button>

      {isOpen && (
        <div
          className={clsx(
            'surface-card-strong absolute right-0 top-[calc(100%+0.5rem)] z-50 max-h-72 min-w-full overflow-y-auto rounded-xl border p-1 shadow-xl',
            menuClassName,
          )}
          style={{ borderColor: 'var(--border)' }}
          role="listbox"
          aria-labelledby={buttonId}
          onKeyDown={(event) => {
            const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'))
            const current = options.indexOf(document.activeElement as HTMLButtonElement)
            let target: HTMLButtonElement | undefined
            if (event.key === 'ArrowDown') target = options[Math.min(options.length - 1, current + 1)]
            if (event.key === 'ArrowUp') target = options[Math.max(0, current - 1)]
            if (event.key === 'Home') target = options[0]
            if (event.key === 'End') target = options.at(-1)
            if (target) {
              event.preventDefault()
              target.focus()
            }
          }}
        >
          {options.map((option) => {
            const isSelected = option.value === value

            return (
              <button
                key={option.value}
                className={clsx(
                  'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-[color:var(--surface-muted)]',
                  isSelected ? 'text-[color:var(--accent)]' : 'text-secondary',
                )}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.value)
                  setIsOpen(false)
                  triggerRef.current?.focus()
                }}
              >
                <span className="min-w-0 truncate">{option.label}</span>
                {isSelected && <Check size={15} />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import clsx from 'clsx'
import { X } from 'lucide-react'

type ModalFrameProps = {
  title: string
  children: ReactNode | ((controls: { requestClose: () => void }) => ReactNode)
  headerActions?: ReactNode
  maxWidthClassName?: string
  onClose: () => void
}

export function ModalFrame({
  title,
  children,
  headerActions,
  maxWidthClassName = 'max-w-4xl',
  onClose,
}: ModalFrameProps) {
  const modalId = useId()
  const closeTimerRef = useRef<number | null>(null)
  const backdropPointerStartedRef = useRef(false)
  const [phase, setPhase] = useState<'entering' | 'entered' | 'exiting'>('entering')

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(() => setPhase('entered'))

    return () => {
      window.cancelAnimationFrame(frame)
    }
  }, [])

  useEffect(() => {
    const stack = (window as typeof window & { __modalFrameStack?: string[] }).__modalFrameStack ?? []
    stack.push(modalId)
    ;(window as typeof window & { __modalFrameStack?: string[] }).__modalFrameStack = stack

    const handleKeyDown = (event: KeyboardEvent) => {
      const currentStack = (window as typeof window & { __modalFrameStack?: string[] }).__modalFrameStack ?? []
      if (event.key === 'Escape' && currentStack[currentStack.length - 1] === modalId) {
        event.preventDefault()
        handleClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
      window.removeEventListener('keydown', handleKeyDown)
      const currentStack = (window as typeof window & { __modalFrameStack?: string[] }).__modalFrameStack ?? []
      const index = currentStack.lastIndexOf(modalId)
      if (index >= 0) {
        currentStack.splice(index, 1)
      }
    }
  }, [modalId])

  const handleClose = () => {
    if (phase === 'exiting') return

    setPhase('exiting')
    closeTimerRef.current = window.setTimeout(() => {
      onClose()
    }, 220)
  }

  return (
    <div
      className={clsx(
        'modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm',
        phase === 'entering' && 'is-entering',
        phase === 'entered' && 'is-entered',
        phase === 'exiting' && 'is-exiting',
      )}
      style={{ background: 'var(--surface-overlay)' }}
      role="dialog"
      aria-modal="true"
      onPointerDown={(event) => {
        backdropPointerStartedRef.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (backdropPointerStartedRef.current && event.target === event.currentTarget) {
          handleClose()
        }
        backdropPointerStartedRef.current = false
      }}
    >
      <section
        className={clsx(
          'modal-panel surface-card-strong max-h-[87vh] w-full overflow-hidden rounded-[1.2rem]',
          maxWidthClassName,
          phase === 'entering' && 'is-entering',
          phase === 'entered' && 'is-entered',
          phase === 'exiting' && 'is-exiting',
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex justify-between gap-4 border-b px-5 py-4" style={{ borderColor: 'var(--border)' }}>
          <h2 className="truncate text-xl font-semibold text-primary">{title}</h2>
          <div className="flex items-center gap-2">
            {headerActions}
            <button className="btn-icon h-fit rounded-xl p-2" type="button" onClick={handleClose} aria-label="Закрыть">
              <X size={20} />
            </button>
          </div>
        </div>
        {typeof children === 'function' ? children({ requestClose: handleClose }) : children}
      </section>
    </div>
  )
}

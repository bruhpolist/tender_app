import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { ModalFrame } from './ModalFrame'

type ConfirmDialogProps = {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  isConfirming?: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Удалить',
  cancelLabel = 'Отмена',
  isConfirming = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <ModalFrame title={title} maxWidthClassName="max-w-md" onClose={onCancel}>
      {({ requestClose }) => (
        <div className="p-5">
          <div className="flex gap-4">
            <div
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{
                border: '1px solid rgba(220, 38, 38, 0.28)',
                background: 'rgba(220, 38, 38, 0.08)',
                color: '#dc2626',
              }}
            >
              <AlertTriangle size={22} />
            </div>
            <div className="min-w-0">
              <p className="text-primary text-base font-semibold">Подтвердите действие</p>
              <p className="text-secondary mt-2 text-sm leading-6">{message}</p>
            </div>
          </div>

          <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              className="btn-secondary inline-flex h-10 items-center justify-center rounded-xl px-4 text-sm font-semibold"
              type="button"
              disabled={isConfirming}
              onClick={requestClose}
            >
              {cancelLabel}
            </button>
            <button
              className="btn-danger inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
              type="button"
              disabled={isConfirming}
              onClick={onConfirm}
            >
              {isConfirming ? <Loader2 className="animate-spin" size={17} /> : <Trash2 size={17} />}
              {confirmLabel}
            </button>
          </div>
        </div>
      )}
    </ModalFrame>
  )
}

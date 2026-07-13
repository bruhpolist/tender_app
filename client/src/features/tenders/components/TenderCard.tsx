import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import clsx from 'clsx'
import {
  Archive,
  CalendarDays,
  GripVertical,
  RotateCcw,
  Star,
  TrendingDown,
  Trash2,
} from 'lucide-react'
import { Metric } from '../../../components/ui/Metric'
import type { Tender } from '../../../types/tender'
import { formatCurrency, formatDate } from '../../../utils/format'
import { getTenderWorkflowStatus, workflowStatusMeta } from '../lib/workflowStatus'

type TenderCardProps = {
  tender: Tender
  index: number
  isMutating: boolean
  canBookmark: boolean
  reduction?: boolean
  isActiveDrag?: boolean
  sortable?: boolean
  onArchive: () => void
  onDelete?: () => void
  onToggleBookmark: () => void
  onOpen: () => void
}

type TenderCardViewProps = TenderCardProps & {
  dragHandleProps?: {
    ref?: (node: HTMLElement | null) => void
    attributes?: object
    listeners?: object
  }
  isDragging?: boolean
  isOverlay?: boolean
}

function TenderCardView({
  tender,
  index,
  isMutating,
  canBookmark,
  reduction = false,
  isActiveDrag = false,
  sortable = false,
  dragHandleProps,
  isDragging = false,
  isOverlay = false,
  onArchive,
  onDelete,
  onToggleBookmark,
  onOpen,
}: TenderCardViewProps) {
  const checklist = Array.isArray(tender.checklist) ? tender.checklist : []
  const checklistDone = checklist.filter((item) => item.checked).length
  const workflowStatus = getTenderWorkflowStatus(tender)
  const workflowMeta = workflowStatusMeta[workflowStatus]
  const dragAttributes = dragHandleProps?.attributes ?? {}
  const dragListeners = dragHandleProps?.listeners ?? {}

  return (
    <article
      className={clsx(
        'surface-card animate-card-enter flex h-full flex-col rounded-[1.15rem] p-4 text-left transition hover:-translate-y-1 hover:shadow-md',
        workflowStatus === 'not_passed'
          ? 'tender-card--not-passed'
          : workflowStatus === 'not_held'
          ? 'tender-card--not-held'
          : workflowStatus === 'cancelled'
          ? 'tender-card--cancelled'
          : workflowStatus === 'passed'
          ? 'tender-card--passed'
          : workflowStatus === 'awaiting_result'
          ? 'tender-card--submitted'
          : workflowStatus === 'ready_to_submit'
            ? 'tender-card--ready'
            : 'hover:border-[color:var(--border-strong)]',
        isDragging && 'z-10 opacity-80 shadow-xl',
        isActiveDrag && 'opacity-0',
        isOverlay && 'rotate-[1.5deg] scale-[1.02] shadow-xl',
      )}
      style={{
        pointerEvents: isOverlay ? 'none' : undefined,
        animationDelay: `${Math.min(index * 45, 240)}ms`,
      }}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <button
          className={clsx(
            'mt-1 rounded text-[color:var(--text-soft)] hover:text-[color:var(--text-primary)]',
            !sortable && 'cursor-default opacity-40 hover:text-[color:var(--text-soft)]',
          )}
          type="button"
          aria-label="Перетащить карточку"
          ref={dragHandleProps?.ref}
          disabled={!sortable}
          {...(dragAttributes as object)}
          {...(dragListeners as object)}
        >
          <GripVertical size={18} />
        </button>
        <button className="min-w-0 flex-1 text-left" type="button" onClick={onOpen}>
          <span className={clsx('workflow-badge mb-2', workflowMeta.className)}>
            {workflowMeta.label}
          </span>
          <h2 className="line-clamp-2 text-lg font-semibold leading-6 text-primary">
            {tender.title}
          </h2>
          <p className="text-muted mt-1 truncate text-sm">{tender.customer}</p>
        </button>
        <div className="flex items-center gap-2">
          {reduction && (
            <span
              className="inline-flex items-center rounded-xl px-2 py-2"
              style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#059669' }}
              title="Снижение"
            >
              <TrendingDown size={16} />
            </span>
          )}
          {canBookmark && (
            <button
              className="btn-icon rounded-xl p-2"
              type="button"
              title={tender.isBookmarked ? 'Убрать из закладок' : 'Добавить в закладки'}
              onClick={onToggleBookmark}
              style={tender.isBookmarked ? { color: '#d97706' } : undefined}
            >
              <Star size={17} fill={tender.isBookmarked ? 'currentColor' : 'none'} />
            </button>
          )}
          <button
            className="btn-icon rounded-xl p-2 disabled:opacity-50"
            type="button"
            disabled={isMutating}
            title={tender.status === 'active' ? 'Добавить в архив' : 'Вернуть в активные'}
            onClick={onArchive}
          >
            {tender.status === 'active' ? <Archive size={17} /> : <RotateCcw size={17} />}
          </button>
          {onDelete && (
            <button
              className="btn-danger inline-flex items-center justify-center rounded-xl p-2 disabled:opacity-50"
              type="button"
              disabled={isMutating}
              title="Удалить тендер"
              aria-label="Удалить тендер"
              onClick={onDelete}
            >
              <Trash2 size={17} />
            </button>
          )}
        </div>
      </div>
      <button className="flex flex-1 flex-col text-left" type="button" onClick={onOpen}>
        <div className="mt-auto grid grid-cols-2 gap-3">
          <Metric label="Заявлено" value={formatCurrency(tender.declaredPrice, 'BYN')} />
          <Metric label="Наша цена" value={formatCurrency(tender.ourPrice, 'BYN')} />
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 border-t pt-3 text-sm" style={{ borderColor: 'var(--border)', color: 'var(--text-soft)' }}>
          <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
            <CalendarDays size={16} />
            {formatDate(tender.deadline)}
            {tender.deadlineTime && <span>{tender.deadlineTime}</span>}
          </span>
          <span
            className="rounded-full px-2.5 py-1 text-xs font-semibold"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {checklistDone}/{checklist.length}
          </span>
        </div>
      </button>
    </article>
  )
}

export function TenderCard(props: TenderCardProps) {
  const sortableEnabled = props.sortable ?? true
  const sortable = useSortable({ id: props.tender.id })
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    sortable

  return (
    <div
      ref={setNodeRef}
      className="h-full"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      <TenderCardView
        {...props}
        sortable={sortableEnabled}
        dragHandleProps={{
          ref: setActivatorNodeRef,
          attributes,
          listeners,
        }}
        isDragging={isDragging}
      />
    </div>
  )
}

export function TenderCardOverlay(props: TenderCardProps) {
  return <TenderCardView {...props} isOverlay />
}

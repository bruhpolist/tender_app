import {
  closestCenter,
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { ArrowUpDown, Archive, Banknote, CalendarDays, Loader2, Plus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BoardState } from '../../../components/ui/BoardState'
import type { Tender, TenderStatus } from '../../../types/tender'
import { TenderCard, TenderCardOverlay } from './TenderCard'
import { TenderTabs } from './TenderTabs'

type TenderBoardProps = {
  tab: TenderStatus
  stats: Record<TenderStatus, number>
  tenders: Tender[]
  isLoading: boolean
  isError: boolean
  isArchiveMutating: boolean
  canBookmark: boolean
  onTabChange: (status: TenderStatus) => void
  onCreateTender: () => void
  onOpenTender: (tender: Tender) => void
  onArchiveTender: (tender: Tender) => void
  onDeleteTender: (tender: Tender) => void
  onToggleBookmark: (tender: Tender) => void
  onRetry: () => void
  onReorder: (status: TenderStatus, ids: string[]) => void
}

type SortMode = 'manual' | 'date' | 'declaredPrice' | 'ourPrice'

export function TenderBoard({
  tab,
  stats,
  tenders,
  isLoading,
  isError,
  isArchiveMutating,
  canBookmark,
  onTabChange,
  onCreateTender,
  onOpenTender,
  onArchiveTender,
  onDeleteTender,
  onToggleBookmark,
  onRetry,
  onReorder,
}: TenderBoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<SortMode>('manual')
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const activeTender = activeId ? tenders.find((tender) => tender.id === activeId) ?? null : null
  const sortedTenders = sortTenders(tenders, sortMode)

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id))
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    setActiveId(null)
    if (!over || active.id === over.id) return

    const oldIndex = sortedTenders.findIndex((tender) => tender.id === active.id)
    const newIndex = sortedTenders.findIndex((tender) => tender.id === over.id)
    const next = arrayMove(sortedTenders, oldIndex, newIndex)
    onReorder(tab, next.map((tender) => tender.id))
  }

  const handleDragCancel = () => {
    setActiveId(null)
  }

  return (
    <section className="surface-card rounded-[1.4rem] p-4 backdrop-blur">
      <div className="flex flex-col gap-4 border-b pb-4 sm:flex-row sm:items-center sm:justify-between" style={{ borderColor: 'var(--border)' }}>
        <TenderTabs currentTab={tab} stats={stats} onChange={onTabChange} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-secondary text-sm">
            {tab === 'active'
              ? 'Перетаскивайте карточки или сортируйте по полю'
              : 'Архив завершенных тендеров'}
          </span>
          <div className="inline-flex rounded-xl p-1" style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
            <SortButton
              active={sortMode === 'manual'}
              title="Ручная сортировка"
              icon={<ArrowUpDown size={16} />}
              onClick={() => setSortMode('manual')}
            />
            <SortButton
              active={sortMode === 'date'}
              title="Сортировать по дате"
              icon={<CalendarDays size={16} />}
              onClick={() => setSortMode('date')}
            />
            <SortButton
              active={sortMode === 'declaredPrice'}
              title="Сортировать по заявленной цене"
              icon={<Banknote size={16} />}
              onClick={() => setSortMode('declaredPrice')}
            />
            <SortButton
              active={sortMode === 'ourPrice'}
              title="Сортировать по нашей цене"
              icon={<Banknote size={16} className="rotate-180" />}
              onClick={() => setSortMode('ourPrice')}
            />
          </div>
        </div>
      </div>

      {isLoading && <BoardState icon={<Loader2 className="animate-spin" />} title="Загружаем тендеры" />}
      {isError && (
        <BoardState icon={<X />} title="Не удалось получить данные" actionLabel="Повторить" onAction={onRetry} />
      )}
      {!isLoading && !isError && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={sortMode === 'manual' ? handleDragStart : undefined}
          onDragCancel={sortMode === 'manual' ? handleDragCancel : undefined}
          onDragEnd={sortMode === 'manual' ? handleDragEnd : undefined}
        >
          <SortableContext
            items={sortedTenders.map((tender) => tender.id)}
            strategy={rectSortingStrategy}
          >
            <div className="grid items-stretch gap-4 pt-4 sm:grid-cols-2 xl:grid-cols-3">
              {sortedTenders.map((tender, index) => (
                <TenderCard
                  key={tender.id}
                  tender={tender}
                  index={index}
                  isMutating={isArchiveMutating}
                  canBookmark={canBookmark}
                  reduction={tender.reduction}
                  isActiveDrag={activeId === tender.id}
                  sortable={sortMode === 'manual'}
                  onArchive={() => onArchiveTender(tender)}
                  onDelete={() => onDeleteTender(tender)}
                  onToggleBookmark={() => onToggleBookmark(tender)}
                  onOpen={() => onOpenTender(tender)}
                />
              ))}
            </div>
          </SortableContext>
          {createPortal(
            <DragOverlay adjustScale={false}>
              {activeTender ? (
                <TenderCardOverlay
                  tender={activeTender}
                  index={0}
                  isMutating={isArchiveMutating}
                  canBookmark={canBookmark}
                  reduction={activeTender.reduction}
                  onArchive={() => onArchiveTender(activeTender)}
                  onToggleBookmark={() => onToggleBookmark(activeTender)}
                  onOpen={() => onOpenTender(activeTender)}
                />
              ) : null}
            </DragOverlay>,
            document.body,
          )}
          {sortedTenders.length === 0 && (
            <BoardState
              icon={tab === 'active' ? <Plus /> : <Archive />}
              title={tab === 'active' ? 'Активных тендеров пока нет' : 'Архив пуст'}
              actionLabel={tab === 'active' ? 'Добавить первый' : undefined}
              onAction={tab === 'active' ? onCreateTender : undefined}
            />
          )}
        </DndContext>
      )}
    </section>
  )
}

function SortButton({
  active,
  title,
  icon,
  onClick,
}: {
  active: boolean
  title: string
  icon: ReactNode
  onClick: () => void
}) {
  return (
    <button
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg transition"
      style={
        active
          ? { background: 'var(--surface-strong)', color: 'var(--accent)', boxShadow: 'var(--shadow-soft)' }
          : { color: 'var(--text-soft)' }
      }
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
    >
      {icon}
    </button>
  )
}

function sortTenders(tenders: Tender[], sortMode: SortMode) {
  const next = [...tenders]

  if (sortMode === 'manual') {
    return next
  }

  return next.sort((left, right) => {
    if (sortMode === 'date') {
      return compareDate(left.deadline, right.deadline) || left.position - right.position
    }

    if (sortMode === 'declaredPrice') {
      return compareNumber(left.declaredPrice, right.declaredPrice) || left.position - right.position
    }

    if (sortMode === 'ourPrice') {
      return compareNumber(left.ourPrice, right.ourPrice) || left.position - right.position
    }

    return 0
  })
}

function compareDate(left: string, right: string) {
  return new Date(left).getTime() - new Date(right).getTime()
}

function compareNumber(left: number, right: number) {
  return left - right
}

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
import { Archive, ArrowUpDown, Banknote, CalendarDays, Loader2, Plus, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BoardState } from '../../../components/ui/BoardState'
import { CustomSelect } from '../../../components/ui/CustomSelect'
import type { Tender, TenderStatus, TenderWorkflowStatus } from '../../../types/tender'
import { getTenderWorkflowStatus } from '../lib/workflowStatus'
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

type FilterMode = TenderWorkflowStatus | 'date'
type SortMode = 'manual' | 'date' | 'declaredPrice' | 'ourPrice'

const filterOptions: Array<{ value: FilterMode; label: string }> = [
  { value: 'in_progress', label: 'В работе' },
  { value: 'ready_to_submit', label: 'Готово' },
  { value: 'awaiting_result', label: 'Подано' },
  { value: 'date', label: 'По дате' },
]

const archiveFilterOptions: Array<{ value: FilterMode; label: string }> = [
  ...filterOptions,
  { value: 'passed', label: 'Выигранные' },
  { value: 'not_passed', label: 'Проигранные' },
  { value: 'not_held', label: 'Не состоялся' },
  { value: 'cancelled', label: 'Отмененные' },
]

const terminalFilterModes: TenderWorkflowStatus[] = ['passed', 'not_passed', 'not_held', 'cancelled']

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
  const [filterMode, setFilterMode] = useState<FilterMode>('date')
  const [sortMode, setSortMode] = useState<SortMode>('manual')
  const currentFilterOptions = tab === 'archived' ? archiveFilterOptions : filterOptions
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const activeTender = activeId ? tenders.find((tender) => tender.id === activeId) ?? null : null
  const visibleTenders = filterTenders(tenders, filterMode)

  useEffect(() => {
    if (tab === 'active' && terminalFilterModes.includes(filterMode as TenderWorkflowStatus)) {
      setFilterMode('date')
    }
  }, [filterMode, tab])

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id))
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    setActiveId(null)
    if (!over || active.id === over.id) return

    const oldIndex = visibleTenders.findIndex((tender) => tender.id === active.id)
    const newIndex = visibleTenders.findIndex((tender) => tender.id === over.id)
    const next = arrayMove(visibleTenders, oldIndex, newIndex)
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
          <CustomSelect
            className="w-full sm:w-auto"
            buttonClassName="w-full min-w-44 sm:w-auto"
            menuClassName="left-0 right-auto w-full sm:w-56"
            size="sm"
            value={filterMode}
            options={currentFilterOptions}
            ariaLabel="Фильтр тендеров"
            onChange={setFilterMode}
          />
          <div className="hidden rounded-xl p-1" style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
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
          onDragStart={handleDragStart}
          onDragCancel={handleDragCancel}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={visibleTenders.map((tender) => tender.id)}
            strategy={rectSortingStrategy}
          >
            <div className="grid items-stretch gap-4 pt-4 sm:grid-cols-2 xl:grid-cols-3">
              {visibleTenders.map((tender, index) => (
                <TenderCard
                  key={tender.id}
                  tender={tender}
                  index={index}
                  isMutating={isArchiveMutating}
                  canBookmark={canBookmark}
                  reduction={tender.reduction}
                  isActiveDrag={activeId === tender.id}
                  sortable={false}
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
          {visibleTenders.length === 0 && (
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

function filterTenders(tenders: Tender[], filterMode: FilterMode) {
  const next = [...tenders]

  if (filterMode === 'date') {
    return next.sort((left, right) => compareDate(left.deadline, right.deadline) || left.position - right.position)
  }

  return next.filter((tender) => getTenderWorkflowStatus(tender) === filterMode)
}

function compareDate(left: string, right: string) {
  return new Date(left).getTime() - new Date(right).getTime()
}

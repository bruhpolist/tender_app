import { useMemo, useState } from 'react'
import clsx from 'clsx'
import {
  useAddBookmarkMutation,
  useArchiveTenderMutation,
  useDeleteTenderMutation,
  useGetTendersQuery,
  useRemoveBookmarkMutation,
  useReorderTendersMutation,
  useRestoreTenderMutation,
} from '../../../services/tendersApi'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import type { AuthUser, Tender, TenderStatus } from '../../../types/tender'
import { workflowStatusMeta } from '../lib/workflowStatus'
import { TenderBoard } from './TenderBoard'
import { TenderDetailsModal } from './TenderDetailsModal'
import { TenderFormModal } from './TenderFormModal'
import { TenderImportModal } from './TenderImportModal'
import { TenderPageHeader } from './TenderPageHeader'
import { TenderStatistics } from './TenderStatistics'

type FormMode = 'create' | 'edit' | null
type PageTab = 'tenders' | 'statistics'
type LegendStatus = keyof typeof workflowStatusMeta

type TenderPageProps = {
  user: AuthUser
}

const statusLegend: LegendStatus[] = [
  'in_progress',
  'ready_to_submit',
  'awaiting_result',
  'passed',
  'not_passed',
  'not_held',
  'cancelled',
]

export function TenderPage({ user }: TenderPageProps) {
  const [pageTab, setPageTab] = useState<PageTab>('tenders')
  const [tab, setTab] = useState<TenderStatus>('active')
  const [formMode, setFormMode] = useState<FormMode>(null)
  const [isImportOpen, setIsImportOpen] = useState(false)
  const [selection, setSelection] = useState<Tender | null>(null)
  const [linkedTenderId, setLinkedTenderId] = useState(() => new URLSearchParams(window.location.search).get('tender'))
  const [deleteCandidate, setDeleteCandidate] = useState<Tender | null>(null)

  const { data = [], isLoading, isError, refetch } = useGetTendersQuery()
  const selectedTender = selection ?? data.find((tender) => tender.id === linkedTenderId) ?? null
  function setSelectedTender(tender: Tender | null) {
    if (linkedTenderId) {
      setLinkedTenderId(null)
      const url = new URL(window.location.href)
      url.searchParams.delete('tender')
      window.history.replaceState(window.history.state, '', url)
    }
    setSelection(tender)
  }
  const [archiveTender, archiveState] = useArchiveTenderMutation()
  const [restoreTender, restoreState] = useRestoreTenderMutation()
  const [deleteTender, deleteState] = useDeleteTenderMutation()
  const [reorderTenders] = useReorderTendersMutation()
  const [addBookmark] = useAddBookmarkMutation()
  const [removeBookmark] = useRemoveBookmarkMutation()

  const visibleTenders = useMemo(
    () =>
      data
        .filter((tender) => tender.status === tab)
        .sort((a, b) => a.position - b.position),
    [data, tab],
  )

  const stats = useMemo(
    () => ({
      active: data.filter((tender) => tender.status === 'active').length,
      archived: data.filter((tender) => tender.status === 'archived').length,
    }),
    [data],
  )

  const handleArchive = async (tender: Tender) => {
    if (tender.status === 'active') {
      return archiveTender(tender.id).unwrap()
    }

    return restoreTender(tender.id).unwrap()
  }

  const handleDetailsArchive = async (tender: Tender) => {
    await handleArchive(tender)
    setSelectedTender(null)
    setTab(tender.status === 'active' ? 'archived' : 'active')
  }

  const handleToggleBookmark = async (tender: Tender) => {
    if (tender.isBookmarked) {
      await removeBookmark(tender.id).unwrap()
      return
    }

    await addBookmark(tender.id).unwrap()
  }

  const handleDelete = async (tender: Tender) => {
    await deleteTender(tender.id).unwrap()
    if (selectedTender?.id === tender.id) {
      setSelectedTender(null)
    }
    setDeleteCandidate(null)
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <TenderPageHeader
        onCreateTender={() => setFormMode('create')}
        onImportTender={() => setIsImportOpen(true)}
      />

      <section className="status-map">
        <div className="status-map__header">
          <p className="status-map__eyebrow">Цветовая карта</p>
          <h2 className="status-map__title">Пульс тендеров</h2>
        </div>
        <div className="status-map__rail">
          {statusLegend.map((status) => {
            const meta = workflowStatusMeta[status]

            return (
              <span key={status} className={clsx('workflow-badge status-map__badge', meta.className)}>
                {meta.label}
              </span>
            )
          })}
        </div>
      </section>

      <div className="inline-flex w-full rounded-xl p-1 sm:w-fit" style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
        <PageTabButton active={pageTab === 'tenders'} onClick={() => setPageTab('tenders')}>
          Тендеры
        </PageTabButton>
        <PageTabButton active={pageTab === 'statistics'} onClick={() => setPageTab('statistics')}>
          Статистика
        </PageTabButton>
      </div>

      {pageTab === 'tenders' ? (
        <TenderBoard
          tab={tab}
          stats={stats}
          tenders={visibleTenders}
          isLoading={isLoading}
          isError={isError}
          isArchiveMutating={archiveState.isLoading || restoreState.isLoading || deleteState.isLoading}
          canBookmark={Boolean(user)}
          onTabChange={setTab}
          onCreateTender={() => setFormMode('create')}
          onOpenTender={setSelectedTender}
          onArchiveTender={(tender) => void handleArchive(tender)}
          onDeleteTender={setDeleteCandidate}
          onToggleBookmark={(tender) => void handleToggleBookmark(tender)}
          onRetry={() => void refetch()}
          onReorder={(status, ids) => void reorderTenders({ status, ids })}
        />
      ) : (
        <TenderStatistics tenders={data} onOpenTender={setSelectedTender} />
      )}

      {formMode === 'create' && (
        <TenderFormModal mode="create" onClose={() => setFormMode(null)} />
      )}

      {isImportOpen && (
        <TenderImportModal
          onClose={() => setIsImportOpen(false)}
          onImported={(tender) => {
            setIsImportOpen(false)
            setSelectedTender(tender)
            setFormMode('edit')
          }}
        />
      )}

      {selectedTender && (
        <TenderDetailsModal
          tender={selectedTender}
          user={user}
          onClose={() => setSelectedTender(null)}
          onEdit={() => setFormMode('edit')}
          onTenderChange={setSelectedTender}
          onArchive={() => void handleDetailsArchive(selectedTender)}
          onDeleted={() => setSelectedTender(null)}
        />
      )}

      {formMode === 'edit' && selectedTender && (
        <TenderFormModal
          mode="edit"
          tender={selectedTender}
          onClose={() => setFormMode(null)}
          onSaved={setSelectedTender}
        />
      )}

      {deleteCandidate && (
        <ConfirmDialog
          title="Удаление тендера"
          message="Тендер будет удален из базы вместе с комментариями, вложениями и закладками. Это действие нельзя отменить."
          isConfirming={deleteState.isLoading}
          onCancel={() => setDeleteCandidate(null)}
          onConfirm={() => void handleDelete(deleteCandidate)}
        />
      )}
    </main>
  )
}

function PageTabButton({
  active,
  children,
  onClick,
}: {
  active: boolean
  children: string
  onClick: () => void
}) {
  return (
    <button
      className={clsx(
        'flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition sm:flex-none',
        active && 'shadow-sm',
      )}
      style={
        active
          ? { background: 'var(--surface-strong)', color: 'var(--text-primary)' }
          : { color: 'var(--text-soft)' }
      }
      type="button"
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

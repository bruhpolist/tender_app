import { useMemo, useState } from 'react'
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
import { TenderBoard } from './TenderBoard'
import { TenderDetailsModal } from './TenderDetailsModal'
import { TenderFormModal } from './TenderFormModal'
import { TenderPageHeader } from './TenderPageHeader'

type FormMode = 'create' | 'edit' | null

type TenderPageProps = {
  user: AuthUser
}

export function TenderPage({ user }: TenderPageProps) {
  const [tab, setTab] = useState<TenderStatus>('active')
  const [formMode, setFormMode] = useState<FormMode>(null)
  const [selectedTender, setSelectedTender] = useState<Tender | null>(null)
  const [deleteCandidate, setDeleteCandidate] = useState<Tender | null>(null)

  const { data = [], isLoading, isError, refetch } = useGetTendersQuery()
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
      <TenderPageHeader onCreateTender={() => setFormMode('create')} />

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

      {formMode === 'create' && (
        <TenderFormModal mode="create" onClose={() => setFormMode(null)} />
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

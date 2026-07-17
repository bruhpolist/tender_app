import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import clsx from 'clsx'
import {
  Archive,
  ArrowUpRight,
  Check,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Paperclip,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import { CustomSelect } from '../../../components/ui/CustomSelect'
import { InfoRow } from '../../../components/ui/InfoRow'
import { ModalFrame } from '../../../components/ui/ModalFrame'
import {
  useCreateCommentMutation,
  useDeleteAttachmentMutation,
  useDeleteTenderMutation,
  useGetAttachmentsQuery,
  useGetCommentsQuery,
  useGetUsersQuery,
  useUpdateCommentMutation,
  useUpdateTenderMutation,
  useUploadAttachmentMutation,
} from '../../../services/tendersApi'
import { apiUrl } from '../../../services/apiConfig'
import type { AuthUser, Tender, TenderWorkflowStatus } from '../../../types/tender'
import { fileToBase64, formatFileSize } from '../../../utils/files'
import { formatCurrency, formatDate } from '../../../utils/format'
import {
  getTenderWorkflowStatus,
  getWorkflowPatch,
  workflowStatusMeta,
} from '../lib/workflowStatus'
import { TechnicalProposalModal } from './TechnicalProposalModal'

type TenderDetailsModalProps = {
  tender: Tender
  user: AuthUser
  onClose: () => void
  onEdit: () => void
  onTenderChange: (tender: Tender) => void
  onArchive: () => void
  onDeleted: () => void
}

const terminalWorkflowStatuses: TenderWorkflowStatus[] = ['passed', 'not_passed', 'not_held', 'cancelled']

export function TenderDetailsModal({
  tender,
  user,
  onClose,
  onEdit,
  onTenderChange,
  onArchive,
  onDeleted,
}: TenderDetailsModalProps) {
  const [comment, setComment] = useState('')
  const [isTechnicalProposalOpen, setIsTechnicalProposalOpen] = useState(false)
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const [isWorkflowSelectOpen, setIsWorkflowSelectOpen] = useState(false)
  const [outcomeReason, setOutcomeReason] = useState(tender.outcomeReason ?? '')
  const [outcomeCompetitor, setOutcomeCompetitor] = useState(tender.outcomeCompetitor ?? '')
  const [outcomeError, setOutcomeError] = useState('')
  const [isLostOutcomeFormOpen, setIsLostOutcomeFormOpen] = useState(false)
  const [isLostOutcomeEditing, setIsLostOutcomeEditing] = useState(false)
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingCommentBody, setEditingCommentBody] = useState('')
  const [commentError, setCommentError] = useState('')
  const [attachmentError, setAttachmentError] = useState('')
  const [updateTender, updateState] = useUpdateTenderMutation()
  const [createComment, createCommentState] = useCreateCommentMutation()
  const [updateComment, updateCommentState] = useUpdateCommentMutation()
  const [uploadAttachment, uploadAttachmentState] = useUploadAttachmentMutation()
  const [deleteAttachment, deleteAttachmentState] = useDeleteAttachmentMutation()
  const [deleteTender, deleteTenderState] = useDeleteTenderMutation()
  const { data: users = [], isLoading: isUsersLoading } = useGetUsersQuery()
  const { data: comments = [], isLoading: isCommentsLoading } = useGetCommentsQuery(tender.id)
  const { data: attachments = [], isLoading: isAttachmentsLoading } =
    useGetAttachmentsQuery(tender.id)
  const currentWorkflowStatus = getTenderWorkflowStatus(tender)
  const checklist = Array.isArray(tender.checklist) ? tender.checklist : []
  const providedDocuments = Array.isArray(tender.providedDocuments) ? tender.providedDocuments : []

  useEffect(() => {
    setOutcomeReason(tender.outcomeReason ?? '')
    setOutcomeCompetitor(tender.outcomeCompetitor ?? '')
    setOutcomeError('')
    setIsLostOutcomeFormOpen(false)
    setIsLostOutcomeEditing(false)
    setEditingCommentId(null)
    setEditingCommentBody('')
    setCommentError('')
  }, [tender.id, tender.outcomeReason, tender.outcomeCompetitor])

  const toggleChecklist = async (itemId: string) => {
    const nextChecklist = checklist.map((item) =>
      item.id === itemId ? { ...item, checked: !item.checked } : item,
    )

    onTenderChange({ ...tender, checklist: nextChecklist })

    try {
      const saved = await updateTender({ id: tender.id, patch: { checklist: nextChecklist } }).unwrap()
      onTenderChange({ ...saved, submissionMethod: tender.submissionMethod })
    } catch {
      onTenderChange(tender)
    }
  }

  const setWorkflowStatus = async (workflowStatus: TenderWorkflowStatus) => {
    if (workflowStatus === 'not_passed') {
      setOutcomeReason(tender.outcomeReason ?? '')
      setOutcomeCompetitor(tender.outcomeCompetitor ?? '')
      setOutcomeError('')
      setIsLostOutcomeFormOpen(true)
      setIsWorkflowSelectOpen(false)
      return
    }

    const nextStatus = terminalWorkflowStatuses.includes(workflowStatus) ? 'archived' : tender.status
    const patch = {
      ...getWorkflowPatch(workflowStatus),
      outcomeReason: '',
      outcomeCompetitor: '',
    }
    onTenderChange({ ...tender, ...patch, status: nextStatus })
    setIsWorkflowSelectOpen(false)

    try {
      const saved = await updateTender({ id: tender.id, patch }).unwrap()
      onTenderChange({ ...saved, submissionMethod: tender.submissionMethod })
    } catch {
      onTenderChange(tender)
    }
  }

  const assignTender = async (assigneeUserId: string | null) => {
    const patch = { assigneeUserId }
    onTenderChange({
      ...tender,
      assigneeUserId,
      assignee: users.find((item) => item.id === assigneeUserId) ?? null,
    })

    try {
      const saved = await updateTender({ id: tender.id, patch }).unwrap()
      onTenderChange({ ...saved, submissionMethod: tender.submissionMethod })
    } catch {
      onTenderChange(tender)
    }
  }

  const saveOutcomeReason = async () => {
    const nextReason = outcomeReason.trim()
    const nextCompetitor = outcomeCompetitor.trim()
    if (!nextReason) {
      setOutcomeError('Укажите причину проигрыша.')
      return
    }

    if (
      currentWorkflowStatus === 'not_passed' &&
      nextReason === (tender.outcomeReason ?? '') &&
      nextCompetitor === (tender.outcomeCompetitor ?? '')
    ) {
      setIsLostOutcomeFormOpen(false)
      setIsLostOutcomeEditing(false)
      return
    }

    const patch = {
      ...getWorkflowPatch('not_passed'),
      outcomeReason: nextReason,
      outcomeCompetitor: nextCompetitor,
    }
    onTenderChange({ ...tender, ...patch, status: 'archived' })

    try {
      const saved = await updateTender({ id: tender.id, patch }).unwrap()
      onTenderChange({ ...saved, submissionMethod: tender.submissionMethod })
      setOutcomeError('')
      setIsLostOutcomeFormOpen(false)
      setIsLostOutcomeEditing(false)
    } catch {
      setOutcomeReason(tender.outcomeReason ?? '')
      setOutcomeCompetitor(tender.outcomeCompetitor ?? '')
      onTenderChange(tender)
    }
  }

  const handleAttachmentChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setAttachmentError('')

    try {
      const dataBase64 = await fileToBase64(file)
      await uploadAttachment({
        tenderId: tender.id,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        dataBase64,
      }).unwrap()
    } catch {
      setAttachmentError('Не удалось загрузить вложение. Проверьте размер файла и попробуйте еще раз.')
    }
  }

  const handleDeleteAttachment = async (attachmentId: string) => {
    setAttachmentError('')

    try {
      await deleteAttachment({ tenderId: tender.id, attachmentId }).unwrap()
    } catch {
      setAttachmentError('Не удалось удалить вложение.')
    }
  }

  const handleCommentSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const body = comment.trim()
    if (!body) return

    setCommentError('')
    try {
      await createComment({ tenderId: tender.id, body }).unwrap()
      setComment('')
    } catch {
      setCommentError('Не удалось отправить комментарий.')
    }
  }

  const startCommentEditing = (commentId: string, body: string) => {
    setEditingCommentId(commentId)
    setEditingCommentBody(body)
    setCommentError('')
  }

  const cancelCommentEditing = () => {
    setEditingCommentId(null)
    setEditingCommentBody('')
    setCommentError('')
  }

  const saveCommentEditing = async (commentId: string) => {
    const body = editingCommentBody.trim()
    if (!body) return

    setCommentError('')
    try {
      await updateComment({ tenderId: tender.id, commentId, body }).unwrap()
      cancelCommentEditing()
    } catch {
      setCommentError('Не удалось сохранить комментарий.')
    }
  }

  const startLostOutcomeEditing = () => {
    setOutcomeReason(tender.outcomeReason ?? '')
    setOutcomeCompetitor(tender.outcomeCompetitor ?? '')
    setOutcomeError('')
    setIsLostOutcomeEditing(true)
  }

  const cancelLostOutcomeEditing = () => {
    setOutcomeReason(tender.outcomeReason ?? '')
    setOutcomeCompetitor(tender.outcomeCompetitor ?? '')
    setOutcomeError('')
    setIsLostOutcomeFormOpen(false)
    setIsLostOutcomeEditing(false)
  }

  const handleDeleteTender = async () => {
    await deleteTender(tender.id).unwrap()
    onDeleted()
  }

  const workflowActions: Array<{ status: TenderWorkflowStatus; label: string }> = [
    { status: 'in_progress', label: 'В работе' },
    { status: 'ready_to_submit', label: 'Готово' },
    { status: 'awaiting_result', label: 'Подано' },
  ]
  const archiveWorkflowActions: Array<{ status: TenderWorkflowStatus; label: string }> = [
    { status: 'passed', label: 'Выиграли' },
    { status: 'not_passed', label: 'Проиграли' },
    { status: 'not_held', label: 'Не состоялся' },
    { status: 'cancelled', label: 'Отменен' },
  ]
  const availableWorkflowActions = [...workflowActions, ...archiveWorkflowActions]
  const currentWorkflowMeta = workflowStatusMeta[currentWorkflowStatus]
  const assigneeOptions = [
    { value: '', label: 'Не назначен' },
    ...users.map((item) => ({
      value: item.id,
      label: item.nickname || item.email,
    })),
  ]

  return (
    <>
      <ModalFrame
        title={tender.title}
        onClose={onClose}
        headerActions={
          <>
            <CustomSelect
              className="hidden sm:inline-flex"
              buttonClassName="max-w-[19rem]"
              menuClassName="w-72"
              size="sm"
              value={tender.assigneeUserId ?? ''}
              options={assigneeOptions}
              disabled={isUsersLoading || updateState.isLoading}
              ariaLabel="Исполнитель"
              icon={<UserPlus size={16} />}
              onChange={(value) => void assignTender(value || null)}
            />
            <button
              className="btn-danger inline-flex h-fit items-center justify-center rounded-xl p-2 disabled:opacity-60"
              type="button"
              disabled={deleteTenderState.isLoading}
              title="Удалить тендер"
              aria-label="Удалить тендер"
              onClick={() => setIsDeleteConfirmOpen(true)}
            >
              {deleteTenderState.isLoading ? (
                <Loader2 className="animate-spin" size={20} />
              ) : (
                <Trash2 size={20} />
              )}
            </button>
          </>
        }
      >
        <div className="max-h-[calc(87vh-73px)] overflow-y-auto p-5">
          <CustomSelect
            className="mb-5 flex w-full sm:hidden"
            buttonClassName="w-full"
            menuClassName="left-0 right-auto w-full"
            value={tender.assigneeUserId ?? ''}
            options={assigneeOptions}
            disabled={isUsersLoading || updateState.isLoading}
            ariaLabel="Исполнитель"
            icon={<UserPlus size={16} />}
            onChange={(value) => void assignTender(value || null)}
          />
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="surface-card-strong rounded-[1.15rem] p-4">
              <h3 className="text-primary mb-3 flex items-center gap-2 font-semibold">
                <FileText size={18} />
                Данные заявки
              </h3>
              <InfoRow label="Заказчик" value={tender.title} />
              <InfoRow label="Название тендера" value={tender.customer} />
              <div className="grid grid-cols-2 gap-3 border-b py-2" style={{ borderColor: 'var(--border)' }}>
                <div>
                  <p className="text-muted text-xs font-semibold uppercase tracking-wide">Срок подачи</p>
                  <div className="text-primary mt-1 break-words text-sm">{formatDate(tender.deadline)}</div>
                </div>
                <div>
                  <p className="text-muted text-xs font-semibold uppercase tracking-wide">Время подачи</p>
                  <div className="text-primary mt-1 break-words text-sm">
                    {tender.deadlineTime || 'Не указано'}
                  </div>
                </div>
              </div>
              <InfoRow label="Способ подачи" value={tender.submissionMethod || 'Не указано'} />
              <InfoRow label="Сайт" value={tender.tenderSource || 'Не указан'} />
              <InfoRow
                label="Заявленная стоимость"
                value={tender.declaredPrice > 0 ? formatCurrency(tender.declaredPrice, 'BYN') : 'Не указана'}
              />
              <InfoRow
                label="Предпочтительная стоимость"
                value={tender.preferredPrice > 0 ? formatCurrency(tender.preferredPrice, 'BYN') : 'Не указана'}
              />
              <InfoRow label="Наша стоимость" value={formatCurrency(tender.ourPrice, 'BYN')} />
              <InfoRow
                label="Ссылка на тендер"
                value={
                  tender.tenderUrl ? (
                    <a
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ color: 'var(--accent)' }}
                      href={tender.tenderUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Открыть
                      <ExternalLink size={14} />
                    </a>
                  ) : (
                    'Не указана'
                  )
                }
              />
              <InfoRow label="Снижение" value={tender.reduction ? 'Да' : 'Нет'} />
              <InfoRow
                label="Срок реализации"
                value={tender.implementationDeadline || 'Не указано'}
              />
            </section>

            <section className="surface-card-strong rounded-[1.15rem] p-4">
              <h3 className="text-primary mb-3 flex items-center gap-2 font-semibold">
                <Check size={18} />
                Чек-лист документации
              </h3>
              <div className="space-y-2">
                {checklist.map((item) => (
                  <label
                    key={item.id}
                    className="hover:bg-[color:var(--surface-muted)] flex cursor-pointer items-start gap-3 rounded-xl p-2 transition"
                  >
                    <input
                      className="mt-1 size-4 accent-teal-700"
                      type="checkbox"
                      checked={item.checked}
                      disabled={updateState.isLoading}
                      onChange={() => void toggleChecklist(item.id)}
                    />
                    <span
                      className={clsx(
                        'text-sm',
                        item.checked ? 'line-through text-[color:var(--text-soft)]' : 'text-secondary',
                      )}
                    >
                      {item.title}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          </div>

          <section className="surface-card-strong mt-5 rounded-[1.15rem] p-4">
            <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-primary flex items-center gap-2 font-semibold">
                <Paperclip size={18} />
                Вложения
              </h3>
              <label className="btn-secondary inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold">
                {uploadAttachmentState.isLoading ? (
                  <Loader2 className="animate-spin" size={16} />
                ) : (
                  <Upload size={16} />
                )}
                Загрузить
                <input
                  className="hidden"
                  type="file"
                  disabled={uploadAttachmentState.isLoading}
                  onChange={(event) => void handleAttachmentChange(event)}
                />
              </label>
            </div>

            {attachmentError && (
              <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
                {attachmentError}
              </p>
            )}

            {isAttachmentsLoading && (
              <div className="text-muted flex items-center gap-2 text-sm">
                <Loader2 className="animate-spin" size={16} />
                Загружаем вложения...
              </div>
            )}
            {!isAttachmentsLoading && attachments.length === 0 && (
              <p className="text-muted text-sm">Вложения пока не загружены.</p>
            )}
            <div className="space-y-2">
              {attachments.map((attachment) => (
                <article
                  key={attachment.id}
                  className="surface-muted flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-primary truncate text-sm font-semibold">{attachment.fileName}</p>
                    <p className="text-muted mt-1 text-xs">{formatFileSize(attachment.size)}</p>
                  </div>
                  <div className="flex gap-2">
                    <a
                      className="btn-secondary inline-flex h-9 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold"
                      href={apiUrl(`/api/tenders/${tender.id}/attachments/${attachment.id}/download`)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download size={16} />
                      Скачать
                    </a>
                    <button
                      className="btn-icon inline-flex h-9 items-center justify-center rounded-xl px-3 disabled:opacity-60"
                      type="button"
                      disabled={deleteAttachmentState.isLoading}
                      title="Удалить вложение"
                      onClick={() => void handleDeleteAttachment(attachment.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {providedDocuments.length > 0 && (
            <section className="surface-card-strong mt-5 rounded-[1.15rem] p-4">
              <h3 className="text-primary mb-3 flex items-center gap-2 font-semibold">
                <FileText size={18} />
                Предоставленные документы
              </h3>
              <div className="space-y-2">
                {providedDocuments.map((document) => (
                  <a
                    key={`${document.href}-${document.name}`}
                    className="surface-muted flex items-center justify-between gap-3 rounded-xl p-3 text-sm font-semibold text-secondary transition hover:border-[color:var(--border-strong)]"
                    href={document.href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span className="min-w-0 truncate">{document.name}</span>
                    <ExternalLink size={15} />
                  </a>
                ))}
              </div>
            </section>
          )}

          <section className="surface-card-strong mt-5 rounded-[1.15rem] p-4">
            <div className="mb-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-primary font-semibold">Дополнительная информация</h3>
              <button
                className="btn-secondary inline-flex h-9 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold"
                type="button"
                onClick={() => setIsTechnicalProposalOpen(true)}
              >
                <FileText size={16} />
                Тех предложение
              </button>
            </div>
            <p className="text-secondary whitespace-pre-wrap text-sm leading-6">
              {tender.description || 'Дополнительная информация не заполнена.'}
            </p>
          </section>

          <section className="surface-card-strong mt-5 rounded-[1.15rem] p-4">
            <h3 className="text-primary mb-3 flex items-center gap-2 font-semibold">
              <MessageSquare size={18} />
              Комментарии
            </h3>

            <div className="space-y-3">
              {isCommentsLoading && (
                <div className="text-muted flex items-center gap-2 text-sm">
                  <Loader2 className="animate-spin" size={16} />
                  Загружаем комментарии...
                </div>
              )}
              {comments.map((item) => (
                <article key={item.id} className="surface-muted rounded-xl p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-primary text-sm font-semibold">
                      {item.author.nickname || item.author.email}
                    </p>
                    <div className="flex items-center gap-2">
                      <time className="text-muted text-xs">
                        {new Intl.DateTimeFormat('ru-RU', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }).format(new Date(item.createdAt))}
                        {item.updatedAt !== item.createdAt && ' · изменено'}
                      </time>
                      {item.author.id === user.id && editingCommentId !== item.id && (
                        <button
                          className="btn-icon inline-flex size-8 items-center justify-center rounded-lg disabled:opacity-60"
                          type="button"
                          title="Редактировать комментарий"
                          aria-label="Редактировать комментарий"
                          disabled={updateCommentState.isLoading}
                          onClick={() => startCommentEditing(item.id, item.body)}
                        >
                          <Pencil size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  {editingCommentId === item.id ? (
                    <div className="mt-3 flex flex-col gap-3">
                      <textarea
                        className="input min-h-24 resize-y"
                        value={editingCommentBody}
                        disabled={updateCommentState.isLoading}
                        onChange={(event) => setEditingCommentBody(event.target.value)}
                      />
                      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                        <button
                          className="btn-secondary inline-flex h-9 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold"
                          type="button"
                          disabled={updateCommentState.isLoading}
                          onClick={cancelCommentEditing}
                        >
                          <X size={16} />
                          Отмена
                        </button>
                        <button
                          className="btn-primary inline-flex h-9 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold disabled:opacity-60"
                          type="button"
                          disabled={updateCommentState.isLoading || !editingCommentBody.trim()}
                          onClick={() => void saveCommentEditing(item.id)}
                        >
                          {updateCommentState.isLoading ? (
                            <Loader2 className="animate-spin" size={16} />
                          ) : (
                            <Check size={16} />
                          )}
                          Сохранить
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-secondary mt-2 whitespace-pre-wrap text-sm leading-6">
                      {item.body}
                    </p>
                  )}
                </article>
              ))}
              {!isCommentsLoading && comments.length === 0 && (
                <p className="text-muted text-sm">Комментариев пока нет.</p>
              )}
            </div>

            {commentError && (
              <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
                {commentError}
              </p>
            )}

            <form className="mt-4 flex flex-col gap-3" onSubmit={handleCommentSubmit}>
              <textarea
                className="input min-h-24 resize-y"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder={`${user.nickname}, оставьте комментарий...`}
              />
              <button
                className="btn-primary inline-flex h-10 items-center justify-center gap-2 self-end rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
                type="submit"
                disabled={createCommentState.isLoading || !comment.trim()}
              >
                {createCommentState.isLoading ? (
                  <Loader2 className="animate-spin" size={17} />
                ) : (
                  <Send size={17} />
                )}
                Отправить
              </button>
            </form>
          </section>

          {(currentWorkflowStatus === 'not_passed' || isLostOutcomeFormOpen) && (
            <section className="surface-card-strong mt-5 rounded-[1.15rem] p-4">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-primary font-semibold">Причина проигрыша</h3>
                {currentWorkflowStatus === 'not_passed' && !isLostOutcomeFormOpen && !isLostOutcomeEditing && (
                  <button
                    className="btn-secondary inline-flex h-9 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold"
                    type="button"
                    disabled={updateState.isLoading}
                    onClick={startLostOutcomeEditing}
                  >
                    <Pencil size={16} />
                    Редактировать
                  </button>
                )}
              </div>

              {currentWorkflowStatus === 'not_passed' && !isLostOutcomeFormOpen && !isLostOutcomeEditing ? (
                <div className="space-y-3">
                  <div>
                    <p className="text-muted text-xs font-semibold uppercase tracking-wide">Комментарий</p>
                    <p className="text-secondary mt-1 whitespace-pre-wrap text-sm leading-6">
                      {tender.outcomeReason || 'Причина проигрыша не указана.'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted text-xs font-semibold uppercase tracking-wide">Кому проиграли</p>
                    <p className="text-secondary mt-1 text-sm">
                      {tender.outcomeCompetitor || 'Не указано'}
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <label className="text-primary mb-2 block font-semibold" htmlFor="outcome-reason">
                    Комментарий
                  </label>
                  <textarea
                    id="outcome-reason"
                    className="input min-h-24 resize-y"
                    value={outcomeReason}
                    disabled={updateState.isLoading}
                    placeholder="Почему проиграли"
                    required
                    onChange={(event) => {
                      setOutcomeReason(event.target.value)
                      if (event.target.value.trim()) setOutcomeError('')
                    }}
                  />
                  <label className="text-primary mb-2 mt-4 block font-semibold" htmlFor="outcome-competitor">
                    Кому проиграли
                  </label>
                  <input
                    id="outcome-competitor"
                    className="input"
                    value={outcomeCompetitor}
                    disabled={updateState.isLoading}
                    placeholder="Название компании или участника"
                    onChange={(event) => setOutcomeCompetitor(event.target.value)}
                  />
                  {outcomeError && (
                    <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
                      {outcomeError}
                    </p>
                  )}
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
                    {(isLostOutcomeFormOpen || isLostOutcomeEditing) && (
                      <button
                        className="btn-secondary h-10 rounded-xl px-4 text-sm font-semibold"
                        type="button"
                        disabled={updateState.isLoading}
                        onClick={cancelLostOutcomeEditing}
                      >
                        Отмена
                      </button>
                    )}
                  <button
                    className="btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
                    type="button"
                    disabled={updateState.isLoading}
                    onClick={() => void saveOutcomeReason()}
                  >
                    {updateState.isLoading && <Loader2 className="animate-spin" size={17} />}
                    Сохранить проигрыш
                  </button>
                  </div>
                </>
              )}
            </section>
          )}

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
            <div className="relative sm:mr-auto">
              <button
                className={clsx(
                  'btn-secondary inline-flex h-10 min-w-48 items-center justify-between gap-3 rounded-xl px-4 text-sm font-semibold transition disabled:opacity-60',
                  currentWorkflowMeta.className,
                )}
                type="button"
                disabled={updateState.isLoading}
                aria-expanded={isWorkflowSelectOpen}
                onClick={() => setIsWorkflowSelectOpen((value) => !value)}
              >
                <span className="inline-flex items-center gap-2">
                  <Check size={17} />
                  {currentWorkflowMeta.label}
                </span>
                <ChevronUp
                  className={clsx('transition', isWorkflowSelectOpen && 'rotate-180')}
                  size={17}
                />
              </button>

              {isWorkflowSelectOpen && (
                <div className="surface-card-strong absolute bottom-full left-0 z-20 mb-2 w-full min-w-56 overflow-hidden rounded-xl p-1 shadow-xl">
                  {availableWorkflowActions.map((action) => {
                    const isActive = currentWorkflowStatus === action.status
                    const meta = workflowStatusMeta[action.status]

                    return (
                      <button
                        key={action.status}
                        className={clsx(
                          'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-[color:var(--surface-muted)] disabled:opacity-60',
                          isActive ? meta.className : 'text-secondary',
                        )}
                        type="button"
                        disabled={updateState.isLoading}
                        onClick={() => void setWorkflowStatus(action.status)}
                      >
                        {action.label}
                        {isActive && <Check size={16} />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            <button className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold" type="button" onClick={onEdit}>
              <ArrowUpRight size={17} />
              Редактировать
            </button>
            <button className="btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold" type="button" onClick={onArchive}>
              {tender.status === 'active' ? <Archive size={17} /> : <RotateCcw size={17} />}
              {tender.status === 'active' ? 'В архив' : 'В активные'}
            </button>
          </div>
        </div>
      </ModalFrame>

      {isTechnicalProposalOpen && (
        <TechnicalProposalModal
          tender={tender}
          onClose={() => setIsTechnicalProposalOpen(false)}
          onTenderChange={onTenderChange}
        />
      )}

      {isDeleteConfirmOpen && (
        <ConfirmDialog
          title="Удаление тендера"
          message="Тендер будет удален из базы вместе с комментариями, вложениями и закладками. Это действие нельзя отменить."
          isConfirming={deleteTenderState.isLoading}
          onCancel={() => setIsDeleteConfirmOpen(false)}
          onConfirm={() => void handleDeleteTender()}
        />
      )}
    </>
  )
}

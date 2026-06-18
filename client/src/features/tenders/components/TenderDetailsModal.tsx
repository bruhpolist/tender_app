import { useState, type ChangeEvent, type FormEvent } from 'react'
import clsx from 'clsx'
import {
  Archive,
  ArrowUpRight,
  Check,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Send,
  Trash2,
  Upload,
} from 'lucide-react'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import { InfoRow } from '../../../components/ui/InfoRow'
import { ModalFrame } from '../../../components/ui/ModalFrame'
import {
  useCreateCommentMutation,
  useDeleteAttachmentMutation,
  useDeleteTenderMutation,
  useGetAttachmentsQuery,
  useGetCommentsQuery,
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
  const [attachmentError, setAttachmentError] = useState('')
  const [updateTender, updateState] = useUpdateTenderMutation()
  const [createComment, createCommentState] = useCreateCommentMutation()
  const [uploadAttachment, uploadAttachmentState] = useUploadAttachmentMutation()
  const [deleteAttachment, deleteAttachmentState] = useDeleteAttachmentMutation()
  const [deleteTender, deleteTenderState] = useDeleteTenderMutation()
  const { data: comments = [], isLoading: isCommentsLoading } = useGetCommentsQuery(tender.id)
  const { data: attachments = [], isLoading: isAttachmentsLoading } =
    useGetAttachmentsQuery(tender.id)
  const currentWorkflowStatus = getTenderWorkflowStatus(tender)

  const toggleChecklist = async (itemId: string) => {
    const checklist = tender.checklist.map((item) =>
      item.id === itemId ? { ...item, checked: !item.checked } : item,
    )

    onTenderChange({ ...tender, checklist })

    try {
      const saved = await updateTender({ id: tender.id, patch: { checklist } }).unwrap()
      onTenderChange({ ...saved, submissionMethod: tender.submissionMethod })
    } catch {
      onTenderChange(tender)
    }
  }

  const setWorkflowStatus = async (workflowStatus: TenderWorkflowStatus) => {
    const patch = getWorkflowPatch(workflowStatus)
    onTenderChange({ ...tender, ...patch })

    try {
      const saved = await updateTender({ id: tender.id, patch }).unwrap()
      onTenderChange({ ...saved, submissionMethod: tender.submissionMethod })
    } catch {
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

    await createComment({ tenderId: tender.id, body }).unwrap()
    setComment('')
  }

  const handleDeleteTender = async () => {
    await deleteTender(tender.id).unwrap()
    onDeleted()
  }

  const workflowActions: Array<{ status: TenderWorkflowStatus; label: string }> = [
    { status: 'in_progress', label: 'В работе' },
    { status: 'ready_to_submit', label: 'Готово' },
    { status: 'awaiting_result', label: 'Подано' },
    { status: 'completed', label: 'Завершено' },
  ]

  return (
    <>
      <ModalFrame
        title={tender.customer}
        onClose={onClose}
        headerActions={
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
        }
      >
        <div className="max-h-[calc(87vh-73px)] overflow-y-auto p-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="surface-card-strong rounded-[1.15rem] p-4">
              <h3 className="text-primary mb-3 flex items-center gap-2 font-semibold">
                <FileText size={18} />
                Данные заявки
              </h3>
              <InfoRow label="Заказчик" value={tender.title} />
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
                {tender.checklist.map((item) => (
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
                    <time className="text-muted text-xs">
                      {new Intl.DateTimeFormat('ru-RU', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(item.createdAt))}
                    </time>
                  </div>
                  <p className="text-secondary mt-2 whitespace-pre-wrap text-sm leading-6">
                    {item.body}
                  </p>
                </article>
              ))}
              {!isCommentsLoading && comments.length === 0 && (
                <p className="text-muted text-sm">Комментариев пока нет.</p>
              )}
            </div>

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

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
            <div className="flex flex-wrap gap-2 sm:mr-auto">
              {workflowActions.map((action) => {
                const isActive = currentWorkflowStatus === action.status
                const meta = workflowStatusMeta[action.status]

                return (
                  <button
                    key={action.status}
                    className={clsx(
                      'btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:opacity-60',
                      isActive && meta.className,
                    )}
                    type="button"
                    disabled={updateState.isLoading}
                    onClick={() => void setWorkflowStatus(action.status)}
                  >
                    <Check size={17} />
                    {action.label}
                  </button>
                )
              })}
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

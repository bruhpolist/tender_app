import { useState, type ChangeEvent, type FormEvent } from 'react'
import { CircleDollarSign, ExternalLink, FileText, Loader2, Paperclip, Save, Trash2, Upload, X } from 'lucide-react'
import { CustomSelect } from '../../../components/ui/CustomSelect'
import { Field } from '../../../components/ui/Field'
import { ModalFrame } from '../../../components/ui/ModalFrame'
import {
  useCreateTenderMutation,
  useDeleteAttachmentMutation,
  useGetAttachmentsQuery,
  useUpdateTenderMutation,
  useUploadAttachmentMutation,
} from '../../../services/tendersApi'
import { apiUrl } from '../../../services/apiConfig'
import type { Tender, TenderFormValues, TenderSource } from '../../../types/tender'
import { fileToBase64, formatFileSize } from '../../../utils/files'
import {
  createEmptyTenderForm,
  formValuesToTenderPayload,
  tenderToFormValues,
} from '../lib/tenderForm'

type TenderFormModalProps = {
  mode: 'create' | 'edit'
  tender?: Tender
  onClose: () => void
  onSaved?: (tender: Tender) => void
}

const tenderSourceOptions: Array<{ value: TenderSource; label: string }> = [
  { value: '', label: 'Не указан' },
  { value: 'icetrade', label: 'icetrade' },
  { value: 'goszakupki', label: 'goszakupki' },
]

export function TenderFormModal({
  mode,
  tender,
  onClose,
  onSaved,
}: TenderFormModalProps) {
  const [values, setValues] = useState<TenderFormValues>(() =>
    tender ? tenderToFormValues(tender) : createEmptyTenderForm(),
  )
  const [pendingAttachments, setPendingAttachments] = useState<File[]>([])
  const [attachmentError, setAttachmentError] = useState('')
  const [createTender, createState] = useCreateTenderMutation()
  const [updateTender, updateState] = useUpdateTenderMutation()
  const [uploadAttachment, uploadState] = useUploadAttachmentMutation()
  const [deleteAttachment, deleteAttachmentState] = useDeleteAttachmentMutation()
  const { data: attachments = [], isLoading: isAttachmentsLoading } = useGetAttachmentsQuery(
    tender?.id ?? '',
    { skip: !tender },
  )
  const isSaving = createState.isLoading || updateState.isLoading

  const setValue = <K extends keyof TenderFormValues>(
    key: K,
    value: TenderFormValues[K],
  ) => {
    setValues((current) => ({ ...current, [key]: value }))
  }

  const updateChecklistTitle = (id: string, title: string) => {
    setValues((current) => ({
      ...current,
      checklist: current.checklist.map((item) =>
        item.id === id ? { ...item, title } : item,
      ),
    }))
  }

  const addChecklistItem = () => {
    setValues((current) => ({
      ...current,
      checklist: [
        ...current.checklist,
        { id: crypto.randomUUID(), title: '', checked: false },
      ],
    }))
  }

  const removeChecklistItem = (id: string) => {
    setValues((current) => ({
      ...current,
      checklist: current.checklist.filter((item) => item.id !== id),
    }))
  }

  const queueAttachments = (files: File[]) => {
    setPendingAttachments((current) => {
      const map = new Map(current.map((file) => [fileSignature(file), file]))
      files.forEach((file) => map.set(fileSignature(file), file))
      return Array.from(map.values())
    })
  }

  const uploadFiles = async (tenderId: string, files: File[]) => {
    for (const file of files) {
      const dataBase64 = await fileToBase64(file)
      await uploadAttachment({
        tenderId,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        dataBase64,
      }).unwrap()
    }
  }

  const handleAttachmentChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return

    setAttachmentError('')

    if (!tender || mode === 'create') {
      queueAttachments(files)
      return
    }

    try {
      await uploadFiles(tender.id, files)
    } catch {
      setAttachmentError('Не удалось загрузить одно или несколько вложений.')
    }
  }

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!tender) return

    setAttachmentError('')

    try {
      await deleteAttachment({ tenderId: tender.id, attachmentId }).unwrap()
    } catch {
      setAttachmentError('Не удалось удалить вложение.')
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setAttachmentError('')

    const status = tender?.status ?? 'active'
    const payload = formValuesToTenderPayload(values, status)
    const saved =
      mode === 'create'
        ? await createTender(payload).unwrap()
        : await updateTender({ id: tender!.id, patch: payload }).unwrap()

    try {
      if (pendingAttachments.length > 0) {
        await uploadFiles(saved.id, pendingAttachments)
      }
    } catch {
      console.error('Tender saved, but some attachments failed to upload.')
    }

    onSaved?.(saved)
    onClose()
  }

  return (
    <ModalFrame title={mode === 'create' ? 'Добавить тендер' : 'Редактировать тендер'} onClose={onClose}>
      <form className="max-h-[calc(87vh-73px)] overflow-y-auto p-5" onSubmit={handleSubmit}>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Заказчик">
            <input
              required
              className="input"
              value={values.title}
              onChange={(event) => setValue('title', event.target.value)}
            />
          </Field>
          <Field label="Срок подачи">
            <input
              required={mode === 'create'}
              className="input"
              type="date"
              value={values.deadline}
              onChange={(event) => setValue('deadline', event.target.value)}
            />
          </Field>
          <Field label="Время подачи">
            <input
              className="input"
              type="time"
              value={values.deadlineTime}
              onChange={(event) => setValue('deadlineTime', event.target.value)}
            />
          </Field>
          <Field label="Способ подачи">
            <input
              className="input"
              value={values.submissionMethod}
              onChange={(event) => setValue('submissionMethod', event.target.value)}
              placeholder="Адрес, email или способ подачи"
            />
          </Field>
          <Field label="Название тендера" wide>
            <input
              required
              className="input"
              value={values.customer}
              onChange={(event) => setValue('customer', event.target.value)}
            />
          </Field>
          <Field label="Заявленная стоимость">
            <input
              className="input"
              inputMode="decimal"
              value={values.declaredPrice}
              onChange={(event) => setValue('declaredPrice', event.target.value)}
            />
          </Field>
          <Field label="Предпочтительная стоимость">
            <input
              className="input"
              inputMode="decimal"
              value={values.preferredPrice}
              onChange={(event) => setValue('preferredPrice', event.target.value)}
            />
          </Field>
          <Field label="Наша стоимость">
            <input
              required
              className="input"
              inputMode="decimal"
              value={values.ourPrice}
              onChange={(event) => setValue('ourPrice', event.target.value)}
            />
          </Field>
          <Field label="Ссылка на тендер" wide>
            <input
              className="input"
              type="url"
              value={values.tenderUrl}
              onChange={(event) => setValue('tenderUrl', event.target.value)}
              placeholder="https://..."
            />
          </Field>
          <Field label="Сайт">
            <CustomSelect
              className="w-full"
              buttonClassName="w-full"
              menuClassName="left-0 right-auto w-full"
              value={values.tenderSource}
              options={tenderSourceOptions}
              ariaLabel="Сайт"
              onChange={(value) => setValue('tenderSource', value)}
            />
          </Field>
          <label className="surface-muted flex items-center gap-3 rounded-xl p-3 text-sm font-semibold text-secondary">
            <input
              className="size-4 accent-teal-700"
              type="checkbox"
              checked={values.reduction}
              onChange={(event) => setValue('reduction', event.target.checked)}
            />
            Снижение
          </label>
          <Field label="Срок реализации" wide>
            <input
              className="input"
              value={values.implementationDeadline}
              onChange={(event) => setValue('implementationDeadline', event.target.value)}
              placeholder="Например: 30 рабочих дней или до 01.09.2026"
            />
          </Field>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <section className="surface-card-strong rounded-[1.15rem] p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-primary font-semibold">Чек-лист документации</h3>
              <button
                className="btn-secondary rounded-xl px-3 py-1 text-sm font-semibold"
                type="button"
                onClick={addChecklistItem}
              >
                Добавить пункт
              </button>
            </div>
            <div className="space-y-2">
              {values.checklist.map((item) => (
                <div key={item.id} className="flex gap-2">
                  <input
                    className="input"
                    value={item.title}
                    placeholder="Пункт чек-листа"
                    onChange={(event) => updateChecklistTitle(item.id, event.target.value)}
                  />
                  <button
                    className="btn-icon rounded-xl p-2"
                    type="button"
                    onClick={() => removeChecklistItem(item.id)}
                    aria-label="Удалить пункт"
                  >
                    <X size={18} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="surface-card-strong rounded-[1.15rem] p-4">
            <h3 className="text-primary mb-3 flex items-center gap-2 font-semibold">
              <CircleDollarSign size={18} />
              Дополнительная информация
            </h3>
            <textarea
              className="input min-h-44 resize-y"
              value={values.description}
              onChange={(event) => setValue('description', event.target.value)}
              placeholder="Условия, контакты, особенности подачи..."
            />
          </section>
        </div>

        {values.providedDocuments.length > 0 && (
          <section className="surface-card-strong mt-5 rounded-[1.15rem] p-4">
            <h3 className="text-primary mb-3 flex items-center gap-2 font-semibold">
              <FileText size={18} />
              Предоставленные документы
            </h3>
            <div className="space-y-2">
              {values.providedDocuments.map((document) => (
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
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-primary flex items-center gap-2 font-semibold">
                <Paperclip size={18} />
                Вложения
              </h3>
              <p className="text-muted mt-1 text-sm">
                {mode === 'create'
                  ? 'Файлы загрузятся сразу после сохранения нового тендера.'
                  : 'Можно загружать и удалять документы прямо из формы редактирования.'}
              </p>
            </div>
            <label className="btn-secondary inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold">
              {uploadState.isLoading ? <Loader2 className="animate-spin" size={16} /> : <Upload size={16} />}
              Добавить файл
              <input className="hidden" type="file" multiple onChange={(event) => void handleAttachmentChange(event)} />
            </label>
          </div>

          {attachmentError && (
            <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
              {attachmentError}
            </p>
          )}

          {mode === 'create' && pendingAttachments.length === 0 && (
            <p className="text-muted text-sm">Пока нет выбранных файлов.</p>
          )}

          {mode === 'create' && pendingAttachments.length > 0 && (
            <div className="space-y-2">
              {pendingAttachments.map((file) => (
                <article key={fileSignature(file)} className="surface-muted flex items-center justify-between gap-3 rounded-xl p-3">
                  <div className="min-w-0">
                    <p className="text-primary truncate text-sm font-semibold">{file.name}</p>
                    <p className="text-muted mt-1 text-xs">{formatFileSize(file.size)}</p>
                  </div>
                  <button
                    className="btn-icon rounded-xl p-2"
                    type="button"
                    title="Убрать из очереди"
                    onClick={() =>
                      setPendingAttachments((current) =>
                        current.filter((item) => fileSignature(item) !== fileSignature(file)),
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </article>
              ))}
            </div>
          )}

          {mode === 'edit' && (
            <>
              {isAttachmentsLoading && (
                <div className="text-muted flex items-center gap-2 text-sm">
                  <Loader2 className="animate-spin" size={16} />
                  Загружаем вложения...
                </div>
              )}
              {!isAttachmentsLoading && attachments.length === 0 && (
                <p className="text-muted text-sm">Вложений пока нет.</p>
              )}
              <div className="space-y-2">
                {attachments.map((attachment) => (
                  <article key={attachment.id} className="surface-muted flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-primary truncate text-sm font-semibold">{attachment.fileName}</p>
                      <p className="text-muted mt-1 text-xs">{formatFileSize(attachment.size)}</p>
                    </div>
                    <div className="flex gap-2">
                      <a
                        className="btn-secondary inline-flex h-9 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold"
                        href={apiUrl(`/api/tenders/${tender?.id}/attachments/${attachment.id}/download`)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <FileText size={16} />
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
            </>
          )}
        </section>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button
            className="btn-secondary h-10 rounded-xl px-4 text-sm font-semibold"
            type="button"
            onClick={onClose}
          >
            Отмена
          </button>
          <button
            className="btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
            type="submit"
            disabled={isSaving}
          >
            {isSaving ? <Loader2 className="animate-spin" size={17} /> : <Save size={17} />}
            Сохранить
          </button>
        </div>
      </form>
    </ModalFrame>
  )
}

function fileSignature(file: File) {
  return `${file.name}-${file.size}-${file.lastModified}`
}

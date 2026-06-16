import { useState } from 'react'
import { Check, Copy, Edit3, Loader2, Save, Sparkles, WandSparkles } from 'lucide-react'
import { ModalFrame } from '../../../components/ui/ModalFrame'
import { useUpdateTenderMutation } from '../../../services/tendersApi'
import type { Tender } from '../../../types/tender'
import {
  streamTechnicalProposal,
  type TechnicalProposalMode,
} from '../lib/streamTechnicalProposal'
import { normalizeGeneratedText } from '../lib/normalizeGeneratedText'

type TechnicalProposalModalProps = {
  tender: Tender
  onClose: () => void
  onTenderChange: (tender: Tender) => void
}

export function TechnicalProposalModal({
  tender,
  onClose,
  onTenderChange,
}: TechnicalProposalModalProps) {
  const [isEditing, setIsEditing] = useState(!tender.technicalProposal)
  const [value, setValue] = useState(tender.technicalProposal)
  const [generationError, setGenerationError] = useState('')
  const [activeGeneration, setActiveGeneration] = useState<TechnicalProposalMode | null>(null)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const [updateTender, updateState] = useUpdateTenderMutation()

  const handleGenerate = async (mode: TechnicalProposalMode) => {
    setIsEditing(true)
    setGenerationError('')
    setActiveGeneration(mode)
    setValue('')

    try {
      await streamTechnicalProposal({
        tenderId: tender.id,
        mode,
        onChunk: (chunk) => {
          setValue((currentValue) => normalizeGeneratedText(currentValue + chunk))
        },
      })
    } catch (error) {
      setGenerationError(
        error instanceof Error
          ? error.message
          : 'Не удалось сгенерировать тех предложение. Проверьте настройки OpenRouter и попробуйте еще раз.',
      )
    } finally {
      setActiveGeneration(null)
    }
  }

  const handleSave = async () => {
    const saved = await updateTender({
      id: tender.id,
      patch: { technicalProposal: value },
    }).unwrap()
    onTenderChange(saved)
    setIsEditing(false)
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopyStatus('copied')
      window.setTimeout(() => setCopyStatus('idle'), 1800)
    } catch {
      setCopyStatus('error')
      window.setTimeout(() => setCopyStatus('idle'), 1800)
    }
  }

  return (
    <ModalFrame title="Тех предложение" onClose={onClose}>
      <div className="max-h-[calc(92vh-73px)] overflow-y-auto p-5">
        {!isEditing && tender.technicalProposal ? (
          <div className="space-y-4">
            <p className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
              {tender.technicalProposal}
            </p>
            <button
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={() => setIsEditing(true)}
            >
              <Edit3 size={17} />
              Редактировать
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {!tender.technicalProposal && (
              <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">
                Тех предложение еще не добавлено. Можно написать его вручную или
                сгенерировать черновик на основе данных тендера.
              </p>
            )}
            <div className="relative">
              <div className="absolute right-2 top-2 z-10 flex gap-2">
                <button
                  className="rounded-md border border-slate-200 bg-white p-2 text-slate-500 shadow-sm hover:border-teal-300 hover:text-teal-700 disabled:opacity-60"
                  type="button"
                  title={copyStatus === 'copied' ? 'Текст скопирован' : 'Скопировать текст'}
                  disabled={!value}
                  onClick={() => void handleCopy()}
                >
                  {copyStatus === 'copied' ? (
                    <Check size={17} className="text-emerald-600" />
                  ) : (
                    <Copy size={17} />
                  )}
                </button>
                <button
                  className="rounded-md border border-slate-200 bg-white p-2 text-slate-500 shadow-sm hover:border-teal-300 hover:text-teal-700 disabled:opacity-60"
                  type="button"
                  title="Сгенерировать по данным тендера"
                  disabled={Boolean(activeGeneration)}
                  onClick={() => void handleGenerate('base')}
                >
                  {activeGeneration === 'base' ? (
                    <Loader2 className="animate-spin" size={17} />
                  ) : (
                    <Sparkles size={17} />
                  )}
                </button>
                <button
                  className="rounded-md border border-slate-200 bg-white p-2 text-slate-500 shadow-sm hover:border-teal-300 hover:text-teal-700 disabled:opacity-60"
                  type="button"
                  title="Сгенерировать с ключевыми моментами"
                  disabled={Boolean(activeGeneration)}
                  onClick={() => void handleGenerate('keyPoints')}
                >
                  {activeGeneration === 'keyPoints' ? (
                    <Loader2 className="animate-spin" size={17} />
                  ) : (
                    <WandSparkles size={17} />
                  )}
                </button>
              </div>
              <textarea
                className="input min-h-80 resize-y pr-24"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="Опишите техническое предложение..."
              />
              {copyStatus !== 'idle' && (
                <p className="mt-2 text-xs font-semibold text-slate-500">
                  {copyStatus === 'copied'
                    ? 'Текст скопирован в буфер обмена.'
                    : 'Не удалось скопировать текст.'}
                </p>
              )}
            </div>
            {generationError && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-600">
                {generationError}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <button
                className="h-10 rounded-md border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                type="button"
                onClick={() => {
                  setValue(tender.technicalProposal)
                  setIsEditing(false)
                }}
              >
                Отмена
              </button>
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                type="button"
                disabled={updateState.isLoading || Boolean(activeGeneration)}
                onClick={() => void handleSave()}
              >
                {updateState.isLoading ? (
                  <Loader2 className="animate-spin" size={17} />
                ) : (
                  <Save size={17} />
                )}
                Сохранить
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  )
}

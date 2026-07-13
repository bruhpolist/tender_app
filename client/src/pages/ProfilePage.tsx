import { useMemo, useState, type FormEvent } from 'react'
import { Eye, EyeOff, LogOut, Save, Star } from 'lucide-react'
import {
  useArchiveTenderMutation,
  useGetAssignedTendersQuery,
  useGetBookmarksQuery,
  useLogoutMutation,
  useRestoreTenderMutation,
  useUpdatePasswordMutation,
  useUpdateProfileMutation,
} from '../services/tendersApi'
import { clearAuthToken } from '../services/authToken'
import type { AuthUser, Tender, TenderWorkflowStatus } from '../types/tender'
import { formatCurrency, formatDate } from '../utils/format'
import { navigate } from '../utils/navigation'
import { TenderDetailsModal } from '../features/tenders/components/TenderDetailsModal'
import { TenderFormModal } from '../features/tenders/components/TenderFormModal'
import { getTenderWorkflowStatus, workflowStatusMeta } from '../features/tenders/lib/workflowStatus'

type ProfilePageProps = {
  user: AuthUser
}

type AssignedTab = 'all' | TenderWorkflowStatus

const assignedTabs: Array<{ status: AssignedTab; label: string }> = [
  { status: 'all', label: 'Все' },
  { status: 'in_progress', label: 'В работе' },
  { status: 'ready_to_submit', label: 'Готово' },
  { status: 'awaiting_result', label: 'Подано' },
  { status: 'passed', label: 'Выигранные' },
  { status: 'not_passed', label: 'Проигранные' },
  { status: 'not_held', label: 'Не состоялся' },
  { status: 'cancelled', label: 'Отменен' },
]

export function ProfilePage({ user }: ProfilePageProps) {
  const [nickname, setNickname] = useState(user.nickname)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [selectedTender, setSelectedTender] = useState<Tender | null>(null)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [assignedTab, setAssignedTab] = useState<AssignedTab>('in_progress')
  const [updateProfile] = useUpdateProfileMutation()
  const [updatePassword] = useUpdatePasswordMutation()
  const [logout] = useLogoutMutation()
  const [archiveTender] = useArchiveTenderMutation()
  const [restoreTender] = useRestoreTenderMutation()
  const { data: bookmarks = [] } = useGetBookmarksQuery()
  const { data: assignedTenders = [] } = useGetAssignedTendersQuery()
  const visibleAssignedTenders = useMemo(
    () =>
      assignedTenders
        .filter((tender) => assignedTab === 'all' || getTenderWorkflowStatus(tender) === assignedTab)
        .sort((left, right) => left.deadline.localeCompare(right.deadline)),
    [assignedTab, assignedTenders],
  )

  const handleProfileSubmit = async (event: FormEvent) => {
    event.preventDefault()
    await updateProfile({ nickname }).unwrap()
  }

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault()
    await updatePassword({ password }).unwrap()
    setPassword('')
  }

  const handleLogout = async () => {
    try {
      await logout().unwrap()
    } finally {
      clearAuthToken()
      navigate('/login')
    }
  }

  const handleArchive = async (tender: Tender) => {
    const saved =
      tender.status === 'active'
        ? await archiveTender(tender.id).unwrap()
        : await restoreTender(tender.id).unwrap()

    setSelectedTender(saved)
  }

  return (
    <>
      <main className="mx-auto grid min-h-[calc(100vh-64px)] w-full max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[360px_minmax(0,1fr)] lg:px-8">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <section className="surface-card-strong rounded-[1.4rem] p-5">
            <h1 className="text-primary text-2xl font-semibold">Профиль</h1>
            <p className="text-muted mt-1 text-sm">{user.email}</p>

            <form className="mt-5 space-y-3" onSubmit={handleProfileSubmit}>
              <label className="block">
                <span className="text-secondary mb-1 block text-sm font-semibold">Никнейм</span>
                <input
                  required
                  className="input"
                  value={nickname}
                  onChange={(event) => setNickname(event.target.value)}
                />
              </label>
              <button className="btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold" type="submit">
                <Save size={17} />
                Сохранить
              </button>
            </form>

            <form className="mt-6 space-y-3" onSubmit={handlePasswordSubmit}>
              <label className="block">
                <span className="text-secondary mb-1 block text-sm font-semibold">Новый пароль</span>
                <div className="relative">
                  <input
                    required
                    className="input pr-11"
                    type={showPassword ? 'text' : 'password'}
                    minLength={3}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[color:var(--text-soft)] transition hover:text-[color:var(--accent)]"
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </label>
              <button className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold" type="submit">
                Обновить пароль
              </button>
            </form>

            <button className="btn-danger mt-6 inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold" type="button" onClick={() => void handleLogout()}>
              <LogOut size={17} />
              Выйти
            </button>
          </section>
        </aside>

        <div className="flex flex-col gap-6">
        <section className="surface-card-strong rounded-[1.4rem] p-5">
          <h2 className="text-primary flex items-center gap-2 text-xl font-semibold">
            <Star size={20} />
            Закладки
          </h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {bookmarks.map((tender) => (
              <button
                key={tender.id}
                className="surface-muted rounded-[1.1rem] p-4 text-left transition hover:-translate-y-0.5"
                type="button"
                onClick={() => setSelectedTender(tender)}
              >
                <h3 className="text-primary font-semibold">{tender.title}</h3>
                <p className="text-muted mt-1 text-sm">{tender.customer}</p>
                <div className="text-secondary mt-3 flex flex-wrap gap-3 text-sm">
                  <span>{formatCurrency(tender.ourPrice)}</span>
                  <span>{formatDate(tender.deadline)}</span>
                </div>
              </button>
            ))}
            {bookmarks.length === 0 && (
              <p className="text-muted text-sm">Пока нет добавленных тендеров.</p>
            )}
          </div>
        </section>

        <section className="surface-card-strong rounded-[1.4rem] p-5">
          <h2 className="text-primary text-xl font-semibold">Тендеры</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {assignedTabs.map((tab) => (
              <button
                key={tab.status}
                className={
                  assignedTab === tab.status
                    ? 'btn-primary h-10 rounded-xl px-4 text-sm font-semibold'
                    : 'btn-secondary h-10 rounded-xl px-4 text-sm font-semibold'
                }
                type="button"
                onClick={() => setAssignedTab(tab.status)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {visibleAssignedTenders.map((tender) => {
              const workflowStatus = getTenderWorkflowStatus(tender)
              const workflowMeta = workflowStatusMeta[workflowStatus]

              return (
                <button
                  key={tender.id}
                  className="surface-muted rounded-[1.1rem] p-4 text-left transition hover:-translate-y-0.5"
                  type="button"
                  onClick={() => setSelectedTender(tender)}
                >
                  <span className={`workflow-badge mb-2 ${workflowMeta.className}`}>
                    {workflowMeta.label}
                  </span>
                  <h3 className="text-primary font-semibold">{tender.title}</h3>
                  <p className="text-muted mt-1 text-sm">{tender.customer}</p>
                  <div className="text-secondary mt-3 flex flex-wrap gap-3 text-sm">
                    <span>{formatCurrency(tender.ourPrice)}</span>
                    <span>{formatDate(tender.deadline)}</span>
                  </div>
                </button>
              )
            })}
            {visibleAssignedTenders.length === 0 && (
              <p className="text-muted text-sm">В этом статусе закрепленных тендеров пока нет.</p>
            )}
          </div>
        </section>
        </div>
      </main>

      {selectedTender && (
        <TenderDetailsModal
          tender={selectedTender}
          user={user}
          onClose={() => setSelectedTender(null)}
          onEdit={() => setIsEditOpen(true)}
          onTenderChange={setSelectedTender}
          onArchive={() => void handleArchive(selectedTender)}
          onDeleted={() => setSelectedTender(null)}
        />
      )}

      {selectedTender && isEditOpen && (
        <TenderFormModal
          mode="edit"
          tender={selectedTender}
          onClose={() => setIsEditOpen(false)}
          onSaved={setSelectedTender}
        />
      )}
    </>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ExternalLink,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  PlugZap,
  Square,
  X,
} from 'lucide-react'
import { CustomSelect } from '../components/ui/CustomSelect'
import { apiUrl } from '../services/apiConfig'
import { getAuthToken } from '../services/authToken'
import { useImportCatalogTenderMutation } from '../services/tendersApi'
import { navigate } from '../utils/navigation'
import './catalog.css'

type Source = 'icetrade' | 'goszakupki'
const assessmentLabels = {
  review: 'Стоит взять в работу',
  needs_details: 'Сначала уточнить условия',
  skip: 'Не стоит брать в работу',
}
const assessmentRowClasses = {
  review: 'catalog-approved-row',
  needs_details: 'catalog-needs-details-row',
  skip: 'catalog-rejected-row',
}
type Tender = {
  id: string
  board_tender_id: string | null
  number: string
  title: string
  customer: string
  url: string
  price: string | null
  currency: string
  status: string
  monitoring: boolean
  published: string | null
  deadline: string | null
  procedure: string | null
  region: string | null
  funding: string | null
  complaint: string | null
  last_checked_at: string | null
  last_error: string | null
  first_seen_at: string
  linked_url: string | null
  lot_statuses: string[]
  description: string | null
  delivery_terms: string | null
  ai_assessment: { verdict: keyof typeof assessmentLabels; reason: string; check: string } | null
  ai_assessed_at: string | null
  ai_next_attempt_at: string | null
  ai_requested_at: string | null
  ai_running: boolean
  ai_error: string | null
}
type Sync = {
  source: Source
  initialized_at: string | null
  started_at: string | null
  finished_at: string | null
  last_success_at: string | null
  last_error: string | null
  scanned: number
  discovered: number
  changed: number
  errors: number
  stage: string
  pages: number
  checked: number
}
type Control = {
  enabled: boolean
  running: boolean
  stop_requested: boolean
  transport: 'firefox' | 'http'
  browser: { connected: boolean; lastSeenAt: string | null; state: string }
}
type Result = {
  items: Tender[]
  total: number
  pageSize: number
  options: Record<string, string[]>
}
type Event = {
  id: number
  kind: string
  old_status: string | null
  new_status: string
  created_at: string
  payload?: { changes?: EventChange[] }
}
type EventValue = string | number | string[] | null
type EventChange = { field: string; before: EventValue; after: EventValue }

const eventFields: Record<string, string> = {
  delivery_terms: 'Срок поставки / выполнения работ',
  status: 'Статус',
  deadline: 'Срок подачи',
  price: 'Стоимость',
  currency: 'Валюта',
  title: 'Название',
  customer: 'Заказчик',
  published: 'Дата публикации',
  procedure: 'Вид процедуры',
  region: 'Регион',
  funding: 'Финансирование',
  complaint: 'Жалобы',
  industry: 'Отрасль',
  lot_statuses: 'Статусы лотов',
  number: 'Номер закупки',
  url: 'Ссылка на закупку',
  linked_url: 'Связанная закупка',
}
const statuses = [
  'Подача предложений',
  'Подача документов/сведений',
  'Ожидание торгов',
  'Рассмотрение предложений',
  'Рассмотрение документов/сведений',
  'Проводятся торги',
  'Определение победителя',
  'Подписание договора',
  'Завершен',
  'Предварительный отбор',
  'Утверждение конкурсных документов',
  'Различен по лотам',
  'Приостановлен',
  'Выбран продавец (поставщик)',
  'Завершен без выбора',
  'Отменен',
  'Признан несостоявшимся',
]
const regions = [
  'Брестская область',
  'Витебская область',
  'Гомельская область',
  'Гродненская область',
  'Минская область',
  'Могилевская область',
  'г. Минск',
]
const procedures = {
  goszakupki: [
    'Электронный аукцион',
    'Запрос ценовых предложений',
    'Открытый конкурс / конкурс',
    'Двухэтапный конкурс (первый этап)',
    'Двухэтапный конкурс (второй этап)',
    'Заявка (запрос) о предоставлении сведений',
    'Заявка о ценах (тарифах) на ТРУ',
    'Конкурс с ограниченным участием',
    'Закупка из одного источника (в электронном виде)',
    'Закупка из одного источника на ЭТП',
    'Иной вид процедуры закупки',
  ],
  icetrade: [
    'Открытый конкурс',
    'Открытый конкурс (в электронном виде)',
    'Открытый конкурс (социальный заказ)',
    'Закупка из одного источника',
    'Электронный аукцион',
    'Запрос ценовых предложений',
    'Подрядные торги',
    'Переговоры',
    'Иной вид процедуры закупки',
    'Конкурс с ограниченным участием',
    'Двухэтапный конкурс (первый этап)',
    'Двухэтапный конкурс (второй этап)',
    'Запрос о предоставлении сведений',
    'Заявка о ценах (тарифах) на ТРУ',
  ],
}
const initialFilters = {
  search: '',
  monitoring: 'active',
  development: '',
  procedure: '',
  status: '',
  region: '',
  funding: '',
  complaint: '',
  publishedFrom: '',
  publishedTo: '',
  deadlineFrom: '',
  deadlineTo: '',
  period: '',
}
const periods = [
  { value: '', label: 'Все' },
  { value: '1', label: '1 день' },
  { value: '3', label: '3 дня' },
  { value: '7', label: '1 неделя' },
  { value: '14', label: '2 недели' },
  { value: '30', label: '1 месяц' },
  { value: 'month', label: 'Текущий месяц' },
]
async function request<T>(
  path: string,
  method = 'GET',
  signal?: AbortSignal,
): Promise<T> {
  const r = await fetch(apiUrl('/api/catalog' + path), {
    method,
    signal,
    headers: { Authorization: `Bearer ${getAuthToken()}` },
  })
  if (!r.ok) throw new Error('Не удалось загрузить каталог. Повторите попытку.')
  return r.json()
}
const date = (v: string | null) =>
  v ? new Date(v.slice(0, 10) + 'T12:00:00').toLocaleDateString('ru-RU') : '—'
function eventValue(field: string, value: EventValue) {
  if (value === null || value === '') return 'Не указано'
  if (Array.isArray(value)) return value.join('; ') || 'Нет данных'
  if (typeof value === 'number') return value.toLocaleString('ru-RU')
  if (field === 'deadline' || field === 'published') return date(value)
  return value
}
const time = (v: string | null) =>
  v
    ? new Date(v).toLocaleString('ru-RU', {
        timeZone: 'Europe/Minsk',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'ещё не было'
function Multi({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: string[]
  value: string
  onChange: (v: string) => void
}) {
  const chosen = value ? value.split('|') : []
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node))
        menu.current?.removeAttribute('open')
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menu.current?.open) {
        menu.current.removeAttribute('open')
        menu.current.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  return (
    <div className="catalog-field">
      <span>{label}</span>
      <details className="catalog-multi" ref={menu}>
        <summary aria-label={label}>
          {chosen.length ? `Выбрано: ${chosen.length}` : 'Все'}
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div>
          {options.map((o) => (
            <label key={o}>
              <input
                type="checkbox"
                checked={chosen.includes(o)}
                onChange={() =>
                  onChange(
                    chosen.includes(o)
                      ? chosen.filter((x) => x !== o).join('|')
                      : [...chosen, o].join('|'),
                  )
                }
              />
              {o}
            </label>
          ))}
          {chosen.length > 0 && (
            <button type="button" onClick={() => onChange('')}>
              Очистить
            </button>
          )}
        </div>
      </details>
    </div>
  )
}
export function CatalogPage() {
  const [source, setSource] = useState<Source>('icetrade')
  const [clock, setClock] = useState(() => Date.now())
  const [filters, setFilters] = useState(initialFilters)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Result | null>(null)
  const [sync, setSync] = useState<Sync[]>([])
  const [control, setControl] = useState<Control | null>(null)
  const [commandPending, setCommandPending] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<Tender | null>(null)
  const [importCatalogTender] = useImportCatalogTenderMutation()
  const [boardActions, setBoardActions] = useState<Record<string, 'pending' | 'error'>>({})
  const [assessmentSubmitting, setAssessmentSubmitting] = useState(false)
  const [assessmentError, setAssessmentError] = useState('')
  const selectedId = selected?.id
  const [events, setEvents] = useState<Event[] | null>(null)
  const [eventError, setEventError] = useState('')
  const change = useCallback((key: keyof typeof filters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }))
    setPage(1)
  }, [])
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(Date.now())
      setRefresh((v) => v + 1)
    }, 5000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setLoading(true)
      const params = new URLSearchParams({ source, page: String(page) })
      Object.entries(filters).forEach(([k, v]) => {
        if (v && k !== 'period') params.set(k, v)
      })
      Promise.all([
        request<Result>('?' + params, 'GET', controller.signal),
        request<Sync[]>('/sync', 'GET', controller.signal),
        request<Control>('/control', 'GET', controller.signal),
      ])
        .then(([data, state, controls]) => {
          setResult(data)
          setSync(state)
          setControl(controls)
          setError('')
        })
        .catch((e) => {
          if (e.name !== 'AbortError') setError(e.message)
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [source, filters, page, refresh])
  useEffect(() => {
    if (!selectedId) return
    const controller = new AbortController()
    request<Event[]>(`/${selectedId}/events`, 'GET', controller.signal)
      .then(setEvents)
      .catch((e) => {
        if (e.name !== 'AbortError')
          setEventError('Не удалось загрузить историю')
      })
    return () => controller.abort()
  }, [selectedId])
  useEffect(() => {
    if (!selectedId) return
    const controller = new AbortController()
    request<Tender>(`/${selectedId}`, 'GET', controller.signal)
      .then((tender) => setSelected((current) => current?.id === tender.id ? tender : current))
      .catch(() => undefined)
    return () => controller.abort()
  }, [selectedId, refresh])
  useEffect(() => {
    if (!selectedId) return
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null)
      if (e.key === 'Tab') {
        const controls = Array.from(
          document.querySelectorAll<HTMLElement>(
            '.catalog-modal button:not(:disabled), .catalog-modal a[href], .catalog-modal summary',
          ),
        )
        const first = controls[0],
          last = controls[controls.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('keydown', escape)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [selectedId])
  async function requestAssessment(id: string) {
    setAssessmentSubmitting(true)
    setAssessmentError('')
    try {
      const tender = await request<Tender>(`/${id}/assessment`, 'POST')
      setSelected((current) => current?.id === id ? tender : current)
      setRefresh((value) => value + 1)
    } catch {
      setAssessmentError('Не удалось запустить проверку. Попробуйте ещё раз.')
    } finally {
      setAssessmentSubmitting(false)
    }
  }
  async function addToBoard(id: string) {
    setBoardActions((actions) => ({ ...actions, [id]: 'pending' }))
    try {
      const { boardTenderId } = await importCatalogTender(id).unwrap()
      const update = (tender: Tender) => tender.id === id ? { ...tender, board_tender_id: boardTenderId } : tender
      setResult((current) => current && { ...current, items: current.items.map(update) })
      setSelected((current) => current && update(current))
      setBoardActions((actions) => {
        const { [id]: _completed, ...remaining } = actions
        return remaining
      })
      setRefresh((value) => value + 1)
    } catch {
      setBoardActions((actions) => ({ ...actions, [id]: 'error' }))
    }
  }

  function boardAction(tender: Tender) {
    if (tender.board_tender_id) {
      const href = `/?tender=${tender.board_tender_id}`
      return (
        <a className="catalog-board-action" href={href} onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          navigate(href)
        }}>
          <Check size={14} aria-hidden="true" /> Открыть на доске
        </a>
      )
    }
    const state = boardActions[tender.id]
    return (
      <>
        <button type="button" className="catalog-board-action" disabled={state === 'pending'}
          onClick={() => void addToBoard(tender.id)}>
          <Plus size={14} aria-hidden="true" /> {state === 'pending' ? 'Добавляем…' : 'Добавить на доску'}
        </button>
        {state === 'error' && <small className="catalog-board-error" role="alert">Не удалось добавить. Попробуйте ещё раз.</small>}
      </>
    )
  }
  const state = sync.find((s) => s.source === source)
  const workingState =
    sync.find(
      (s) => s.started_at && (!s.finished_at || s.started_at > s.finished_at),
    ) ?? state
  const busy = Boolean(
    control?.running &&
    workingState?.started_at &&
    (!workingState.finished_at ||
      workingState.started_at > workingState.finished_at),
  )
  const options = (key: string, base: string[]) => [
    ...new Set([...base, ...(result?.options[key] ?? [])]),
  ]
  const switchSource = (s: Source) => {
    setSource(s)
    setFilters({ ...initialFilters, monitoring: filters.monitoring, development: filters.development })
    setPage(1)
    setResult(null)
    setSelected(null)
  }
  const connectFirefox = async () => {
    setCommandPending(true)
    try {
      if (document.documentElement.dataset.tenderboardFirefox !== 'ready')
        throw new Error(
          'Расширение TenderBoard не найдено. Установите его в Firefox и обновите страницу каталога.',
        )
      const { token } = await request<{ token: string }>(
        '/browser/pair',
        'POST',
      )
      const requestId = crypto.randomUUID()
      const apiOrigin = `http://${location.hostname}:4000`
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          window.removeEventListener('message', receive)
          reject(
            new Error(
              'Firefox не подтвердил подключение. Проверьте расширение.',
            ),
          )
        }, 10000)
        const receive = (event: MessageEvent) => {
          if (
            event.source !== window ||
            event.origin !== location.origin ||
            event.data?.type !== 'TB_PAIR_RESULT' ||
            event.data.requestId !== requestId
          )
            return
          clearTimeout(timer)
          window.removeEventListener('message', receive)
          if (event.data.ok) resolve()
          else
            reject(
              new Error(event.data.error || 'Не удалось подключить Firefox'),
            )
        }
        window.addEventListener('message', receive)
        window.postMessage(
          { type: 'TB_PAIR_REQUEST', requestId, token, api: apiOrigin },
          location.origin,
        )
      })
      setControl(await request<Control>('/control'))
      setNotice(
        'Firefox подключён. Можно запускать парсер; служебные вкладки будут открываться автоматически.',
      )
      setError('')
      setRefresh((v) => v + 1)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCommandPending(false)
    }
  }
  const setPeriod = (value: string) => {
    const end = new Date()
    const start = new Date()
    if (value === 'month') start.setDate(1)
    else if (value) start.setDate(start.getDate() - Number(value))
    const iso = (d: Date) =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Minsk' }).format(d)
    setFilters((f) => ({
      ...f,
      period: value,
      publishedFrom: value ? iso(start) : '',
      publishedTo: value ? iso(end) : '',
    }))
    setPage(1)
  }
  return (
    <main className="catalog">
      <div className="catalog-title">
        <div>
          <h1>Каталог тендеров</h1>
          <p>Информационные технологии · icetrade.by и goszakupki.by</p>
        </div>
        <div className="catalog-actions">
          <button
            className="catalog-button"
            disabled={
              !control ||
              commandPending ||
              control.running ||
              (control.transport === 'firefox' && !control.browser.connected)
            }
            onClick={async () => {
              setCommandPending(true)
              try {
                setControl(await request<Control>('/sync', 'POST'))
                setNotice(
                  'Парсер запущен для обеих площадок. Далее — проверка каждые 20 минут.',
                )
                setRefresh((v) => v + 1)
              } catch (e) {
                setError((e as Error).message)
              } finally {
                setCommandPending(false)
              }
            }}
          >
            {control?.enabled ? <RefreshCw size={16} /> : <Play size={16} />}{' '}
            {control?.running
              ? 'Парсер работает'
              : control?.enabled
                ? 'Проверить сейчас'
                : 'Запустить парсер'}
          </button>
          {(control?.enabled || control?.running) && (
            <button
              className="catalog-button"
              disabled={
                commandPending || (control.stop_requested && control.running)
              }
              onClick={async () => {
                setCommandPending(true)
                try {
                  setControl(await request<Control>('/sync/stop', 'POST'))
                  setNotice(
                    'Остановка запрошена. Собранные закупки и позиция обхода сохраняются.',
                  )
                  setRefresh((v) => v + 1)
                } catch (e) {
                  setError((e as Error).message)
                } finally {
                  setCommandPending(false)
                }
              }}
            >
              <Square size={15} />
              {control?.stop_requested ? 'Останавливаем…' : 'Остановить парсер'}
            </button>
          )}
        </div>
      </div>
      <div
        className="catalog-tabs"
        role="tablist"
        aria-label="Источник закупок"
      >
        {(['icetrade', 'goszakupki'] as Source[]).map((s) => (
          <button
            key={s}
            id={`tab-${s}`}
            role="tab"
            aria-selected={s === source}
            aria-controls="catalog-panel"
            onClick={() => switchSource(s)}
          >
            {s}.by
          </button>
        ))}
      </div>
      {control?.transport === 'firefox' && (
        <div className="catalog-browser" aria-live="polite">
          <div>
            <strong>
              {control.browser.connected
                ? 'Firefox подключён'
                : 'Подключите Firefox'}
            </strong>
            <p>
              {control.browser.connected
                ? control.browser.state
                : 'Для сбора нужно расширение TenderBoard. После подключения оставляйте Firefox открытым. Две площадки обрабатываются параллельно в отдельных служебных вкладках.'}
            </p>
          </div>
          <button
            className="catalog-button"
            disabled={commandPending || control.running}
            onClick={connectFirefox}
          >
            <PlugZap size={16} />
            {control.browser.connected
              ? 'Переподключить'
              : 'Подключить Firefox'}
          </button>
        </div>
      )}
      <section
        id="catalog-panel"
        role="tabpanel"
        aria-labelledby={`tab-${source}`}
      >
        <div className="catalog-sync" aria-live="polite">
          <span className={busy ? 'catalog-dot is-busy' : 'catalog-dot'} />
          <div>
            <strong>
              {control?.stop_requested && control.running
                ? 'Останавливаем парсер…'
                : busy
                  ? workingState?.initialized_at
                    ? 'Обновляем закупки'
                    : 'Первый сбор за три месяца'
                  : control?.running
                    ? 'Обновляется другая площадка'
                    : control?.enabled
                      ? 'Мониторинг каждые 20 минут'
                      : 'Парсер остановлен'}
            </strong>
            <span>
              Последняя полная проверка: {time(state?.last_success_at ?? null)}
              {busy
                ? ` · ${workingState?.source}.by · ${workingState?.stage ?? ''} · Страниц: ${workingState?.pages ?? 0}, найдено: ${workingState?.discovered ?? 0}, проверено закупок: ${workingState?.checked ?? 0}`
                : ''}
            </span>
          </div>
        </div>
        {state?.last_error && (
          <p className="catalog-warning">
            Источник обновлён не полностью: {state.last_error} Проверьте доступ
            к сайту и VPN, затем запустите парсер снова. Сохранённые данные
            доступны.
          </p>
        )}
        {notice && (
          <p className="catalog-notice" role="status">
            {notice}
          </p>
        )}
        <div className="catalog-toolbar">
          <input
            aria-label="Поиск по каталогу"
            placeholder="Название, заказчик или номер закупки"
            value={filters.search}
            onChange={(e) => change('search', e.target.value)}
          />
          <button
            type="button"
            className="catalog-development"
            aria-pressed={filters.development === '1'}
            onClick={() => change('development', filters.development === '1' ? '' : '1')}
          >
            <span className="catalog-development-mark" aria-hidden="true">
              <Check size={12} />
            </span>
            Разработка
          </button>
          <div className="catalog-tabs catalog-view-tabs" role="group" aria-label="Состояние закупок">
            {([['active', 'Активные'], ['archived', 'Архив']] as const).map(([value, label]) => (
              <button key={value} aria-pressed={filters.monitoring === value}
                onClick={() => change('monitoring', value)}>{label}</button>
            ))}
          </div>
        </div>
        <details className="catalog-filters">
          <summary>
            <SlidersHorizontal size={16} />
            Фильтры
            {Object.entries(filters).filter(
              ([k, v]) => !['search', 'monitoring', 'period', 'development'].includes(k) && v,
            ).length > 0 && ' · применены'}
          </summary>
          <div className="catalog-filter-grid">
            {source === 'goszakupki' ? (
              <>
                <Multi
                  label="Вид процедуры закупки"
                  options={options('procedure', procedures[source])}
                  value={filters.procedure}
                  onChange={(v) => change('procedure', v)}
                />
                <Multi
                  label="Статус"
                  options={options('status', statuses)}
                  value={filters.status}
                  onChange={(v) => change('status', v)}
                />
                <Multi
                  label="Область заказчика / организатора"
                  options={options('region', regions)}
                  value={filters.region}
                  onChange={(v) => change('region', v)}
                />
                <Multi
                  label="Жалобы"
                  options={options('complaint', [
                    'Рассмотрены',
                    'Ожидают рассмотрения',
                  ])}
                  value={filters.complaint}
                  onChange={(v) => change('complaint', v)}
                />
                <Multi
                  label="Источники финансирования"
                  options={options('funding', [
                    'Государственные закупки',
                    'Закупки за собственные средства',
                  ])}
                  value={filters.funding}
                  onChange={(v) => change('funding', v)}
                />
              </>
            ) : (
              <>
                <div className="catalog-field">
                  <span>Период размещения</span>
                  <CustomSelect
                    className="w-full"
                    buttonClassName="catalog-period-button w-full"
                    menuClassName="catalog-period-menu"
                    ariaLabel="Период размещения"
                    value={filters.period}
                    options={periods}
                    onChange={setPeriod}
                  />
                </div>
                <div className="catalog-field">
                  <span>Дата размещения закупки</span>
                  <div className="catalog-range">
                    <input
                      aria-label="Дата размещения с"
                      type="date"
                      value={filters.publishedFrom}
                      onChange={(e) => {
                        change('publishedFrom', e.target.value)
                        change('period', '')
                      }}
                    />
                    <span>—</span>
                    <input
                      aria-label="Дата размещения по"
                      type="date"
                      value={filters.publishedTo}
                      onChange={(e) => {
                        change('publishedTo', e.target.value)
                        change('period', '')
                      }}
                    />
                  </div>
                </div>
                <div className="catalog-field">
                  <span>Окончание приёма предложений</span>
                  <div className="catalog-range">
                    <input
                      aria-label="Окончание приёма с"
                      type="date"
                      value={filters.deadlineFrom}
                      onChange={(e) => change('deadlineFrom', e.target.value)}
                    />
                    <span>—</span>
                    <input
                      aria-label="Окончание приёма по"
                      type="date"
                      value={filters.deadlineTo}
                      onChange={(e) => change('deadlineTo', e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}
            <button
              className="catalog-reset"
              onClick={() => {
                setFilters({ ...initialFilters, monitoring: filters.monitoring })
                setPage(1)
              }}
            >
              Сбросить фильтры
            </button>
          </div>
        </details>
        <div className="catalog-count">
          <span>
            {result ? `Найдено: ${result.total}` : 'Загружаем каталог…'}
          </span>
          <span>
            {loading && result ? 'Обновляем…' : 'Данные из базы приложения'}
          </span>
        </div>
        {error && (
          <div className="catalog-warning" role="alert">
            {error}{' '}
            <button onClick={() => setRefresh((v) => v + 1)}>Повторить</button>
          </div>
        )}
        <div className="catalog-table-wrap" aria-busy={loading}>
          <table className="catalog-table">
            <thead>
              <tr>
                <th>Закупка / заказчик</th>
                <th>Статус</th>
                <th>Даты</th>
                <th className="catalog-number">Стоимость</th>
              </tr>
            </thead>
            <tbody>
              {result?.items.map((t) => (
                <tr key={t.id} className={t.ai_assessment ? assessmentRowClasses[t.ai_assessment.verdict] : undefined}>
                  <td>
                    <button
                      className="catalog-tender-title"
                      onClick={() => {
                        setEvents(null)
                        setEventError('')
                        setAssessmentError('')
                        setSelected(t)
                      }}
                    >
                      {t.title}
                    </button>
                    <p>{t.customer}</p>
                    <small>
                      {t.number ? `№ ${t.number}` : ''}
                      {clock - new Date(t.first_seen_at).getTime() < 600000
                        ? ' · Новая'
                        : ''}
                    </small>
                    {t.ai_assessment?.verdict === 'review' && (
                      <span className="catalog-ai-badge is-approved"><Check size={14} aria-hidden="true" /> Одобрено ИИ</span>
                    )}
                    {t.ai_assessment?.verdict === 'skip' && (
                      <span className="catalog-ai-badge is-rejected"><X size={14} aria-hidden="true" /> Не одобрено ИИ</span>
                    )}
                    {t.ai_assessment?.verdict === 'needs_details' && (
                      <span className="catalog-ai-badge">Проверено, требуется уточнение</span>
                    )}
                  </td>
                  <td>
                    <span
                      className={
                        t.monitoring
                          ? 'catalog-status'
                          : 'catalog-status is-archived'
                      }
                    >
                      {t.status}
                    </span>
                    <small>
                      {t.monitoring ? 'На мониторинге' : 'В архиве'}
                      {t.last_error ? ' · Ошибка проверки' : ''}
                    </small>
                    {boardAction(t)}
                  </td>
                  <td className="catalog-tender-dates">
                    {t.published ? (
                      <span>Размещена <time dateTime={t.published}>{date(t.published)}</time></span>
                    ) : (
                      <span>Добавлено <time dateTime={t.first_seen_at}>{time(t.first_seen_at)}</time></span>
                    )}
                    <small>
                      {t.deadline ? <>До <time dateTime={t.deadline}>{date(t.deadline)}</time></> : 'Срок не указан'}
                    </small>
                  </td>
                  <td className="catalog-number">
                    {t.price !== null
                      ? Number(t.price).toLocaleString('ru-RU', {
                          maximumFractionDigits: 2,
                        })
                      : '—'}
                    <small>{t.currency}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!result?.items.length && (
            <div className="catalog-empty">
              <h2>
                {loading
                  ? 'Загружаем закупки…'
                  : error
                    ? 'Каталог пока недоступен'
                    : filters.monitoring === 'archived' ? 'Архив пока пуст' : 'Закупок пока нет'}
              </h2>
              <p>
                {loading
                  ? 'Проверяем сохранённые данные.'
                  : result?.total === 0 &&
                      Object.entries(filters).some(
                        ([k, v]) => k !== 'monitoring' && v,
                      )
                    ? 'Измените фильтры или сбросьте их.'
                    : filters.monitoring === 'archived'
                      ? 'Здесь появятся закупки с конечным статусом. Они сохраняются без повторных проверок.'
                      : 'Нажмите «Запустить парсер». После успешного сбора здесь появятся ИТ закупки; результаты обновляются автоматически.'}
              </p>
            </div>
          )}
        </div>
        {result && result.total > 30 && (
          <div className="catalog-pagination">
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Назад
            </button>
            <span>
              {page} / {Math.ceil(result.total / 30)}
            </span>
            <button
              disabled={page * 30 >= result.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Далее
            </button>
          </div>
        )}
        <p className="catalog-footnote">
          Завершённые, отменённые и признанные несостоявшимися закупки хранятся в архиве без повторных проверок.
          Активные проверяются независимо от месяца публикации. Закупки двух
          площадок могут относиться к одной процедуре.
        </p>
      </section>
      {selected && (
        <div
          className="catalog-modal-backdrop"
          onClick={() => setSelected(null)}
        >
          <section
            className="catalog-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="catalog-detail-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              autoFocus
              className="catalog-close"
              aria-label="Закрыть карточку"
              onClick={() => setSelected(null)}
            >
              <X size={20} />
            </button>
            <span className="catalog-muted">
              {selected.number} · {source}.by
            </span>
            <h2 id="catalog-detail-title">{selected.title}</h2>
            <p>{selected.customer}</p>
            <div className="catalog-detail-actions">
              <a
                className="catalog-source-link"
                href={selected.url}
                target="_blank"
                rel="noreferrer"
              >
                Открыть на площадке <ExternalLink size={14} />
              </a>
              {boardAction(selected)}
            </div>
            <section className={`catalog-ai${selected.ai_assessment?.verdict === 'review' ? ' is-approved' : ''}`} aria-labelledby="catalog-ai-title">
              <div className="catalog-ai-heading">
                <h3 id="catalog-ai-title">Оценка ИИ</h3>
                <button
                  type="button"
                  className="catalog-button"
                  onClick={() => void requestAssessment(selected.id)}
                  disabled={assessmentSubmitting || selected.ai_running ||
                    Boolean(selected.ai_requested_at && !selected.ai_error)}
                >
                  {selected.ai_assessment ? 'Проверить заново' : 'Проверить ИИ'}
                </button>
              </div>
              <div className="catalog-ai-result" aria-live="polite">
                {selected.ai_assessment && (
                  <>
                    <strong>{assessmentLabels[selected.ai_assessment.verdict]}</strong>
                    <p>{selected.ai_assessment.reason}</p>
                    <p><b>Проверить в ТЗ</b> {selected.ai_assessment.check}</p>
                    {selected.ai_assessed_at && <small className="catalog-muted">Оценено {time(selected.ai_assessed_at)}</small>}
                  </>
                )}
                {selected.ai_error ? <p>{selected.ai_error}. Запланирована повторная попытка.</p>
                  : assessmentSubmitting || selected.ai_next_attempt_at ? <p>Проверка в очереди или выполняется…</p>
                  : !selected.ai_assessment && <p>Закупка ещё не проверена.</p>}
              </div>
              {assessmentError && <p role="alert">{assessmentError}</p>}
            </section>
            {selected.description && (
              <details className="catalog-description">
                <summary>Описание закупки</summary>
                <p>{selected.description}</p>
              </details>
            )}
            <dl>
              {[
                ['Статус', selected.status],
                ['Процедура', selected.procedure],
                ['Срок поставки / выполнения работ', selected.delivery_terms],
                ['Регион', selected.region],
                ['Финансирование', selected.funding],
                ['Жалобы', selected.complaint],
                ['Добавлено в каталог', time(selected.first_seen_at)],
                ['Проверено', time(selected.last_checked_at)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v || 'Не указано источником'}</dd>
                </div>
              ))}
            </dl>
            {selected.lot_statuses.length > 1 && (
              <p>
                Статусы лотов: {[...new Set(selected.lot_statuses)].join('; ')}
              </p>
            )}
            {selected.last_error && (
              <p className="catalog-warning">
                Последняя проверка не удалась: {selected.last_error}
              </p>
            )}
            <h3>История изменений</h3>
            {eventError ? (
              <p role="alert">{eventError}</p>
            ) : events === null ? (
              <p>Загружаем историю…</p>
            ) : (
              <ol className="catalog-events">
                {events.map((e) => (
                  <li key={e.id}>
                    <time dateTime={e.created_at}>{time(e.created_at)}</time>
                    {e.payload?.changes?.length ? (
                      <dl className="catalog-event-changes">
                        {e.payload.changes.map(({ field, before, after }) => (
                          <div key={field}>
                            <dt>{eventFields[field] ?? field}</dt>
                            <dd>
                              <span><small>Было</small> {eventValue(field, before)}</span>
                              <span><small>Стало</small> {eventValue(field, after)}</span>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <span>
                        {e.kind === 'discovered'
                          ? 'Найдена закупка'
                          : e.kind === 'updated'
                            ? 'Обновлены данные. Детали не сохранены.'
                            : e.kind === 'archived'
                              ? 'Перенесена в архив'
                              : `${e.old_status} → ${e.new_status}`}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </main>
  )
}

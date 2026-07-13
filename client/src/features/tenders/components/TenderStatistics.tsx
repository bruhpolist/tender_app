import {
  Archive,
  Ban,
  BarChart3,
  BriefcaseBusiness,
  ClipboardCheck,
  FileCheck2,
  Loader2,
  RefreshCw,
  Trophy,
  XCircle,
} from 'lucide-react'
import { ArcElement, Chart as ChartJS, DoughnutController, Legend, Tooltip } from 'chart.js'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BoardState } from '../../../components/ui/BoardState'
import {
  useGetTenderAnalysisQuery,
  useRefreshTenderAnalysisMutation,
} from '../../../services/tendersApi'
import type { Tender } from '../../../types/tender'
import { formatDate } from '../../../utils/format'
import { getTenderWorkflowStatus } from '../lib/workflowStatus'

ChartJS.register(ArcElement, DoughnutController, Tooltip, Legend)

type TenderStatisticsProps = {
  tenders: Tender[]
  onOpenTender: (tender: Tender) => void
}

type StatisticsTab = 'all' | 'goszakupki' | 'icetrade'
type OutcomeView = 'won' | 'lost'
type TenderStats = {
  active: number
  archived: number
  inProgress: number
  submitted: number
  won: number
  lost: number
  notHeld: number
  cancelled: number
}

const statisticsTabs: Array<{ value: StatisticsTab; label: string }> = [
  { value: 'all', label: 'Общая' },
  { value: 'goszakupki', label: 'Goszakupki' },
  { value: 'icetrade', label: 'Icetrade' },
]

export function TenderStatistics({ tenders, onOpenTender }: TenderStatisticsProps) {
  const [statisticsTab, setStatisticsTab] = useState<StatisticsTab>('all')
  const [outcomeView, setOutcomeView] = useState<OutcomeView>('won')
  const scopedTenders =
    statisticsTab === 'all'
      ? tenders
      : tenders.filter((tender) => tender.tenderSource === statisticsTab)
  const stats = getTenderStats(scopedTenders)
  const { data: analysis, isLoading: isAnalysisLoading, isError: isAnalysisError } =
    useGetTenderAnalysisQuery()
  const [refreshAnalysis, refreshAnalysisState] = useRefreshTenderAnalysisMutation()
  const totalTenders = scopedTenders.length
  const isAnalysisRefreshing = refreshAnalysisState.isLoading
  const lostTenders = scopedTenders
    .filter((tender) => getTenderWorkflowStatus(tender) === 'not_passed')
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  const analysisView = getAnalysisView(analysis?.text ?? '', tenders)

  return (
    <section className="flex flex-col gap-5">
      <div className="inline-flex w-full rounded-xl p-1 sm:w-fit" style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
        {statisticsTabs.map((tab) => (
          <button
            key={tab.value}
            className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition sm:flex-none ${statisticsTab === tab.value ? 'shadow-sm' : ''}`}
            style={
              statisticsTab === tab.value
                ? { background: 'var(--surface-strong)', color: 'var(--text-primary)' }
                : { color: 'var(--text-soft)' }
            }
            type="button"
            aria-pressed={statisticsTab === tab.value}
            onClick={() => setStatisticsTab(tab.value)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <OutcomeDoughnutChart
        stats={stats}
        total={totalTenders}
        view={outcomeView}
        onViewChange={setOutcomeView}
      />

      <section className="surface-card rounded-[1.4rem] p-4">
        <div className="mb-4 flex items-center gap-2">
          <BarChart3 size={20} className="text-[color:var(--accent)]" />
          <h2 className="text-primary text-lg font-semibold">Сводка по тендерам</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <StatTile label="Активны" value={stats.active} icon={<BriefcaseBusiness size={18} />} />
          <StatTile label="В архиве" value={stats.archived} icon={<Archive size={18} />} />
          <StatTile label="В работе" value={stats.inProgress} icon={<ClipboardCheck size={18} />} />
          <StatTile label="Подано" value={stats.submitted} icon={<FileCheck2 size={18} />} />
          <StatTile label="Выиграли" value={stats.won} icon={<Trophy size={18} />} />
          <StatTile label="Проиграли" value={stats.lost} icon={<XCircle size={18} />} />
          <StatTile label="Не состоялся" value={stats.notHeld} icon={<Archive size={18} />} />
          <StatTile label="Отменен" value={stats.cancelled} icon={<Ban size={18} />} />
        </div>
      </section>

      <section className="surface-card rounded-[1.4rem] p-4">
        <div className="mb-4 flex flex-col gap-1">
          <h2 className="text-primary text-lg font-semibold">Проигранные тендеры</h2>
          <p className="text-muted text-sm">
            Причина и конкурент, которому уступили по тендеру.
          </p>
        </div>

        {lostTenders.length === 0 ? (
          <BoardState icon={<Trophy />} title="Проигранных тендеров пока нет" />
        ) : (
          <div className="space-y-3">
            {lostTenders.map((tender) => (
              <button
                key={tender.id}
                className="surface-muted block w-full rounded-xl p-4 text-left transition hover:border-[color:var(--border-strong)] hover:bg-[color:var(--surface-strong)]"
                type="button"
                onClick={() => onOpenTender(tender)}
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-primary truncate font-semibold">{tender.title}</h3>
                    <p className="text-muted mt-1 truncate text-sm">{tender.customer}</p>
                  </div>
                  <span className="workflow-badge workflow-badge--not-passed shrink-0">
                    Проиграли
                  </span>
                </div>
                <p className="text-secondary mt-3 whitespace-pre-wrap text-sm leading-6">
                  Причина: {tender.outcomeReason || 'Причина проигрыша не указана.'}
                </p>
                <p className="text-muted mt-2 text-sm">
                  Кому проиграли: {tender.outcomeCompetitor || 'Не указано'}
                </p>
                <p className="text-muted mt-3 text-xs">
                  Обновлено: {formatDate(tender.updatedAt.slice(0, 10))}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      {statisticsTab === 'all' && (
      <section className="surface-card rounded-[1.4rem] p-4">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-primary text-lg font-semibold">Анализ тендеров</h2>
            {analysis?.generatedAt && (
              <p className="text-muted mt-1 text-sm">
                Обновлено: {formatDate(analysis.generatedAt.slice(0, 10))}
              </p>
            )}
          </div>
          <button
            className="btn-secondary inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
            type="button"
            disabled={isAnalysisRefreshing}
            onClick={() => void refreshAnalysis()}
          >
            {isAnalysisRefreshing ? (
              <Loader2 className="animate-spin" size={17} />
            ) : (
              <RefreshCw size={17} />
            )}
            Обновить анализ
          </button>
        </div>

        <div className="relative">
          {isAnalysisRefreshing && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-[color:var(--surface-overlay)]/20">
              <Loader2 className="animate-spin text-[color:var(--accent)]" size={28} />
            </div>
          )}
          <div className={isAnalysisRefreshing ? 'blur-sm transition' : 'transition'}>
            {isAnalysisLoading ? (
              <BoardState icon={<Loader2 className="animate-spin" />} title="Загружаем анализ" />
            ) : isAnalysisError ? (
              <BoardState icon={<XCircle />} title="Не удалось загрузить анализ" />
            ) : analysis?.text ? (
              <AnalysisDashboard view={analysisView} />
            ) : (
              <BoardState icon={<BarChart3 />} title="Анализ еще не сформирован" />
            )}
          </div>
        </div>
      </section>
      )}
    </section>
  )
}

function OutcomeDoughnutChart({
  stats,
  total,
  view,
  onViewChange,
}: {
  stats: TenderStats
  total: number
  view: OutcomeView
  onViewChange: (view: OutcomeView) => void
}) {
  const value = view === 'won' ? stats.won : stats.lost
  const rest = Math.max(total - value, 0)
  const percent = total > 0 ? Math.round((value / total) * 100) : 0
  const tone = view === 'won' ? 'statistics-chart__icon--won' : 'statistics-chart__icon--lost'
  const color = view === 'won' ? '#10b981' : '#ef4444'
  const label = view === 'won' ? 'Выигранные' : 'Проигранные'

  return (
    <section className="surface-card rounded-[1.4rem] p-4">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className={`statistics-chart__icon ${tone}`}>
              {view === 'won' ? <Trophy size={20} /> : <XCircle size={20} />}
            </span>
            <h2 className="text-primary text-lg font-semibold">График результатов</h2>
          </div>
          <p className="text-muted mt-1 text-sm">Соотношение выбранного результата с общим количеством тендеров.</p>
        </div>
        <div className="inline-flex rounded-xl p-1" style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
          <OutcomeToggle active={view === 'won'} onClick={() => onViewChange('won')}>
            Выигранные
          </OutcomeToggle>
          <OutcomeToggle active={view === 'lost'} onClick={() => onViewChange('lost')}>
            Проигранные
          </OutcomeToggle>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-center">
        <div className="relative mx-auto h-64 w-64">
          <DoughnutCanvas label={label} value={value} rest={rest} color={color} />
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-primary text-4xl font-bold">{percent}%</span>
            <span className="text-muted mt-1 text-sm">{label.toLowerCase()}</span>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <StatTile label={label} value={value} icon={view === 'won' ? <Trophy size={18} /> : <XCircle size={18} />} />
          <StatTile label="Всего тендеров" value={total} icon={<BarChart3 size={18} />} />
          <StatTile label="Остальные" value={rest} icon={<Archive size={18} />} />
        </div>
      </div>
    </section>
  )
}

function DoughnutCanvas({
  label,
  value,
  rest,
  color,
}: {
  label: string
  value: number
  rest: number
  color: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const chart = new ChartJS(canvas, {
      type: 'doughnut',
      data: {
        labels: [label, 'Остальные'],
        datasets: [
          {
            data: [value, rest],
            backgroundColor: [color, 'rgba(148, 163, 184, 0.22)'],
            borderColor: ['rgba(255,255,255,0.9)', 'rgba(255,255,255,0.9)'],
            borderWidth: 3,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        cutout: '72%',
        maintainAspectRatio: false,
        responsive: true,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => `${item.label}: ${item.formattedValue}`,
            },
          },
        },
      },
    })

    return () => chart.destroy()
  }, [color, label, rest, value])

  return <canvas ref={canvasRef} aria-label={label} role="img" />
}

function OutcomeToggle({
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
      className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${active ? 'shadow-sm' : ''}`}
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

type AnalysisView = {
  problems: string[]
  recommendations: string[]
  expectedWins: number
  expectedRateGrowth: number
  currentWinRate: number
}

function AnalysisDashboard({ view }: { view: AnalysisView }) {
  return (
    <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
      <div className="grid gap-4 md:grid-cols-2">
        <AnalysisCard title="Что не так" items={view.problems} icon={<XCircle size={18} />} />
        <AnalysisCard title="Рекомендации" items={view.recommendations} icon={<ClipboardCheck size={18} />} />
      </div>
      <section className="surface-muted rounded-xl p-4">
        <div className="flex items-center gap-2">
          <span className="statistics-chart__icon statistics-chart__icon--won">
            <Trophy size={18} />
          </span>
          <h3 className="text-primary font-semibold">Ожидаемый прирост</h3>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
          <Metric label="Доп. побед" value={`+${view.expectedWins}`} />
          <Metric label="Прирост win-rate" value={`+${view.expectedRateGrowth}%`} />
          <Metric label="Текущий win-rate" value={`${view.currentWinRate}%`} />
        </div>
      </section>
    </div>
  )
}

function AnalysisCard({
  title,
  items,
  icon,
}: {
  title: string
  items: string[]
  icon: ReactNode
}) {
  return (
    <section className="surface-muted rounded-xl p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-[color:var(--accent)]">{icon}</span>
        <h3 className="text-primary font-semibold">{title}</h3>
      </div>
      <div className="space-y-2">
        {items.map((item) => (
          <p key={item} className="text-secondary rounded-lg bg-[color:var(--surface-strong)] px-3 py-2 text-sm leading-6">
            {item}
          </p>
        ))}
      </div>
    </section>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-[color:var(--surface-strong)] p-3">
      <p className="text-muted text-xs font-semibold uppercase">{label}</p>
      <p className="text-primary mt-1 text-2xl font-bold">{value}</p>
    </div>
  )
}

function getAnalysisView(text: string, tenders: Tender[]): AnalysisView {
  const blocks = splitAnalysisText(text)
  const recommendationStart = blocks.findIndex((block) => /рекомендац|улучш/i.test(block))
  const recommendations =
    recommendationStart === -1
      ? blocks.filter((block) => /^\d+[.)]\s/.test(block)).slice(0, 4)
      : blocks.slice(recommendationStart + 1).filter(Boolean).slice(0, 4)
  const problems = blocks
    .filter((block, index) => index !== recommendationStart && !/рекомендац|улучш/i.test(block) && !/^\d+[.)]\s/.test(block))
    .slice(0, 4)

  const stats = getTenderStats(tenders)
  const total = tenders.length
  const currentWinRate = total > 0 ? Math.round((stats.won / total) * 100) : 0
  const expectedWins = stats.lost > 0 ? Math.max(1, Math.ceil(stats.lost * 0.2)) : 0
  const expectedRateGrowth = total > 0 ? Math.round((expectedWins / total) * 100) : 0

  return {
    problems: problems.length > 0 ? problems : ['Недостаточно структурированных данных для выделения проблем.'],
    recommendations: recommendations.length > 0 ? recommendations : ['Заполните причины проигрыша, конкурентов и цены по завершенным тендерам.'],
    expectedWins,
    expectedRateGrowth,
    currentWinRate,
  }
}

function splitAnalysisText(text: string) {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/^\s*[-•]\s*/, '').trim())
    .filter(Boolean)
}

function StatTile({
  label,
  value,
  icon,
}: {
  label: string
  value: number
  icon: ReactNode
}) {
  return (
    <article className="surface-muted rounded-xl p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted text-sm font-semibold">{label}</span>
        <span className="text-[color:var(--accent)]">{icon}</span>
      </div>
      <p className="text-primary mt-3 text-3xl font-bold">{value}</p>
    </article>
  )
}

function getTenderStats(tenders: Tender[]): TenderStats {
  return tenders.reduce(
    (acc, tender) => {
      const workflowStatus = getTenderWorkflowStatus(tender)

      if (tender.status === 'active') acc.active += 1
      if (tender.status === 'archived') acc.archived += 1
      if (workflowStatus === 'in_progress') acc.inProgress += 1
      if (workflowStatus === 'awaiting_result') acc.submitted += 1
      if (workflowStatus === 'passed') acc.won += 1
      if (workflowStatus === 'not_passed') acc.lost += 1
      if (workflowStatus === 'not_held') acc.notHeld += 1
      if (workflowStatus === 'cancelled') acc.cancelled += 1

      return acc
    },
    {
      active: 0,
      archived: 0,
      inProgress: 0,
      submitted: 0,
      won: 0,
      lost: 0,
      notHeld: 0,
      cancelled: 0,
    },
  )
}

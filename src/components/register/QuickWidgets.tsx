/** Shows quick-entry widgets for starting a shift and viewing the current week. */
import React, { useEffect, useMemo, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { calculateMinutes, DAY_NAMES, formatCurrency, formatDateItalian, formatDuration, toIsoDate } from '@/lib/utils'
import type { WorkGoals } from '@/lib/goals'
import { CalendarCheck, CalendarDays, Check, CheckCircle2, Clock3, Play, Plus, Share2, SlidersHorizontal, Square, Target, Timer, TrendingDown, TrendingUp, WalletCards, Zap } from 'lucide-react'
import { toast } from 'sonner'

interface WidgetJob {
  id: string
  name: string
  client: string
  rate: number
  overtimeEnabled: boolean
  overtimeMultiplier: number
  color?: string
  presets: Array<{ id: string; start: string; end: string }>
}

interface WidgetEntry {
  id: string
  jobId: string
  date: string
  start: string
  end: string
  minutes: number
  rate: number
  paid: boolean
  amountPaid?: number
  breakMinutes: number
  overtimeMinutes: number
  overtimeRate: number
  note?: string
}

interface WidgetConfig {
  timer: boolean
  quickLog: boolean
  unpaidClients: boolean
  weekStrip: boolean
  agendaNext: boolean
  overduePayments: boolean
  monthComparison: boolean
  goals: boolean
}

interface ActiveShift {
  jobId: string
  startedAt: string
}

interface RecurringShift {
  id: string
  jobId: string
  weekday: number
  start: string
  end: string
  breakMinutes: number
}

interface QuickWidgetsProps {
  jobs: WidgetJob[]
  entries: WidgetEntry[]
  recurringShifts: RecurringShift[]
  goals?: WorkGoals
  selectedDate?: string
  onSelectDate?: (date: string) => void
  onAddEntry: (jobId: string, date: string, start: string, end: string, breakMinutes: number, overtimeMinutes: number, note: string) => Promise<void | boolean>
  onOpenClientPayments?: (client: string) => void
}

const DEFAULT_WIDGET_CONFIG: WidgetConfig = {
  timer: false,
  quickLog: true,
  unpaidClients: false,
  weekStrip: true,
  agendaNext: false,
  overduePayments: false,
  monthComparison: false,
  goals: false,
}

const LEGACY_WIDGET_CONFIG: WidgetConfig = {
  timer: true,
  quickLog: true,
  unpaidClients: true,
  weekStrip: true,
  agendaNext: true,
  overduePayments: true,
  monthComparison: false,
  goals: false,
}

const WIDGET_CONFIG_STORAGE_KEY = 'workflow-widgets-config-v2'
const LEGACY_WIDGET_CONFIG_STORAGE_KEY = 'workflow-widgets-config'

const loadWidgetConfig = (): WidgetConfig => {
  try {
    const saved = localStorage.getItem(WIDGET_CONFIG_STORAGE_KEY)
    if (saved) return { ...DEFAULT_WIDGET_CONFIG, ...(JSON.parse(saved) as Partial<WidgetConfig>) }

    const legacy = localStorage.getItem(LEGACY_WIDGET_CONFIG_STORAGE_KEY)
    if (!legacy) return DEFAULT_WIDGET_CONFIG

    const previous = JSON.parse(legacy) as Partial<WidgetConfig>
    const migrated = { ...DEFAULT_WIDGET_CONFIG }
    const keys = Object.keys(migrated) as Array<keyof WidgetConfig>
    keys.forEach((key) => {
      if (typeof previous[key] === 'boolean' && previous[key] !== LEGACY_WIDGET_CONFIG[key]) {
        migrated[key] = previous[key]
      }
    })
    localStorage.setItem(WIDGET_CONFIG_STORAGE_KEY, JSON.stringify(migrated))
    return migrated
  } catch {
    return DEFAULT_WIDGET_CONFIG
  }
}

const loadActiveShift = (): ActiveShift | null => {
  try {
    const raw = localStorage.getItem('workflow-active-shift')
    return raw ? (JSON.parse(raw) as ActiveShift) : null
  } catch {
    return null
  }
}

const formatElapsed = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds))
  const h = String(Math.floor(safe / 3600)).padStart(2, '0')
  const m = String(Math.floor((safe % 3600) / 60)).padStart(2, '0')
  const s = String(safe % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}

const toTimeHm = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

/**
 * Optional register dashboard widgets for one-tap logging, weekly activity,
 * recurring-shift agenda, timer, goals and payment summaries. Visibility
 * preferences are persisted locally; work data arrives through props.
 */
export const QuickWidgets: React.FC<QuickWidgetsProps> = ({
  jobs,
  entries,
  recurringShifts,
  goals,
  selectedDate,
  onSelectDate,
  onAddEntry,
  onOpenClientPayments,
}) => {
  const [config, setConfig] = useState<WidgetConfig>(loadWidgetConfig)
  const [customizing, setCustomizing] = useState(false)
  const [activeShift, setActiveShift] = useState<ActiveShift | null>(loadActiveShift)
  const [timerJobId, setTimerJobId] = useState(() => jobs[0]?.id ?? '')
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [savingShift, setSavingShift] = useState(false)

  useEffect(() => {
    if (!activeShift) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [activeShift])

  const updateConfig = (key: keyof WidgetConfig, value: boolean) => {
    setConfig((current) => {
      const next = { ...current, [key]: value }
      localStorage.setItem(WIDGET_CONFIG_STORAGE_KEY, JSON.stringify(next))
      return next
    })
  }

  const startShift = () => {
    const targetJobId = timerJobId || jobs[0]?.id
    if (!targetJobId) return
    const next: ActiveShift = { jobId: targetJobId, startedAt: new Date().toISOString() }
    setActiveShift(next)
    setNowMs(Date.now())
    localStorage.setItem('workflow-active-shift', JSON.stringify(next))
  }

  const cancelShift = () => {
    setActiveShift(null)
    localStorage.removeItem('workflow-active-shift')
  }

  const finishShift = async () => {
    if (!activeShift || savingShift) return
    const started = new Date(activeShift.startedAt)
    const ended = new Date()
    const startHm = toTimeHm(started)
    let endHm = toTimeHm(ended)
    if (calculateMinutes(startHm, endHm) <= 0) {
      const plusOne = new Date(started.getTime() + 60000)
      endHm = toTimeHm(plusOne)
    }
    const todayIso = toIsoDate(new Date())
    setSavingShift(true)
    try {
      const saved = await onAddEntry(activeShift.jobId, todayIso, startHm, endHm, 0, 0, '')
      if (saved === false) return
      setActiveShift(null)
      localStorage.removeItem('workflow-active-shift')
      toast.success('Turno registrato!')
    } finally {
      setSavingShift(false)
    }
  }

  const quickLogItems = useMemo(() => {
    const items: Array<{ key: string; jobId: string; label: string; start: string; end: string; breakMinutes: number; color: string }> = []
    const seen = new Set<string>()
    jobs.forEach((job) => {
      job.presets.forEach((preset) => {
        const key = `${job.id}|${preset.start}|${preset.end}|0`
        if (!seen.has(key) && items.length < 4) {
          seen.add(key)
          items.push({
            key,
            jobId: job.id,
            label: `${job.name} · ${preset.start}–${preset.end}`,
            start: preset.start,
            end: preset.end,
            breakMinutes: 0,
            color: job.color || '#7aa6bd',
          })
        }
      })
    })
    const sorted = [...entries].sort((a, b) => `${b.date}${b.start}`.localeCompare(`${a.date}${a.start}`))
    sorted.forEach((entry) => {
      const key = `${entry.jobId}|${entry.start}|${entry.end}|${entry.breakMinutes}`
      if (!seen.has(key) && items.length < 4) {
        const job = jobs.find((item) => item.id === entry.jobId)
        if (!job) return
        seen.add(key)
        items.push({
          key,
          jobId: entry.jobId,
          label: `${job.name} · ${entry.start}–${entry.end}`,
          start: entry.start,
          end: entry.end,
          breakMinutes: entry.breakMinutes,
          color: job.color || '#7aa6bd',
        })
      }
    })
    return items
  }, [entries, jobs])

  const unpaidClientGroups = useMemo(() => {
    const groups = new Map<string, { client: string; entries: WidgetEntry[]; minutes: number; pay: number }>()
    entries.forEach((entry) => {
      if (entry.paid) return
      const gross = (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
      const amount = Math.max(0, Math.round((gross - (entry.amountPaid ?? 0)) * 100) / 100)
      if (amount <= 0) return
      const job = jobs.find((item) => item.id === entry.jobId)
      const client = job?.client || job?.name || 'Nessun cliente'
      const current = groups.get(client) ?? { client, entries: [], minutes: 0, pay: 0 }
      current.entries.push(entry)
      current.minutes += entry.minutes + entry.overtimeMinutes
      current.pay += amount
      groups.set(client, current)
    })
    return Array.from(groups.values()).sort((a, b) => b.pay - a.pay)
  }, [entries, jobs])

  const sendClientWhatsApp = (group: { client: string; entries: WidgetEntry[]; minutes: number; pay: number }) => {
    const rowTemplate = (localStorage.getItem('tpl_row') || '{giorno} {data}: {da}–{a} ({ore}) → {euro}').replace('({ore} h)', '({ore})')
    const totalTemplate = localStorage.getItem('tpl_tot') || localStorage.getItem('report_total_template') || 'Totale: {ore} = {euro}'
    const sorted = [...group.entries].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
    const lines = sorted.map((e) => {
      const d = new Date(`${e.date}T12:00:00`)
      const j = jobs.find((item) => item.id === e.jobId)
      const gross = (e.minutes / 60) * e.rate + (e.overtimeMinutes / 60) * (e.overtimeRate || e.rate)
      const euro = formatCurrency(Math.max(0, Math.round((gross - (e.amountPaid ?? 0)) * 100) / 100))
      const overtime = e.overtimeMinutes ? ` + ${formatDuration(e.overtimeMinutes)} extra` : ''
      const note = e.note?.trim() ? `\nNota: ${e.note.trim()}` : ''
      const rowText = rowTemplate.replace(/\{(\w+)\}/g, (_, k) => {
        const map: Record<string, string> = {
          giorno: DAY_NAMES[d.getDay()],
          data: formatDateItalian(e.date),
          ore: `${formatDuration(e.minutes)}${overtime}`,
          da: e.start,
          a: e.end,
          euro,
          tariffa: `${formatCurrency(e.rate)}/h`,
          tariffaExtra: `${formatCurrency(e.overtimeRate || e.rate)}/h`,
          lavoro: j?.name ?? '',
          cliente: j?.client ?? '',
        }
        return map[k] ?? `{${k}}`
      })
      return `${rowText}${note}`
    })
    const totalLine = totalTemplate.replaceAll('{ore}', formatDuration(group.minutes)).replaceAll('{euro}', formatCurrency(group.pay))
    window.open(`https://wa.me/?text=${encodeURIComponent(`${lines.join('\n')}\n\n${totalLine}`)}`, '_blank')
  }

  const weeklyGoalStats = useMemo(() => {
    if (!goals) return null
    const now = new Date()
    now.setHours(12, 0, 0, 0)
    const monday = new Date(now)
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
    const sunday = new Date(monday)
    sunday.setDate(sunday.getDate() + 6)
    const from = toIsoDate(monday)
    const to = toIsoDate(sunday)
    const weekHours = entries
      .filter((entry) => entry.date >= from && entry.date <= to)
      .reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0) / 60

    const monthKey = toIsoDate(new Date()).slice(0, 7)
    const monthEarnings = entries
      .filter((entry) => entry.date.startsWith(monthKey))
      .reduce((sum, entry) => sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate), 0)

    return { weekHours, monthEarnings }
  }, [entries, goals])

  const weekDays = useMemo(() => {
    const now = new Date()
    now.setHours(12, 0, 0, 0)
    const monday = new Date(now)
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
    const labels = ['L', 'M', 'M', 'G', 'V', 'S', 'D']
    return labels.map((label, index) => {
      const d = new Date(monday)
      d.setDate(monday.getDate() + index)
      const iso = toIsoDate(d)
      const dayEntries = entries.filter((entry) => entry.date === iso)
      const minutes = dayEntries.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
      return { label, dayNumber: d.getDate(), iso, minutes, hasEntries: dayEntries.length > 0 }
    })
  }, [entries])

  const nextAgendaShifts = useMemo(() => {
    const todayDate = new Date()
    const todayIso = toIsoDate(todayDate)
    const todayWeekday = todayDate.getDay()
    return recurringShifts
      .filter((shift) => shift.weekday === todayWeekday)
      .map((shift) => ({
        ...shift,
        date: todayIso,
        logged: entries.some(
          (entry) => entry.jobId === shift.jobId && entry.date === todayIso && entry.start === shift.start && entry.end === shift.end,
        ),
      }))
  }, [entries, recurringShifts])

  const overdueGroups = useMemo(() => {
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - 30)
    const cutoffIso = toIsoDate(cutoff)
    const groups = new Map<string, { client: string; entries: WidgetEntry[]; minutes: number; pay: number; oldestDate: string }>()
    entries.forEach((entry) => {
      if (entry.paid || entry.date > cutoffIso) return
      const gross = (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
      const amount = Math.max(0, Math.round((gross - (entry.amountPaid ?? 0)) * 100) / 100)
      if (amount <= 0) return
      const job = jobs.find((item) => item.id === entry.jobId)
      const client = job?.client || job?.name || 'Nessun cliente'
      const current = groups.get(client) ?? { client, entries: [], minutes: 0, pay: 0, oldestDate: entry.date }
      current.entries.push(entry)
      current.minutes += entry.minutes + entry.overtimeMinutes
      current.pay += amount
      if (entry.date < current.oldestDate) current.oldestDate = entry.date
      groups.set(client, current)
    })
    return Array.from(groups.values()).sort((a, b) => a.oldestDate.localeCompare(b.oldestDate))
  }, [entries, jobs])

  const monthStats = useMemo(() => {
    const now = new Date()
    const currentKey = toIsoDate(now).slice(0, 7)
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1, 12)
    const prevKey = toIsoDate(prevDate).slice(0, 7)
    const sumFor = (prefix: string) =>
      entries
        .filter((entry) => entry.date.startsWith(prefix))
        .reduce(
          (acc, entry) => {
            acc.minutes += entry.minutes + entry.overtimeMinutes
            acc.pay += (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
            return acc
          },
          { minutes: 0, pay: 0 },
        )
    const current = sumFor(currentKey)
    const previous = sumFor(prevKey)
    const variation = previous.pay > 0 ? ((current.pay - previous.pay) / previous.pay) * 100 : current.pay > 0 ? 100 : 0
    return { current, previous, variation }
  }, [entries])

  if (jobs.length === 0) return null

  const activeJob = activeShift ? jobs.find((item) => item.id === activeShift.jobId) : null
  const elapsedSeconds = activeShift ? Math.max(0, (nowMs - new Date(activeShift.startedAt).getTime()) / 1000) : 0
  const estimatedShiftPay = activeJob ? (elapsedSeconds / 3600) * activeJob.rate : 0

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Widget rapidi</span>
        <button
          type="button"
          onClick={() => setCustomizing((value) => !value)}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 active:scale-95"
        >
          <SlidersHorizontal className="h-3 w-3" /> {customizing ? 'Chiudi' : 'Personalizza'}
        </button>
      </div>

      {customizing && (
        <Card className="card-appear">
          <CardContent className="divide-y divide-border/60 px-4 py-1">
            {([
              ['timer', 'Turno Live (cronometro)'],
              ['quickLog', 'Log 1-Tap (preset e recenti)'],
              ['unpaidClients', 'Da incassare per cliente'],
              ['weekStrip', 'Settimana a colpo d’occhio'],
              ['agendaNext', 'Turni agenda di oggi'],
              ['overduePayments', 'Avviso pagamenti > 30 giorni'],
              ['monthComparison', 'Confronto mese scorso'],
              ['goals', 'Progresso obiettivi'],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center justify-between gap-3 py-2 text-xs font-medium text-foreground">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={config[key]}
                  onChange={(event) => updateConfig(key, event.target.checked)}
                  className="sr-only"
                />
                <span className="ios-switch-track" aria-hidden="true"><span className="ios-switch-thumb" /></span>
              </label>
            ))}
          </CardContent>
        </Card>
      )}

      {config.timer && (
        <Card className={`card-appear ${activeShift ? 'border-primary/50 bg-primary/5' : ''}`}>
          <CardContent className="p-3.5">
            {activeShift ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-success" />
                    <p className="truncate text-xs font-bold">{activeJob?.name ?? 'Turno in corso'}</p>
                  </div>
                  <p className="mt-0.5 font-mono text-xl font-black tracking-tight text-foreground">
                    {formatElapsed(elapsedSeconds)}
                    {activeJob && activeJob.rate > 0 && (
                      <span className="ml-2 font-sans text-xs font-bold text-success">{formatCurrency(estimatedShiftPay)}</span>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button variant="outline" size="sm" className="h-8 rounded-full px-2.5 text-xs" onClick={cancelShift}>
                    Annulla
                  </Button>
                  <Button size="sm" className="h-8 rounded-full px-3 text-xs" onClick={() => void finishShift()} disabled={savingShift}>
                    <Square className="mr-1 h-3 w-3 fill-current" /> Fine
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <Select
                    value={timerJobId || jobs[0]?.id || ''}
                    onChange={setTimerJobId}
                    options={jobs.map((job) => ({ value: job.id, label: `${job.name}${job.client ? ` · ${job.client}` : ''}` }))}
                  />
                </div>
                <Button size="sm" className="h-10 shrink-0 rounded-full px-3.5 text-xs font-bold" onClick={startShift}>
                  <Play className="mr-1 h-3.5 w-3.5 fill-current" /> Avvia
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {config.quickLog && quickLogItems.length > 0 && (
        <Card className="card-appear">
          <CardContent className="p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
              <Zap className="h-3.5 w-3.5 text-primary" /> Log rapido oggi (1 tap)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickLogItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    const todayIso = toIsoDate(new Date())
                    void onAddEntry(item.jobId, todayIso, item.start, item.end, item.breakMinutes, 0, '').then(() => {
                      toast.success(`Registrato: ${item.label}`)
                    })
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-surface-raised/70 px-3 py-1.5 text-xs font-semibold text-foreground transition-transform active:scale-95 hover:border-primary/50"
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                  <span>{item.label}</span>
                  <Plus className="h-3 w-3 text-primary" />
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {config.unpaidClients && unpaidClientGroups.length > 0 && (
        <Card className="card-appear">
          <CardContent className="p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
              <WalletCards className="h-3.5 w-3.5 text-primary" /> Da incassare
            </div>
            <div className="divide-y divide-border/60">
              {unpaidClientGroups.slice(0, 3).map((group) => (
                <div key={group.client} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold">{group.client}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatDuration(group.minutes)} · <span className="font-semibold text-success">{formatCurrency(group.pay)}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {onOpenClientPayments && (
                      <Button variant="outline" size="sm" className="h-7 rounded-full border-success/40 px-2.5 text-[11px] text-success" onClick={() => onOpenClientPayments(group.client)}>
                        <CheckCircle2 className="mr-1 h-3 w-3" /> Paga
                      </Button>
                    )}
                    <Button size="sm" className="h-7 rounded-full bg-[#25D366] px-2.5 text-[11px] text-white hover:bg-[#20ba5a]" onClick={() => sendClientWhatsApp(group)}>
                      <Share2 className="mr-1 h-3 w-3" /> Invia
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {config.goals && goals && weeklyGoalStats && (
        <Card className="card-appear">
          <CardContent className="space-y-2.5 p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
              <Target className="h-3.5 w-3.5 text-primary" /> Obiettivi
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">Settimana</span>
                  <span className="font-bold">{weeklyGoalStats.weekHours.toFixed(1)} / {goals.weeklyHours} h</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted/40">
                  <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.min(100, goals.weeklyHours > 0 ? (weeklyGoalStats.weekHours / goals.weeklyHours) * 100 : 0)}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">Mese</span>
                  <span className="font-bold text-success">{formatCurrency(weeklyGoalStats.monthEarnings)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted/40">
                  <div className="h-full rounded-full bg-success transition-[width] duration-500" style={{ width: `${Math.min(100, goals.monthlyEarnings > 0 ? (weeklyGoalStats.monthEarnings / goals.monthlyEarnings) * 100 : 0)}%` }} />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {config.weekStrip && (
        <Card className="card-appear">
          <CardContent className="p-3.5">
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
              <span className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5 text-primary" /> Questa settimana</span>
              <span>{formatDuration(weekDays.reduce((sum, d) => sum + d.minutes, 0))}</span>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {weekDays.map((day) => {
                const isSelected = selectedDate === day.iso
                const isToday = day.iso === toIsoDate(new Date())
                return (
                  <button
                    key={day.iso}
                    type="button"
                    onClick={() => onSelectDate?.(day.iso)}
                    className={`flex flex-col items-center rounded-xl py-1.5 text-[11px] transition-all active:scale-95 ${
                      isSelected
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : isToday
                          ? 'border border-primary/60 bg-primary/10 text-primary'
                          : day.hasEntries
                            ? 'bg-surface-raised/80 text-foreground'
                            : 'text-muted-foreground hover:bg-surface-raised/50'
                    }`}
                  >
                    <span className="text-[9px] font-bold opacity-80">{day.label}</span>
                    <span className="font-bold">{day.dayNumber}</span>
                    <span className={`mt-0.5 h-1 w-1 rounded-full ${day.hasEntries ? (isSelected ? 'bg-primary-foreground' : 'bg-primary') : 'bg-transparent'}`} />
                  </button>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {config.agendaNext && nextAgendaShifts.length > 0 && (
        <Card className="card-appear">
          <CardContent className="p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
              <CalendarCheck className="h-3.5 w-3.5 text-primary" /> Agenda di oggi
            </div>
            <div className="divide-y divide-border/60">
              {nextAgendaShifts.map((shift) => {
                const job = jobs.find((item) => item.id === shift.jobId)
                return (
                  <div key={shift.id} className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold">{job?.name ?? 'Lavoro'}</p>
                      <p className="text-[11px] text-muted-foreground">{shift.start}–{shift.end}</p>
                    </div>
                    {shift.logged ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2.5 py-1 text-[11px] font-semibold text-success">
                        <Check className="h-3 w-3" /> Registrato
                      </span>
                    ) : (
                      <Button size="sm" className="h-7 rounded-full px-3 text-[11px]" onClick={() => void onAddEntry(shift.jobId, shift.date, shift.start, shift.end, shift.breakMinutes, 0, '')}>
                        Conferma
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {config.overduePayments && overdueGroups.length > 0 && (
        <Card className="card-appear border-amber-500/40 bg-amber-500/5">
          <CardContent className="p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-amber-500">
              <Clock3 className="h-3.5 w-3.5" /> In attesa da oltre 30 giorni
            </div>
            <div className="divide-y divide-border/60">
              {overdueGroups.slice(0, 2).map((group) => (
                <div key={group.client} className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold">{group.client}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Dal {formatDateItalian(group.oldestDate)} · <span className="font-semibold text-amber-500">{formatCurrency(group.pay)}</span>
                    </p>
                  </div>
                  <Button size="sm" className="h-7 shrink-0 rounded-full bg-[#25D366] px-2.5 text-[11px] text-white hover:bg-[#20ba5a]" onClick={() => sendClientWhatsApp(group)}>
                    <Share2 className="mr-1 h-3 w-3" /> Sollecita
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {config.monthComparison && (
        <Card className="card-appear">
          <CardContent className="flex items-center justify-between gap-3 p-3.5">
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground">Confronto mese scorso</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Prima: {formatDuration(monthStats.previous.minutes)} · {formatCurrency(monthStats.previous.pay)}
              </p>
            </div>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black ${monthStats.variation >= 0 ? 'bg-success/12 text-success' : 'bg-destructive/12 text-destructive'}`}>
              {monthStats.variation >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
              {monthStats.variation >= 0 ? '+' : ''}{monthStats.variation.toFixed(0)}%
            </span>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

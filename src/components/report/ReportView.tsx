/** Builds period-based work and earnings reports with client filters and CSV export. */
import React, { useEffect, useMemo, useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatCurrency, formatDateItalian, formatDuration, getPeriodRange, DAY_NAMES, toIsoDate } from '@/lib/utils'
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Share2, Copy, Download, TrendingUp, TrendingDown, CalendarCheck, Clock3, Award, Plus, CheckCircle2, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { Select } from '@/components/ui/select'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getDefaultJobColor } from '@/lib/job-colors'
import { loadGoals } from '@/lib/goals'
import { buildReportCsv } from '@/lib/report-export'

interface Job {
  id: string
  name: string
  client: string
  rate: number
  color: string
}

interface Entry {
  id: string
  jobId: string
  date: string
  start: string
  end: string
  minutes: number
  rate: number
  overtimeMinutes: number
  overtimeRate: number
  paid: boolean
  amountPaid?: number
  paidAt: string | null
  paymentMethod: string | null
  note?: string
}

const getEntryAmount = (entry: Entry) =>
  (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)

const getEntryPaidAmount = (entry: Entry) =>
  Math.min(
    getEntryAmount(entry),
    Math.max(0, entry.amountPaid && entry.amountPaid > 0 ? entry.amountPaid : entry.paid ? getEntryAmount(entry) : 0),
  )

const getEntryOutstandingAmount = (entry: Entry) =>
  Math.max(0, Math.round((getEntryAmount(entry) - getEntryPaidAmount(entry)) * 100) / 100)

interface ReportViewProps {
  jobs: Job[]
  entries: Entry[]
  onAddForDate?: (date: string) => void
  onPayClient?: (client: string) => void
}

type Period = 'last7' | 'last30' | 'week' | 'month' | 'quarter' | 'semester' | 'year' | 'custom'

interface JobChartTooltipProps {
  active?: boolean
  payload?: Array<{
    value?: number
    payload?: {
      name?: string
      value?: number
      color?: string
    }
  }>
}

const JobChartTooltip = ({ active, payload }: JobChartTooltipProps) => {
  const item = payload?.[0]?.payload
  if (!active || !item) return null

  return (
    <div className="chart-touch-tooltip min-w-36 rounded-2xl border border-border/90 bg-card px-3 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
      <p className="mb-1 text-xs font-bold" style={{ color: item.color || 'var(--foreground)' }}>
        {item.name || 'Lavoro'}
      </p>
      <p className="text-base font-black text-foreground">
        {formatCurrency(Number(payload[0].value ?? item.value ?? 0))}
      </p>
    </div>
  )
}

/**
 * Reporting page for date-range and job filters, charts, client/job summaries,
 * calendar drill-down, message previews, CSV export and printable/PDF reports.
 * It calculates summaries from the supplied entries without persisting them.
 */
export const ReportView: React.FC<ReportViewProps> = ({ jobs, entries, onAddForDate, onPayClient }) => {
  const [reportView, setReportView] = useState<'dashboard' | 'detail'>(() =>
    localStorage.getItem('workflow-report-view') === 'dashboard' ? 'dashboard' : 'detail',
  )
  const [goals] = useState(() => loadGoals())
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => toIsoDate(new Date()))
  const [dashboardMonthOffset, setDashboardMonthOffset] = useState(0)
  const [period, setPeriod] = useState<Period>('last30')
  const [offset, setOffset] = useState(0)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [filter, setFilter] = useState('all')
  const [groupSameName, setGroupSameName] = useState(() =>
    localStorage.getItem('workflow-report-group-same-name') === 'true',
  )
  const [onlyUnpaid, setOnlyUnpaid] = useState(() =>
    localStorage.getItem('workflow-report-only-unpaid') !== 'false',
  )
  const [includeHeader, setIncludeHeader] = useState(() =>
    localStorage.getItem('report_include_header') === 'true',
  )
  const [showMessagePreview, setShowMessagePreview] = useState(() =>
    localStorage.getItem('workflow-report-show-preview') !== 'false',
  )
  const [showEntriesList, setShowEntriesList] = useState(() =>
    localStorage.getItem('workflow-report-show-entries') === 'true',
  )
  const [pdfPage, setPdfPage] = useState(false)
  const defaultPdfOptions = {
    showAmount: true,
    showJob: true,
    showTimeRange: true,
    showWeekday: true,
    showOvertime: false,
    showRate: false,
    showNotes: true,
    showPaymentStatus: true,
    showTotals: true,
    showSignatures: false,
    showPeriod: true,
    showGeneratedDate: true,
    accentColor: '#267491',
    issuer: '',
    recipient: '',
    footerNote: '',
  }
  const [pdfOptions, setPdfOptions] = useState(() => {
    try {
      const saved = localStorage.getItem('workflow-pdf-options')
      if (saved) return { ...defaultPdfOptions, ...(JSON.parse(saved) as Partial<typeof defaultPdfOptions>) }
    } catch {
      // ignore invalid JSON
    }
    return defaultPdfOptions
  })
  const [customPdfTitle, setCustomPdfTitle] = useState('')

  const updatePdfOption = <K extends keyof typeof pdfOptions>(key: K, value: (typeof pdfOptions)[K]) => {
    setPdfOptions((current) => {
      const next = { ...current, [key]: value }
      localStorage.setItem('workflow-pdf-options', JSON.stringify(next))
      return next
    })
  }

  const applyPdfPreset = (preset: 'full' | 'timesheet') => {
    setPdfOptions((current) => {
      const next = preset === 'timesheet'
        ? { ...current, showAmount: false, showRate: false, showPaymentStatus: false, showSignatures: true, showTotals: true }
        : { ...current, showAmount: true, showPaymentStatus: true, showSignatures: false, showTotals: true }
      localStorage.setItem('workflow-pdf-options', JSON.stringify(next))
      return next
    })
  }
  const [headerTemplate, setHeaderTemplate] = useState(
    localStorage.getItem('report_header_template') ?? 'Riepilogo {cliente} · {periodo}',
  )
  const [totalTemplate, setTotalTemplate] = useState(
    localStorage.getItem('tpl_tot') || localStorage.getItem('report_total_template') || 'Totale: {ore} = {euro}'
  )

  useEffect(() => {
    const selectedMonth = new Date()
    selectedMonth.setMonth(selectedMonth.getMonth() + dashboardMonthOffset)
    const year = selectedMonth.getFullYear()
    const month = String(selectedMonth.getMonth() + 1).padStart(2, '0')
    setSelectedCalendarDate(`${year}-${month}-01`)
  }, [dashboardMonthOffset])

  const getRollingRange = (days: number): [string, string] => {
    const end = new Date()
    const start = new Date(end)
    start.setDate(end.getDate() - (days - 1))
    return [toIsoDate(start), toIsoDate(end)]
  }
  const [startDate, endDate] = period === 'last7'
    ? getRollingRange(7)
    : period === 'last30'
      ? getRollingRange(30)
      : getPeriodRange(period, offset, customFrom, customTo)

  const getJob = (id: string): Job =>
    jobs.find((j) => j.id === id) || { id: '', name: '?', client: '', rate: 0, color: getDefaultJobColor(0) }

  // Filtro temporale ed entità
  const filteredEntries = entries
    .filter((e) => {
      const matchDate = e.date >= startDate && e.date <= endDate
      if (!matchDate) return false
      if (onlyUnpaid && getEntryOutstandingAmount(e) <= 0) return false
      if (filter === 'all') return true
      if (filter.startsWith('j:')) return e.jobId === filter.slice(2)
      if (filter.startsWith('c:')) return getJob(e.jobId).client === filter.slice(2)
      return true
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))

  const totalMinutes = filteredEntries.reduce((acc, cur) => acc + cur.minutes + cur.overtimeMinutes, 0)
  const totalPay = filteredEntries.reduce((acc, cur) => acc + (onlyUnpaid ? getEntryOutstandingAmount(cur) : getEntryAmount(cur)), 0)
  // Ripartizione per lavoro/cliente
  const breakdown: Record<string, number> = {}
  const breakdownColors: Record<string, string> = {}
  filteredEntries.forEach((e) => {
    const j = getJob(e.jobId)
    const key = groupSameName ? j.name : `${j.name}${j.client ? ` · ${j.client}` : ''}`
    breakdown[key] = (breakdown[key] || 0) + (onlyUnpaid ? getEntryOutstandingAmount(e) : getEntryAmount(e))
    breakdownColors[key] = j.color || getDefaultJobColor(jobs.indexOf(j))
  })

  const trendData = useMemo(() => {
    const grouped = new Map<string, { hours: number; earnings: number }>()
    filteredEntries.forEach((entry) => {
      const current = grouped.get(entry.date) ?? { hours: 0, earnings: 0 }
      const minutes = entry.minutes + entry.overtimeMinutes
      current.hours += minutes / 60
      current.earnings += onlyUnpaid ? getEntryOutstandingAmount(entry) : getEntryAmount(entry)
      grouped.set(entry.date, current)
    })
    return Array.from(grouped.entries())
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([date, values]) => ({
        date: new Date(`${date}T12:00:00`).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' }),
        hours: Number(values.hours.toFixed(2)),
        earnings: Number(values.earnings.toFixed(2)),
      }))
  }, [filteredEntries, onlyUnpaid])

  const breakdownData = Object.entries(breakdown)
    .map(([name, value]) => ({
      name,
      value: Number(value.toFixed(2)),
      color: breakdownColors[name] || '#7aa6bd',
    }))
    .sort((first, second) => second.value - first.value)
    .slice(0, 6)

  const comparison = useMemo(() => {
    const start = new Date(`${startDate}T12:00:00`)
    const end = new Date(`${endDate}T12:00:00`)
    const dayCount = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1)
    const previousEnd = new Date(start)
    previousEnd.setDate(previousEnd.getDate() - 1)
    const previousStart = new Date(previousEnd)
    previousStart.setDate(previousStart.getDate() - dayCount + 1)
    const previousFrom = toIsoDate(previousStart)
    const previousTo = toIsoDate(previousEnd)
    const previousEntries = entries.filter((entry) =>
      entry.date >= previousFrom
      && entry.date <= previousTo
      && (!onlyUnpaid || getEntryOutstandingAmount(entry) > 0),
    )
    const previousPay = previousEntries.reduce((sum, entry) =>
      sum + (onlyUnpaid ? getEntryOutstandingAmount(entry) : getEntryAmount(entry)),
    0)
    const variation = previousPay > 0 ? ((totalPay - previousPay) / previousPay) * 100 : totalPay > 0 ? 100 : 0
    return { previousPay, variation }
  }, [entries, endDate, onlyUnpaid, startDate, totalPay])

  const dashboard = useMemo(() => {
    const now = new Date()
    now.setMonth(now.getMonth() + dashboardMonthOffset)
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 12)
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 12)
    const monthFrom = toIsoDate(monthStart)
    const monthTo = toIsoDate(monthEnd)
    const monthEntries = entries.filter((entry) => entry.date >= monthFrom && entry.date <= monthTo)
    const monthMinutes = monthEntries.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
    const monthPay = monthEntries.reduce((sum, entry) =>
      sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate),
    0)
    const paidPay = monthEntries.reduce((sum, entry) => sum + getEntryPaidAmount(entry), 0)
    const workdays = new Set(monthEntries.map((entry) => entry.date)).size

    const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 12)
    const previousEnd = new Date(now.getFullYear(), now.getMonth(), 0, 12)
    const previousEntries = entries.filter((entry) =>
      entry.date >= toIsoDate(previousStart) &&
      entry.date <= toIsoDate(previousEnd),
    )
    const previousPay = previousEntries.reduce((sum, entry) =>
      sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate),
    0)
    const previousMinutes = previousEntries.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
    const earningsVariation = previousPay > 0 ? ((monthPay - previousPay) / previousPay) * 100 : monthPay > 0 ? 100 : 0
    const hoursVariation = previousMinutes > 0
      ? ((monthMinutes - previousMinutes) / previousMinutes) * 100
      : monthMinutes > 0 ? 100 : 0

    const weekly = new Map<number, { hours: number; earnings: number }>()
    monthEntries.forEach((entry) => {
      const date = new Date(`${entry.date}T12:00:00`)
      const week = Math.ceil((date.getDate() + new Date(date.getFullYear(), date.getMonth(), 1).getDay()) / 7)
      const current = weekly.get(week) ?? { hours: 0, earnings: 0 }
      current.hours += (entry.minutes + entry.overtimeMinutes) / 60
      current.earnings += (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
      weekly.set(week, current)
    })
    const weeklyData = Array.from(weekly.entries())
      .sort(([first], [second]) => first - second)
      .map(([week, values]) => ({
        week: `Sett. ${week}`,
        hours: Number(values.hours.toFixed(2)),
        earnings: Number(values.earnings.toFixed(2)),
      }))

    const remainingDays = Math.max(1, monthEnd.getDate() - now.getDate() + 1)
    const remainingHours = Math.max(0, (goals.monthlyHours * 60 - monthMinutes) / 60)
    const remainingEarnings = Math.max(0, goals.monthlyEarnings - monthPay)

    const jobProgress = jobs.map((job) => {
      const target = goals.jobMonthlyEarnings[job.id] ?? 0
      const pay = monthEntries
        .filter((entry) => entry.jobId === job.id)
        .reduce((sum, entry) => sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate), 0)
      return { id: job.id, name: job.name, client: job.client, color: job.color, target, pay }
    }).filter((item) => item.target > 0)

    const jobBreakdown = jobs.map((job) => {
      const value = monthEntries
        .filter((entry) => entry.jobId === job.id)
        .reduce((sum, entry) => sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate), 0)
      return {
        name: job.client ? `${job.name} · ${job.client}` : job.name,
        value: Number(value.toFixed(2)),
        color: job.color || getDefaultJobColor(jobs.indexOf(job)),
      }
    }).filter((item) => item.value > 0).sort((first, second) => second.value - first.value)

    return {
      monthEntries,
      monthMinutes,
      monthPay,
      averageHoursPerDay: workdays > 0 ? monthMinutes / 60 / workdays : 0,
      forecastPay: (() => {
        const previousMonthTotals: number[] = []
        for (let offset = 1; offset <= 3; offset += 1) {
          const start = new Date(now.getFullYear(), now.getMonth() - offset, 1, 12)
          const end = new Date(now.getFullYear(), now.getMonth() - offset + 1, 0, 12)
          const historyEntries = entries.filter((entry) =>
            entry.date >= toIsoDate(start) &&
            entry.date <= toIsoDate(end),
          )
          previousMonthTotals.push(historyEntries.reduce((sum, entry) =>
            sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate),
          0))
        }
        const available = previousMonthTotals.filter((value) => value > 0)
        return available.length > 0
          ? available.reduce((sum, value) => sum + value, 0) / available.length
          : monthPay
      })(),
      paidPay,
      outstandingPay: Math.max(0, monthPay - paidPay),
      workdays,
      earningsVariation,
      hoursVariation,
      previousMinutes,
      weeklyData,
      remainingDays,
      remainingHours,
      remainingEarnings,
      jobProgress,
      jobBreakdown,
      monthLabel: now.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }),
      weekRemainingHours: (() => {
        const monday = new Date(now)
        monday.setHours(12, 0, 0, 0)
        monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
        const sunday = new Date(monday)
        sunday.setDate(sunday.getDate() + 6)
        const weeklyEntries = entries.filter((entry) =>
          entry.date >= toIsoDate(monday) &&
          entry.date <= toIsoDate(sunday),
        )
        const weeklyMinutes = weeklyEntries.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
        const remainingDays = Math.max(1, 7 - ((now.getDay() + 6) % 7))
        return {
          remainingHours: Math.max(0, goals.weeklyHours - weeklyMinutes / 60),
          perDay: Math.max(0, (goals.weeklyHours - weeklyMinutes / 60) / remainingDays),
          completed: weeklyMinutes / 60 >= goals.weeklyHours,
        }
      })(),
      topClient: (() => {
        const totals = new Map<string, number>()
        monthEntries.forEach((entry) => {
          const client = getJob(entry.jobId).client || 'Nessun cliente'
          const amount = (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
          totals.set(client, (totals.get(client) ?? 0) + amount)
        })
        return Array.from(totals.entries()).sort(([, first], [, second]) => second - first)[0] ?? null
      })(),
      topJob: (() => {
        const totals = new Map<string, { name: string; amount: number }>()
        monthEntries.forEach((entry) => {
          const job = getJob(entry.jobId)
          const amount = (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
          const current = totals.get(entry.jobId) ?? { name: job.client ? `${job.name} · ${job.client}` : job.name, amount: 0 }
          current.amount += amount
          totals.set(entry.jobId, current)
        })
        return Array.from(totals.values()).sort((first, second) => second.amount - first.amount)[0] ?? null
      })(),
      bestMonth: (() => {
        const totals = new Map<string, number>()
        entries.forEach((entry) => {
          const month = entry.date.slice(0, 7)
          const amount = (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
          totals.set(month, (totals.get(month) ?? 0) + amount)
        })
        const best = Array.from(totals.entries()).sort(([, first], [, second]) => second - first)[0]
        if (!best) return null
        const [year, month] = best[0].split('-').map(Number)
        return {
          label: new Date(year, month - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }),
          amount: best[1],
        }
      })(),
    }
  }, [dashboardMonthOffset, entries, goals, jobs])

  // Generatore testo messaggio
  const buildMessage = (targetEntries: Entry[], clientLabel?: string) => {
    const entryClients = Array.from(new Set(targetEntries.map((entry) => {
      const job = getJob(entry.jobId)
      return job.client || job.name || 'Nessun cliente'
    })))
    const resolvedClient = clientLabel
      || (filter.startsWith('c:') ? filter.slice(2) : entryClients.length === 1 ? entryClients[0] : 'tutti i clienti')
    const periodLabel = `${formatDateItalian(startDate)} – ${formatDateItalian(endDate)}`
    const headerLine = includeHeader && headerTemplate.trim()
      ? headerTemplate.trim().replaceAll('{cliente}', resolvedClient).replaceAll('{periodo}', periodLabel)
      : ''

    const rowTemplate = (localStorage.getItem('tpl_row') || '{giorno} {data}: {da}–{a} ({ore}) → {euro}')
      .replace('({ore} h)', '({ore})')
    const lines = targetEntries.map((e) => {
      const d = new Date(e.date + 'T12:00:00')
      const j = getJob(e.jobId)
      const dayName = DAY_NAMES[d.getDay()]
      const dateFormatted = formatDateItalian(e.date)
      const hours = formatDuration(e.minutes)
      const euro = formatCurrency(getEntryAmount(e))
      const overtime = e.overtimeMinutes ? ` + ${formatDuration(e.overtimeMinutes)} extra` : ''
      const note = e.note?.trim() ? `\nNota: ${e.note.trim()}` : ''
      const rowText = rowTemplate.replace(/\{(\w+)\}/g, (_, k) => {
        const map: Record<string, string> = {
          giorno: dayName,
          data: dateFormatted,
          ore: `${hours}${overtime}`,
          da: e.start,
          a: e.end,
          euro,
          tariffa: `${formatCurrency(e.rate)}/h`,
          tariffaExtra: `${formatCurrency(e.overtimeRate || e.rate)}/h`,
          lavoro: j.name,
          cliente: j.client,
        }
        return map[k] ?? `{${k}}`
      })
      return `${rowText}${note}`
    })
    const targetMinutes = targetEntries.reduce((acc, cur) => acc + cur.minutes + cur.overtimeMinutes, 0)
    const targetPay = targetEntries.reduce((acc, cur) => acc + getEntryAmount(cur), 0)
    const totalLine = totalTemplate
      .replaceAll('{ore}', formatDuration(targetMinutes))
      .replaceAll('{euro}', formatCurrency(targetPay))
    return `${headerLine ? `${headerLine}\n\n` : ''}${lines.join('\n')}\n\n${totalLine}`
  }

  const handleCopy = (targetEntries = filteredEntries, label?: string) => {
    navigator.clipboard.writeText(buildMessage(targetEntries, label))
    toast.success(label ? `Riepilogo ${label} copiato!` : 'Riepilogo copiato!')
  }

  const handleWhatsApp = (targetEntries = filteredEntries, label?: string) => {
    window.open(`https://wa.me/?text=${encodeURIComponent(buildMessage(targetEntries, label))}`, '_blank')
  }

  const clientGroups = useMemo(() => {
    const groups = new Map<string, { client: string; entries: Entry[]; minutes: number; pay: number }>()
    filteredEntries.forEach((entry) => {
      const job = getJob(entry.jobId)
      const clientName = job.client || job.name || 'Nessun cliente'
      const current = groups.get(clientName) ?? { client: clientName, entries: [], minutes: 0, pay: 0 }
      current.entries.push(entry)
      current.minutes += entry.minutes + entry.overtimeMinutes
      current.pay += onlyUnpaid ? getEntryOutstandingAmount(entry) : getEntryAmount(entry)
      groups.set(clientName, current)
    })
    return Array.from(groups.values()).sort((first, second) => second.pay - first.pay)
  }, [filteredEntries, jobs, onlyUnpaid])

  const handleExportCsv = () => {
    const rows = filteredEntries.map((entry) => {
      const job = getJob(entry.jobId)
      return [
        entry.date,
        entry.start,
        entry.end,
        job.name,
        job.client,
        (entry.minutes / 60).toFixed(2),
        (entry.overtimeMinutes / 60).toFixed(2),
        getEntryAmount(entry).toFixed(2),
        getEntryPaidAmount(entry).toFixed(2),
        getEntryOutstandingAmount(entry).toFixed(2),
        entry.note ?? '',
      ]
    })
    const clientSummary = clientGroups.map((group) => [
      group.client,
      String(group.entries.length),
      (group.minutes / 60).toFixed(2),
      group.pay.toFixed(2),
      group.entries.reduce((sum, entry) => sum + getEntryPaidAmount(entry), 0).toFixed(2),
      group.entries.reduce((sum, entry) => sum + getEntryOutstandingAmount(entry), 0).toFixed(2),
    ])
    const csv = buildReportCsv(rows, clientSummary, startDate, endDate)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `workflow-report-${startDate}-${endDate}.csv`
    link.click()
    URL.revokeObjectURL(url)
    toast.success('Report CSV esportato')
  }

  const getDefaultPdfTitle = () => {
    const uniqueJobsInReport = Array.from(new Set(filteredEntries.map((entry) => entry.jobId))).map((id) => getJob(id))
    if (uniqueJobsInReport.length === 1) {
      const j = uniqueJobsInReport[0]
      return j.client ? `Foglio presenze - ${j.name} - ${j.client}` : `Foglio presenze - ${j.name}`
    }
    const uniqueClientsInReport = Array.from(new Set(uniqueJobsInReport.map((j) => j.client).filter(Boolean)))
    if (uniqueClientsInReport.length === 1) {
      return `Foglio presenze - ${uniqueClientsInReport[0]}`
    }
    if (filter.startsWith('j:')) {
      const j = getJob(filter.slice(2))
      return j.client ? `Foglio presenze - ${j.name} - ${j.client}` : `Foglio presenze - ${j.name}`
    }
    if (filter.startsWith('c:')) {
      return `Foglio presenze - ${filter.slice(2)}`
    }
    return 'Foglio presenze'
  }

  const openPdfPage = () => {
    setCustomPdfTitle(getDefaultPdfTitle())
    setPdfPage(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleExportPdf = () => {
    const win = window.open('', '_blank')
    if (!win) {
      toast.error('Consenti i pop-up per generare il PDF')
      return
    }
    const escapeHtml = (value: string) =>
      value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')

    const docTitle = customPdfTitle.trim() || getDefaultPdfTitle()
    const paidTotal = filteredEntries.reduce((sum, entry) => sum + getEntryPaidAmount(entry), 0)
    const unpaidTotal = filteredEntries.reduce((sum, entry) => sum + getEntryOutstandingAmount(entry), 0)
    const pdfGrossTotal = filteredEntries.reduce((sum, entry) => sum + getEntryAmount(entry), 0)
    const totalRegularMinutes = filteredEntries.reduce((sum, entry) => sum + entry.minutes, 0)
    const totalOvertimeMinutes = filteredEntries.reduce((sum, entry) => sum + entry.overtimeMinutes, 0)

    const headers = [
      '<th>Data</th>',
      pdfOptions.showTimeRange ? '<th>Orario</th>' : '',
      pdfOptions.showJob ? '<th>Attività</th>' : '',
      pdfOptions.showOvertime ? '<th>Ore</th><th>Extra</th>' : '<th>Durata</th>',
      pdfOptions.showAmount && pdfOptions.showRate ? '<th style="text-align:right;">Tariffa</th>' : '',
      pdfOptions.showNotes ? '<th>Note</th>' : '',
      pdfOptions.showPaymentStatus ? '<th>Pagamento</th>' : '',
      pdfOptions.showAmount ? '<th style="text-align:right;">Importo</th>' : '',
    ].filter(Boolean).join('')

    const colCount =
      1
      + Number(pdfOptions.showTimeRange)
      + Number(pdfOptions.showJob)
      + (pdfOptions.showOvertime ? 2 : 1)
      + Number(pdfOptions.showAmount && pdfOptions.showRate)
      + Number(pdfOptions.showNotes)
      + Number(pdfOptions.showPaymentStatus)
      + Number(pdfOptions.showAmount)

    const rowsHtml = filteredEntries
      .map((entry) => {
        const job = getJob(entry.jobId)
        const amount = onlyUnpaid ? getEntryOutstandingAmount(entry) : getEntryAmount(entry)
        const received = getEntryPaidAmount(entry)
        const d = new Date(`${entry.date}T12:00:00`)
        const dateLabel = pdfOptions.showWeekday
          ? `${DAY_NAMES[d.getDay()].slice(0, 3)} ${formatDateItalian(entry.date)}`
          : formatDateItalian(entry.date)
        const paymentBadge = amount <= 0
          ? '<span class="badge badge-muted">Non retribuito</span>'
          : received >= getEntryAmount(entry)
            ? `<span class="badge badge-paid">Pagato${entry.paidAt ? ` il ${escapeHtml(formatDateItalian(entry.paidAt.slice(0, 10)))}` : ''}${entry.paymentMethod ? ` · ${escapeHtml(entry.paymentMethod)}` : ''}</span>`
            : received > 0
              ? `<span class="badge badge-pending">Parziale · ricevuti ${escapeHtml(formatCurrency(received))} · residuo ${escapeHtml(formatCurrency(getEntryOutstandingAmount(entry)))}</span>`
              : '<span class="badge badge-pending">Da pagare</span>'

        const durationCells = pdfOptions.showOvertime
          ? `<td class="nowrap">${escapeHtml(formatDuration(entry.minutes))}</td><td class="nowrap">${entry.overtimeMinutes ? escapeHtml(formatDuration(entry.overtimeMinutes)) : '—'}</td>`
          : `<td class="nowrap">${escapeHtml(formatDuration(entry.minutes))}${entry.overtimeMinutes ? `<span class="sub"> + ${escapeHtml(formatDuration(entry.overtimeMinutes))} extra</span>` : ''}</td>`

        return `
          <tr>
            <td class="nowrap">${escapeHtml(dateLabel)}</td>
            ${pdfOptions.showTimeRange ? `<td class="nowrap">${escapeHtml(`${entry.start}–${entry.end}`)}</td>` : ''}
            ${pdfOptions.showJob ? `<td><strong>${escapeHtml(job.name)}</strong></td>` : ''}
            ${durationCells}
            ${pdfOptions.showAmount && pdfOptions.showRate ? `<td class="nowrap" style="text-align:right;">${escapeHtml(formatCurrency(entry.rate))}/h</td>` : ''}
            ${pdfOptions.showNotes ? `<td>${escapeHtml(entry.note?.trim() || '—')}</td>` : ''}
            ${pdfOptions.showPaymentStatus ? `<td>${paymentBadge}</td>` : ''}
            ${pdfOptions.showAmount ? `<td class="nowrap" style="text-align:right;font-weight:700;">${escapeHtml(formatCurrency(amount))}</td>` : ''}
          </tr>
        `
      })
      .join('')

    win.document.write(`<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; color: #18303d; margin: 0; padding: 15mm 16mm; background: #fff; }
    .header { border-bottom: 2px solid ${escapeHtml(pdfOptions.accentColor)}; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
    h1 { margin: 0; font-size: 20px; font-weight: 800; color: #0f2532; letter-spacing: -0.02em; }
    .meta { color: #526775; font-size: 12px; margin-top: 4px; }
    .parties { text-align: right; font-size: 11.5px; color: #365060; line-height: 1.45; }
    .parties strong { color: #0f2532; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th, td { border-bottom: 1px solid #e2eaef; padding: 8px 7px; text-align: left; vertical-align: middle; }
    th { background: #f3f7fa; font-weight: 700; color: #365060; text-transform: uppercase; font-size: 10px; letter-spacing: 0.04em; }
    tbody tr:nth-child(even) { background: #fafcfd; }
    .nowrap { white-space: nowrap; }
    .sub { color: #607080; font-size: 10.5px; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; white-space: nowrap; }
    .badge-paid { background: #dff3ea; color: #176b52; }
    .badge-pending { background: #fef3c7; color: #92400e; }
    .badge-muted { background: #eef2f5; color: #526775; }
    .summary { margin-top: 18px; display: flex; justify-content: flex-end; gap: 12px; flex-wrap: wrap; }
    .summary-box { border: 1px solid #d8e2e8; border-radius: 10px; padding: 10px 14px; min-width: 115px; background: #f8fbfd; }
    .summary-label { font-size: 10px; text-transform: uppercase; color: #526775; font-weight: 700; letter-spacing: 0.04em; }
    .summary-value { font-size: 16px; font-weight: 800; color: #0f2532; margin-top: 2px; }
    .summary-value.accent { color: ${escapeHtml(pdfOptions.accentColor)}; }
    .signatures { margin-top: 34px; display: grid; grid-template-columns: 1fr 1fr; gap: 36px; }
    .sig-line { border-top: 1px solid #94a3b8; padding-top: 6px; font-size: 11px; color: #526775; text-align: center; }
    .footer-note { margin-top: 20px; padding-top: 10px; border-top: 1px dashed #d8e2e8; font-size: 11px; color: #526775; white-space: pre-wrap; }
    .gen-date { margin-top: 14px; font-size: 10px; color: #94a3b8; text-align: right; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${escapeHtml(docTitle)}</h1>
      ${pdfOptions.showPeriod ? `<div class="meta">Periodo: ${escapeHtml(formatDateItalian(startDate))} – ${escapeHtml(formatDateItalian(endDate))}${onlyUnpaid ? ' · Solo ore da pagare' : ''}</div>` : ''}
    </div>
    ${(pdfOptions.issuer.trim() || pdfOptions.recipient.trim()) ? `
    <div class="parties">
      ${pdfOptions.issuer.trim() ? `<div><strong>Da:</strong> ${escapeHtml(pdfOptions.issuer.trim())}</div>` : ''}
      ${pdfOptions.recipient.trim() ? `<div><strong>A:</strong> ${escapeHtml(pdfOptions.recipient.trim())}</div>` : ''}
    </div>` : ''}
  </div>
  <table>
    <thead>
      <tr>${headers}</tr>
    </thead>
    <tbody>
      ${rowsHtml || `<tr><td colspan="${colCount}" style="text-align:center;color:#607080;padding:18px;">Nessuna registrazione nel periodo</td></tr>`}
    </tbody>
  </table>
  ${pdfOptions.showTotals ? `
  <div class="summary">
    ${pdfOptions.showOvertime ? `
    <div class="summary-box">
      <div class="summary-label">Ore ordinarie</div>
      <div class="summary-value">${escapeHtml(formatDuration(totalRegularMinutes))}</div>
    </div>
    <div class="summary-box">
      <div class="summary-label">Straordinari</div>
      <div class="summary-value">${escapeHtml(formatDuration(totalOvertimeMinutes))}</div>
    </div>` : ''}
    <div class="summary-box">
      <div class="summary-label">Ore totali</div>
      <div class="summary-value">${escapeHtml(formatDuration(totalMinutes))}</div>
    </div>
    ${pdfOptions.showAmount && pdfOptions.showPaymentStatus && paidTotal > 0 ? `
    <div class="summary-box">
      <div class="summary-label">Già pagato</div>
      <div class="summary-value">${escapeHtml(formatCurrency(paidTotal))}</div>
    </div>
    <div class="summary-box">
      <div class="summary-label">Da ricevere</div>
      <div class="summary-value">${escapeHtml(formatCurrency(unpaidTotal))}</div>
    </div>` : ''}
    ${pdfOptions.showAmount ? `
    <div class="summary-box">
      <div class="summary-label">Totale</div>
      <div class="summary-value accent">${escapeHtml(formatCurrency(pdfGrossTotal))}</div>
    </div>` : ''}
  </div>` : ''}
  ${pdfOptions.showSignatures ? `
  <div class="signatures">
    <div class="sig-line">Firma lavoratore</div>
    <div class="sig-line">Firma datore di lavoro / cliente</div>
  </div>` : ''}
  ${pdfOptions.footerNote.trim() ? `<div class="footer-note">${escapeHtml(pdfOptions.footerNote.trim())}</div>` : ''}
  ${pdfOptions.showGeneratedDate ? `<div class="gen-date">Documento generato il ${escapeHtml(formatDateItalian(toIsoDate(new Date())))}</div>` : ''}
</body>
</html>`)
    win.document.close()
    win.focus()
    win.print()
  }

  const uniqueClients = Array.from(new Set(jobs.map((j) => j.client).filter(Boolean)))

  if (pdfPage) {
    return (
      <div className="view-enter space-y-4 pb-24">
        <button type="button" onClick={() => setPdfPage(false)} className="flex min-h-10 items-center gap-2 rounded-xl text-sm font-semibold text-muted-foreground transition-colors hover:text-primary">
          <ArrowLeft className="h-4 w-4" /> Torna al report
        </button>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Esportazione</p>
          <h2 className="text-2xl font-black tracking-tight">Genera PDF</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {filteredEntries.length} {filteredEntries.length === 1 ? 'registrazione' : 'registrazioni'} · {formatDuration(totalMinutes)}{pdfOptions.showAmount ? ` · ${formatCurrency(totalPay)}` : ''}
          </p>
        </div>

        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Filtri dati</p>
            <div className="grid grid-cols-4 gap-1 rounded-[13px] bg-muted/60 p-1">
              {[
                ['last7', '7 giorni'],
                ['last30', '30 giorni'],
                ['week', 'Settimana'],
                ['month', 'Mese'],
                ['quarter', 'Trim.'],
                ['semester', 'Sem.'],
                ['year', 'Anno'],
                ['custom', 'Date'],
              ].map(([p, label]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setPeriod(p as Period)
                    setOffset(0)
                  }}
                  className={`rounded-[10px] px-1 py-1.5 text-[11px] font-semibold whitespace-nowrap transition-all ${
                    period === p ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {period === 'custom' ? (
              <div className="flex gap-2">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="flex-1 rounded-[12px] border border-border bg-card px-3 py-2 text-xs"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="flex-1 rounded-[12px] border border-border bg-card px-3 py-2 text-xs"
                />
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Button variant="outline" size="icon" className="h-8 w-8 rounded-full" onClick={() => setOffset((o) => o - 1)}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-xs font-semibold text-muted-foreground">
                    {formatDateItalian(startDate)} – {formatDateItalian(endDate)}
                  </span>
                  <Button variant="outline" size="icon" className="h-8 w-8 rounded-full" onClick={() => setOffset((o) => o + 1)}>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPeriod('month')
                    setOffset(-1)
                  }}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
                    period === 'month' && offset === -1
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'border border-border/80 bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Mese scorso
                </button>
              </div>
            )}
            <Select
              value={filter}
              onChange={(nextFilter) => {
                setFilter(nextFilter)
                if (nextFilter.startsWith('j:')) {
                  const j = getJob(nextFilter.slice(2))
                  setCustomPdfTitle(j.client ? `Foglio presenze - ${j.name} - ${j.client}` : `Foglio presenze - ${j.name}`)
                } else if (nextFilter.startsWith('c:')) {
                  setCustomPdfTitle(`Foglio presenze - ${nextFilter.slice(2)}`)
                } else {
                  setCustomPdfTitle('Foglio presenze')
                }
              }}
              options={[
                { value: 'all', label: 'Tutti i lavori' },
                ...jobs.map((j) => ({ value: `j:${j.id}`, label: `${j.name} ${j.client ? `· ${j.client}` : ''}` })),
                ...uniqueClients.map((c) => ({ value: `c:${c}`, label: `Cliente: ${c}` })),
              ]}
            />
            <label className="flex cursor-pointer items-center justify-between gap-3 pt-1 text-xs font-medium text-foreground">
              <span>Solo ore ancora da pagare</span>
              <input
                type="checkbox"
                checked={onlyUnpaid}
                onChange={(event) => {
                  const checked = event.target.checked
                  setOnlyUnpaid(checked)
                  localStorage.setItem('workflow-report-only-unpaid', String(checked))
                }}
                className="sr-only"
              />
              <span className="ios-switch-track" aria-hidden="true"><span className="ios-switch-thumb" /></span>
            </label>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => applyPdfPreset('full')}
            className={`rounded-[14px] border px-3 py-2.5 text-left text-xs transition-all active:scale-[0.98] ${
              pdfOptions.showAmount ? 'border-primary bg-primary/10 text-foreground' : 'border-border/80 bg-card text-muted-foreground'
            }`}
          >
            <span className="block font-bold">Con importi</span>
            <span className="text-[10px] opacity-80">Compensi e stato pagamenti</span>
          </button>
          <button
            type="button"
            onClick={() => applyPdfPreset('timesheet')}
            className={`rounded-[14px] border px-3 py-2.5 text-left text-xs transition-all active:scale-[0.98] ${
              !pdfOptions.showAmount ? 'border-primary bg-primary/10 text-foreground' : 'border-border/80 bg-card text-muted-foreground'
            }`}
          >
            <span className="block font-bold">Foglio presenze</span>
            <span className="text-[10px] opacity-80">Solo ore e firme (senza €)</span>
          </button>
        </div>

        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Intestazione</p>
            <label className="block text-xs font-semibold text-muted-foreground">
              Titolo documento
              <Input className="mt-1" value={customPdfTitle} onChange={(e) => setCustomPdfTitle(e.target.value)} placeholder="Foglio presenze - Lavoro - Cliente" />
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-muted-foreground">
                Da (i tuoi dati, opzionale)
                <Input className="mt-1" value={pdfOptions.issuer} onChange={(e) => updatePdfOption('issuer', e.target.value)} placeholder="Es. Mario Rossi · CF" />
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                A (datore / cliente, opzionale)
                <Input className="mt-1" value={pdfOptions.recipient} onChange={(e) => updatePdfOption('recipient', e.target.value)} placeholder="Es. Spett.le ASD Pieris" />
              </label>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Colore accento PDF</p>
              <div className="flex gap-2">
                {['#267491', '#287c68', '#334155', '#111827'].map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => updatePdfOption('accentColor', color)}
                    className={`h-8 w-8 rounded-full border-2 transition-transform ${pdfOptions.accentColor === color ? 'scale-110 border-foreground' : 'border-transparent'}`}
                    style={{ backgroundColor: color }}
                    aria-label={`Colore PDF ${color}`}
                  />
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="divide-y divide-border/60 px-4 py-1">
            {([
              ['showAmount', 'Mostra importi e compensi (€)'],
              ['showJob', 'Mostra colonna Attività / Lavoro'],
              ['showTimeRange', 'Mostra orario (inizio – fine)'],
              ['showWeekday', 'Mostra giorno della settimana'],
              ['showOvertime', 'Colonna Straordinari separata'],
              ['showNotes', 'Mostra colonna Note'],
              ['showPaymentStatus', 'Mostra stato e data pagamento'],
              ['showTotals', 'Mostra riquadro totali in fondo'],
              ['showSignatures', 'Mostra spazio per firme'],
              ['showPeriod', 'Mostra periodo sotto al titolo'],
              ['showGeneratedDate', 'Mostra data di generazione'],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center justify-between gap-3 py-2.5 text-xs font-medium text-foreground">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={pdfOptions[key]}
                  onChange={(event) => updatePdfOption(key, event.target.checked)}
                  className="sr-only"
                />
                <span className="ios-switch-track" aria-hidden="true"><span className="ios-switch-thumb" /></span>
              </label>
            ))}
            {pdfOptions.showAmount && (
              <label className="flex cursor-pointer items-center justify-between gap-3 py-2.5 text-xs font-medium text-foreground">
                <span>Mostra colonna Tariffa oraria</span>
                <input
                  type="checkbox"
                  checked={pdfOptions.showRate}
                  onChange={(event) => updatePdfOption('showRate', event.target.checked)}
                  className="sr-only"
                />
                <span className="ios-switch-track" aria-hidden="true"><span className="ios-switch-thumb" /></span>
              </label>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <label className="block text-xs font-semibold text-muted-foreground">
              Nota a piè di pagina (opzionale)
              <Input className="mt-1" value={pdfOptions.footerNote} onChange={(e) => updatePdfOption('footerNote', e.target.value)} placeholder="Es. IBAN, note o riferimenti" />
            </label>
          </CardContent>
        </Card>

        {filteredEntries.length === 0 && (
          <div className="rounded-[14px] border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-500">
            Nessuna ora corrisponde ai filtri attuali ({formatDateItalian(startDate)} – {formatDateItalian(endDate)}{onlyUnpaid ? ', solo ore da pagare' : ''}). Torna indietro e cambia periodo o disattiva «Solo ore ancora da pagare».
          </div>
        )}

        <Button className="w-full" onClick={handleExportPdf} disabled={filteredEntries.length === 0}>
          <FileText className="mr-2 h-4 w-4" /> Genera e scarica PDF
        </Button>
      </div>
    )
  }

  return (
    <div className="view-enter space-y-3.5 pb-24">
      <div className="grid grid-cols-2 gap-1 rounded-[13px] bg-muted/60 p-1">
        {([
          ['detail', 'Dettaglio'],
          ['dashboard', 'Dashboard'],
        ] as const).map(([view, label]) => (
          <button
            key={view}
            type="button"
            onClick={() => {
              setReportView(view)
              localStorage.setItem('workflow-report-view', view)
            }}
            className={`rounded-[10px] px-3 py-2 text-xs font-semibold transition-all ${reportView === view ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {reportView === 'dashboard' ? (
        <div className="view-enter space-y-4">
          <div className="dashboard-compact space-y-3">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-xs font-semibold text-muted-foreground">Riepilogo</p>
                <h2 className="text-2xl font-black capitalize">{dashboard.monthLabel}</h2>
                <input
                  type="month"
                  aria-label="Seleziona mese dashboard"
                  value={`${new Date(new Date().setMonth(new Date().getMonth() + dashboardMonthOffset)).getFullYear()}-${String(new Date(new Date().setMonth(new Date().getMonth() + dashboardMonthOffset)).getMonth() + 1).padStart(2, '0')}`}
                  onChange={(event) => {
                    const [year, month] = event.target.value.split('-').map(Number)
                    if (!year || !month) return
                    const now = new Date()
                    setDashboardMonthOffset((year - now.getFullYear()) * 12 + (month - 1 - now.getMonth()))
                  }}
                  className="dashboard-month-picker mt-2 h-9 rounded-xl border border-border/90 bg-card px-2.5 text-xs font-bold text-foreground shadow-sm outline-none"
                />
              </div>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" className="h-9 w-9 rounded-xl" onClick={() => setDashboardMonthOffset((offset) => offset - 1)} aria-label="Mese precedente">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-9 w-9 rounded-xl" onClick={() => setDashboardMonthOffset((offset) => offset + 1)} disabled={dashboardMonthOffset >= 0} aria-label="Mese successivo">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <Card className="overflow-hidden">
              <CardContent className="p-4">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">Guadagno</p>
                    <p className="mt-1 text-3xl font-black text-success">{formatCurrency(dashboard.monthPay)}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-black ${dashboard.earningsVariation >= 0 ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive'}`}>
                    {dashboard.earningsVariation >= 0 ? '+' : ''}{dashboard.earningsVariation.toFixed(0)}%
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-success/10 px-3 py-2">
                    <p className="text-muted-foreground">Pagato</p>
                    <p className="mt-1 font-black text-success">{formatCurrency(dashboard.paidPay)}</p>
                  </div>
                  <div className="rounded-xl bg-amber-500/10 px-3 py-2">
                    <p className="text-muted-foreground">Da ricevere</p>
                    <p className="mt-1 font-black text-amber-500">{formatCurrency(dashboard.outstandingPay)}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {dashboard.jobBreakdown.length > 0 && (
              <Card className="overflow-hidden">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold">Ripartizione</p>
                      <p className="text-[10px] text-muted-foreground">Guadagno per lavoro</p>
                    </div>
                  </div>
                  <div className="mt-2 h-40">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Tooltip content={<JobChartTooltip />} isAnimationActive={false} />
                        <Pie data={dashboard.jobBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={34} outerRadius={58} paddingAngle={3} isAnimationActive>
                          {dashboard.jobBreakdown.map((item) => <Cell key={item.name} fill={item.color} />)}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="grid grid-cols-3 gap-2">
              <Card><CardContent className="p-3"><Clock3 className="h-4 w-4 text-primary" /><p className="mt-2 text-lg font-black">{formatDuration(dashboard.monthMinutes)}</p><p className="text-[10px] text-muted-foreground">Ore</p></CardContent></Card>
              <Card><CardContent className="p-3"><CalendarCheck className="h-4 w-4 text-primary" /><p className="mt-2 text-lg font-black">{dashboard.workdays}</p><p className="text-[10px] text-muted-foreground">Giorni</p></CardContent></Card>
              <Card><CardContent className="p-3"><Clock3 className="h-4 w-4 text-success" /><p className="mt-2 text-lg font-black">{dashboard.averageHoursPerDay.toFixed(1)} h</p><p className="text-[10px] text-muted-foreground">Media/giorno</p></CardContent></Card>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {dashboard.topClient && (
                <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">Cliente top</p><p className="mt-1 truncate text-sm font-black">{dashboard.topClient[0]}</p><p className="mt-1 text-xs font-bold text-success">{formatCurrency(dashboard.topClient[1])}</p></CardContent></Card>
              )}
              {dashboard.bestMonth && (
                <Card><CardContent className="p-3"><Award className="h-3.5 w-3.5 text-amber-500" /><p className="mt-1 text-[10px] text-muted-foreground">Mese migliore</p><p className="mt-1 truncate text-xs font-black capitalize">{dashboard.bestMonth.label}</p><p className="mt-1 text-xs font-bold text-success">{formatCurrency(dashboard.bestMonth.amount)}</p></CardContent></Card>
              )}
            </div>

            {(() => {
              const selected = new Date(`${selectedCalendarDate}T12:00:00`)
              const year = selected.getFullYear()
              const month = selected.getMonth()
              const firstDay = new Date(year, month, 1)
              const startOffset = (firstDay.getDay() + 6) % 7
              const daysInMonth = new Date(year, month + 1, 0).getDate()
              const entriesByDate = new Map<string, typeof dashboard.monthEntries>()
              dashboard.monthEntries.forEach((entry) => {
                const dayEntries = entriesByDate.get(entry.date) ?? []
                dayEntries.push(entry)
                entriesByDate.set(entry.date, dayEntries)
              })
              const selectedEntries = entriesByDate.get(selectedCalendarDate) ?? []
              const selectedMinutes = selectedEntries.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
              const selectedPay = selectedEntries.reduce((sum, entry) =>
                sum + (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate),
              0)
              return (
                <Card>
                  <CardContent className="p-4">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <p className="text-sm font-bold">Calendario</p>
                        <p className="text-[10px] text-muted-foreground capitalize">{selected.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</p>
                      </div>
                      <CalendarCheck className="h-5 w-5 text-primary" />
                    </div>
                    <div className="dashboard-calendar-grid grid grid-cols-7 gap-1.5 text-center">
                      {['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((day, index) => (
                        <span key={`${day}-${index}`} className="pb-1 text-[10px] font-bold text-muted-foreground">{day}</span>
                      ))}
                      {Array.from({ length: startOffset }, (_, index) => <span key={`empty-${index}`} />)}
                      {Array.from({ length: daysInMonth }, (_, index) => {
                        const day = index + 1
                        const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                        const dayEntries = entriesByDate.get(date) ?? []
                        const active = selectedCalendarDate === date
                        const dayMinutes = dayEntries.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
                        const today = new Date()
                        const isToday = date === `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
                        return (
                          <button
                            key={date}
                            type="button"
                            onClick={() => setSelectedCalendarDate(date)}
                            className={`relative flex aspect-square min-h-10 flex-col items-center justify-center rounded-[10px] text-xs font-semibold transition-[background-color,border-color,color,transform,box-shadow] duration-180 active:scale-95 ${
                              active
                                ? 'bg-primary text-primary-foreground shadow-[0_6px_16px_rgba(122,166,189,0.24)]'
                                : isToday
                                  ? 'border border-primary/70 bg-primary/10 text-primary'
                                  : dayEntries.length
                                    ? 'border border-primary/15 bg-primary/8 text-foreground'
                                    : 'text-muted-foreground hover:bg-surface-raised'
                            }`}
                            aria-label={`${day}, ${dayEntries.length} registrazioni`}
                          >
                            <span>{day}</span>
                            {dayMinutes > 0 && <span className={`absolute bottom-1 h-1 w-1 rounded-full ${active ? 'bg-primary-foreground' : 'bg-primary'}`} />}
                          </button>
                        )
                      })}
                    </div>
                    <div className="mt-4 flex items-center justify-between rounded-2xl border border-border/80 bg-background/60 px-3.5 py-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">{selected.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">{selectedEntries.length} registrazioni · {formatDuration(selectedMinutes)}</p>
                      </div>
                      <div className="ml-3 flex shrink-0 items-center gap-2">
                        <p className="text-sm font-black text-success">{formatCurrency(selectedPay)}</p>
                        <button type="button" onClick={() => onAddForDate?.(selectedCalendarDate)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-transform active:scale-95" aria-label={`Aggiungi attività il ${selected.toLocaleDateString('it-IT')}`}>
                          <Plus className="h-5 w-5" />
                        </button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })()}

            {dashboard.weeklyData.length > 0 && (
              <Card>
                <CardContent className="p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-sm font-bold">Settimane</p>
                    <p className="text-[10px] text-muted-foreground">Ore · Guadagno</p>
                  </div>
                  <div className="space-y-2.5">
                    {dashboard.weeklyData.map((week) => {
                      const maxHours = Math.max(...dashboard.weeklyData.map((item) => item.hours), 1)
                      const maxEarnings = Math.max(...dashboard.weeklyData.map((item) => item.earnings), 1)
                      return (
                        <div key={week.week} className="grid grid-cols-[42px_1fr_58px] items-center gap-2">
                          <p className="text-[10px] font-bold">{week.week.replace('Sett. ', 'S')}</p>
                          <div className="space-y-1">
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted/40"><div className="h-full rounded-full bg-primary" style={{ width: `${(week.hours / maxHours) * 100}%` }} /></div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted/40"><div className="h-full rounded-full bg-success" style={{ width: `${(week.earnings / maxEarnings) * 100}%` }} /></div>
                          </div>
                          <p className="text-right text-[10px] font-black text-success">{formatCurrency(week.earnings)}</p>
                        </div>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          </div>
      ) : (
        <>
      {/* Selettore Periodo */}
      <div className="grid grid-cols-4 gap-1 rounded-[13px] bg-muted/60 p-1">
        {[
          ['last7', '7 giorni'],
          ['last30', '30 giorni'],
          ['week', 'Settimana'],
          ['month', 'Mese'],
          ['quarter', 'Trim.'],
          ['semester', 'Sem.'],
          ['year', 'Anno'],
          ['custom', 'Date'],
        ].map(([p, label]) => (
          <button
            key={p}
            onClick={() => {
              setPeriod(p as Period)
              setOffset(0)
            }}
            className={`rounded-[10px] px-1 py-2 text-[11px] font-semibold whitespace-nowrap transition-all ${
              period === p ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Navigatore Offset o Selettore Range Custom */}
      {period === 'custom' ? (
        <div className="flex gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setCustomFrom(e.target.value)}
            className="flex-1 bg-card border border-border rounded-[12px] px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setCustomTo(e.target.value)}
            className="flex-1 bg-card border border-border rounded-[12px] px-3 py-2 text-xs"
          />
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="icon" className="h-8 w-8 rounded-full" onClick={() => setOffset((o) => o - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-xs font-semibold text-muted-foreground">
              {formatDateItalian(startDate)} – {formatDateItalian(endDate)}
            </span>
            <Button variant="outline" size="icon" className="h-8 w-8 rounded-full" onClick={() => setOffset((o) => o + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <button
            type="button"
            onClick={() => {
              setPeriod('month')
              setOffset(-1)
            }}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-all active:scale-95 ${
              period === 'month' && offset === -1
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'border border-border/80 bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            Mese scorso
          </button>
        </div>
      )}

      {/* Pillole rapide per cliente */}
      {uniqueClients.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
              filter === 'all' ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border/80 bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            Tutti
          </button>
          {uniqueClients.map((client) => {
            const active = filter === `c:${client}`
            return (
              <button
                key={client}
                type="button"
                onClick={() => setFilter(`c:${client}`)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
                  active ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border/80 bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {client}
              </button>
            )
          })}
        </div>
      )}

      {/* Filtro Lavori / Clienti */}
      <Select
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'Tutti i lavori' },
          ...jobs.map((j) => ({ value: `j:${j.id}`, label: `${j.name} ${j.client ? `· ${j.client}` : ''}` })),
          ...uniqueClients.map((c) => ({ value: `c:${c}`, label: `Cliente: ${c}` })),
        ]}
      />
      <Card>
        <CardContent className="divide-y divide-border/60 px-4 py-1">
          <label className="flex cursor-pointer items-center justify-between gap-3 py-2.5 text-xs font-medium text-foreground">
            <span>Solo ore ancora da pagare</span>
            <input
              type="checkbox"
              checked={onlyUnpaid}
              onChange={(event) => {
                const checked = event.target.checked
                setOnlyUnpaid(checked)
                localStorage.setItem('workflow-report-only-unpaid', String(checked))
              }}
              className="sr-only"
            />
            <span className="ios-switch-track" aria-hidden="true"><span className="ios-switch-thumb" /></span>
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-3 py-2.5 text-xs font-medium text-foreground">
            <span>Raggruppa nel riepilogo i lavori con lo stesso nome</span>
            <input
              type="checkbox"
              checked={groupSameName}
              onChange={(event) => {
                const checked = event.target.checked
                setGroupSameName(checked)
                localStorage.setItem('workflow-report-group-same-name', String(checked))
              }}
              className="sr-only"
            />
            <span className="ios-switch-track" aria-hidden="true"><span className="ios-switch-thumb" /></span>
          </label>
          <div className="py-2.5 space-y-2">
            <label className="flex cursor-pointer items-center justify-between gap-3 text-xs font-medium text-foreground">
              <span>Includi intestazione nel report</span>
              <input
                type="checkbox"
                checked={includeHeader}
                onChange={(event) => {
                  const checked = event.target.checked
                  setIncludeHeader(checked)
                  localStorage.setItem('report_include_header', String(checked))
                }}
                className="sr-only"
              />
              <span className="ios-switch-track" aria-hidden="true"><span className="ios-switch-thumb" /></span>
            </label>
            {includeHeader && (
              <div className="space-y-1 pt-1">
                <Input
                  id="report-header-template"
                  aria-label="Intestazione del report"
                  value={headerTemplate}
                  onChange={(event) => {
                    setHeaderTemplate(event.target.value)
                    localStorage.setItem('report_header_template', event.target.value)
                  }}
                  placeholder="Riepilogo {cliente} · {periodo}"
                  aria-describedby="report-header-hint"
                />
                <p id="report-header-hint" className="text-[11px] text-muted-foreground">
                  Usa {'{cliente}'} e {'{periodo}'} nel testo iniziale.
                </p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Invio rapido diviso per cliente */}
      {filter === 'all' && clientGroups.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {onlyUnpaid ? 'Da inviare per cliente' : 'Riepilogo per cliente'}
              </p>
              <span className="text-[11px] text-muted-foreground">{clientGroups.length} {clientGroups.length === 1 ? 'cliente' : 'clienti'}</span>
            </div>
            <div className="divide-y divide-border/60">
              {clientGroups.map((group) => (
                <div key={group.client} className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{group.client}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formatDuration(group.minutes)} · {group.entries.length} {group.entries.length === 1 ? 'voce' : 'voci'} · <span className="font-semibold text-success">{formatCurrency(group.pay)}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {onlyUnpaid && onPayClient && group.pay > 0 && (
                      <Button variant="outline" size="sm" className="h-8 rounded-full border-success/40 px-2.5 text-xs text-success hover:bg-success/10" onClick={() => onPayClient(group.client)} aria-label={`Segna pagate ${group.client}`}>
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Paga
                      </Button>
                    )}
                    <Button variant="outline" size="sm" className="h-8 rounded-full px-2.5 text-xs" onClick={() => handleCopy(group.entries, group.client)} aria-label={`Copia report ${group.client}`}>
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" className="h-8 rounded-full bg-[#25D366] px-3 text-xs font-semibold text-white hover:bg-[#20ba5a]" onClick={() => handleWhatsApp(group.entries, group.client)} aria-label={`Invia WhatsApp ${group.client}`}>
                      <Share2 className="mr-1 h-3.5 w-3.5" /> Invia
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Scheda Totali */}
      <Card className="bg-card">
        <CardContent className="p-4 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <div className="text-xs text-muted-foreground">Ore Totali</div>
              <div className="text-2xl font-black">{formatDuration(totalMinutes)}</div>
            </div>
            <div className="text-right">
              <div className="text-xs text-muted-foreground">Totale Guadagno</div>
              <div className="text-2xl font-black text-success">{formatCurrency(totalPay)}</div>
            </div>
          </div>

          {Object.keys(breakdown).length > 0 && (
            <div className="pt-2 border-t border-border space-y-1.5">
              {Object.entries(breakdown).map(([name, sum]) => (
                <div key={name} className="flex justify-between text-xs">
                  <span className="text-muted-foreground">{name}</span>
                  <span className="font-semibold">{formatCurrency(sum)}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Card className="overflow-hidden">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {comparison.variation >= 0 ? <TrendingUp className="h-4 w-4 text-success" /> : <TrendingDown className="h-4 w-4 text-destructive" />}
              Rispetto al periodo precedente
            </div>
            <p className={`mt-2 text-xl font-black ${comparison.variation >= 0 ? 'text-success' : 'text-destructive'}`}>
              {comparison.variation >= 0 ? '+' : ''}{comparison.variation.toFixed(1)}%
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">Prima: {formatCurrency(comparison.previousPay)}</p>
          </CardContent>
        </Card>
        <Card className="overflow-hidden">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Medie giornaliere</p>
            <p className="mt-2 text-xl font-black">{formatDuration(trendData.length ? Math.round(totalMinutes / trendData.length) : 0)}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">ore / giorno attivo</p>
          </CardContent>
        </Card>
      </div>

      {trendData.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold">Andamento guadagni</p>
                <p className="text-[11px] text-muted-foreground">Entrate nel periodo selezionato</p>
              </div>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
                  <defs>
                    <linearGradient id="earningsGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#79b8ad" stopOpacity={0.42} />
                      <stop offset="95%" stopColor="#79b8ad" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--border)" strokeOpacity={0.55} vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={18} />
                  <YAxis tick={{ fill: 'var(--muted)', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ stroke: 'var(--primary)', strokeOpacity: 0.35 }}
                    contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, fontSize: 12 }}
                    labelStyle={{ color: 'var(--foreground)' }}
                    itemStyle={{ color: 'var(--foreground)' }}
                    formatter={(value) => [formatCurrency(Number(value)), 'Guadagno']}
                  />
                  <Area type="monotone" dataKey="earnings" stroke="#79b8ad" strokeWidth={3} fill="url(#earningsGradient)" activeDot={{ r: 5, strokeWidth: 2, fill: '#79b8ad' }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {breakdownData.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <p className="text-sm font-bold">Guadagni per lavoro</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Scopri subito quali lavori rendono di più</p>
            <div className="mt-3 h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={breakdownData} layout="vertical" margin={{ top: 4, right: 8, bottom: 0, left: 2 }}>
                  <CartesianGrid stroke="var(--border)" strokeOpacity={0.55} vertical={false} />
                  <XAxis type="number" tick={{ fill: 'var(--muted)', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={82} tick={{ fill: 'var(--muted)', fontSize: 9 }} tickLine={false} axisLine={false} tickFormatter={(value) => String(value).slice(0, 11)} />
                  <Tooltip
                    cursor={{ fill: 'var(--primary)', fillOpacity: 0.06 }}
                    content={<JobChartTooltip />}
                    isAnimationActive={false}
                  />
                  <Bar dataKey="value" radius={[0, 8, 8, 0]} activeBar={false} isAnimationActive>
                    {breakdownData.map((item) => (
                      <Cell key={item.name} fill={item.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {breakdownData.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <p className="text-sm font-bold">Ripartizione per lavoro</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Incidenza sul guadagno totale</p>
            <div className="mt-2 h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip
                    content={<JobChartTooltip />}
                    isAnimationActive={false}
                  />
                  <Pie data={breakdownData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={38} outerRadius={64} paddingAngle={3} labelLine={false} activeShape={false} isAnimationActive>
                    {breakdownData.map((item) => (
                      <Cell key={item.name} fill={item.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              {breakdownData.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  className="chart-legend-item min-w-0 rounded-xl px-2 py-1.5 text-left text-[11px] transition-colors active:scale-[0.98]"
                  onClick={() => toast(`${item.name} · ${formatCurrency(item.value)}`, { icon: '●', style: { color: item.color } })}
                  aria-label={`${item.name}, ${formatCurrency(item.value)}`}
                >
                  <span className="block truncate font-semibold" style={{ color: item.color }}>{item.name}</span>
                  <strong className="text-foreground">{formatCurrency(item.value)}</strong>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="space-y-1.5">
            <label htmlFor="report-total-template" className="text-xs font-semibold text-muted-foreground">
              Riga finale del report
            </label>
            <Input
              id="report-total-template"
              value={totalTemplate}
              onChange={(event) => {
                setTotalTemplate(event.target.value)
                localStorage.setItem('report_total_template', event.target.value)
                localStorage.setItem('tpl_tot', event.target.value)
              }}
              placeholder="Totale: {ore} = {euro}"
              aria-describedby="report-total-hint"
            />
            <p id="report-total-hint" className="text-[11px] text-muted-foreground">
              Usa {'{ore}'} per le ore totali e {'{euro}'} per il compenso.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Lista Voci nel Periodo (collapsable, chiusa di base) */}
      <Card>
        <CardContent className="p-4">
          <button
            type="button"
            onClick={() => {
              const next = !showEntriesList
              setShowEntriesList(next)
              localStorage.setItem('workflow-report-show-entries', String(next))
            }}
            aria-expanded={showEntriesList}
            className="flex w-full items-center justify-between text-xs font-semibold text-foreground"
          >
            <span>Dettaglio voci ({filteredEntries.length})</span>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${showEntriesList ? 'rotate-180' : ''}`} />
          </button>
          {showEntriesList && (
            <div className="mt-3 divide-y divide-border border-t border-border/60 pt-1">
              {filteredEntries.length === 0 ? (
                <p className="text-xs text-center text-muted-foreground py-3">
                  {onlyUnpaid ? 'Nessuna ora da pagare nel periodo selezionato' : 'Nessuna ora nel periodo selezionato'}
                </p>
              ) : (
                filteredEntries.map((e) => {
                  const j = getJob(e.jobId)
                  const d = new Date(e.date + 'T12:00:00')
                  const amount = getEntryAmount(e)
                  return (
                    <div key={e.id} className="py-2.5 flex justify-between items-center text-xs">
                      <div className="flex min-w-0 items-start gap-2">
                        <div>
                          <div className="font-semibold">
                            {DAY_NAMES[d.getDay()]} {formatDateItalian(e.date)}
                          </div>
                          <div className="text-muted-foreground text-[11px]">
                            {e.start}–{e.end} · {formatDuration(e.minutes)}{e.overtimeMinutes ? ` + ${formatDuration(e.overtimeMinutes)} extra` : ''} · {j.name}
                            <span className="block text-muted-foreground/80">
                              {e.rate === 0 ? 'Non retribuito' : `Tariffa: ${formatCurrency(e.rate)}/h${e.overtimeMinutes ? ` · Extra: ${formatCurrency(e.overtimeRate || e.rate)}/h` : ''}`}
                            </span>
                            {e.note?.trim() && (
                              <span className="mt-1 block border-l-2 border-primary/40 pl-2 italic text-muted-foreground">
                                {e.note.trim()}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className={`font-bold text-sm ${amount === 0 ? 'text-muted-foreground text-xs' : 'text-success'}`}>
                        {amount === 0 ? 'Non retribuito' : formatCurrency(amount)}
                      </span>
                    </div>
                  )
                })
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <button
            type="button"
            onClick={() => {
              const next = !showMessagePreview
              setShowMessagePreview(next)
              localStorage.setItem('workflow-report-show-preview', String(next))
            }}
            aria-expanded={showMessagePreview}
            className="flex w-full items-center justify-between text-xs font-semibold text-foreground"
          >
            <span>Anteprima messaggio</span>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${showMessagePreview ? 'rotate-180' : ''}`} />
          </button>
          {showMessagePreview && (
            <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap rounded-[13px] border border-border/70 bg-surface-raised/60 p-3 font-sans text-xs leading-relaxed text-foreground">
              {filteredEntries.length === 0 ? 'Nessuna voce da includere nel messaggio.' : buildMessage(filteredEntries)}
            </pre>
          )}
        </CardContent>
      </Card>

      {/* Azioni Rapide Condivisione */}
      <div className="grid grid-cols-[1fr_auto_auto] gap-2">
        <Button className="flex-1 bg-[#25D366] hover:bg-[#20ba5a] text-white font-semibold flex items-center justify-center gap-2" onClick={() => handleWhatsApp()}>
          <Share2 className="h-4 w-4" /> Invia su WhatsApp
        </Button>
        <Button variant="outline" onClick={handleExportCsv} className="px-3" aria-label="Esporta report CSV">
          <Download className="h-4 w-4" />
        </Button>
        <Button variant="outline" onClick={() => handleCopy()} className="px-4" aria-label="Copia report">
          <Copy className="h-4 w-4" />
        </Button>
      </div>

      <Card>
        <CardContent className="flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-sm font-bold">Genera PDF / Foglio presenze</p>
            <p className="text-[11px] text-muted-foreground">Personalizza colonne, firme e importi prima di stampare.</p>
          </div>
          <Button variant="outline" size="sm" className="shrink-0 rounded-full" onClick={openPdfPage} aria-label="Apri generatore PDF">
            <FileText className="mr-1.5 h-4 w-4" /> Apri PDF
          </Button>
        </CardContent>
      </Card>
        </>
      )}
    </div>
  )
}

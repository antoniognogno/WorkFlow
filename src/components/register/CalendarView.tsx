/** Presents registered work in a dedicated calendar subview with date moving. */
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, MoveRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { formatCurrency, formatDuration, toIsoDate } from '@/lib/utils'

interface CalendarEntry {
  id: string
  jobId: string
  date: string
  start: string
  end: string
  minutes: number
  rate: number
  overtimeMinutes: number
  overtimeRate: number
}

interface CalendarJob {
  id: string
  name: string
  client: string
  color?: string
}

interface CalendarViewProps {
  entries: CalendarEntry[]
  jobs: CalendarJob[]
  onMoveEntry: (entry: CalendarEntry, date: string) => Promise<void | boolean>
  onBack: () => void
}

const weekdayLabels = ['L', 'M', 'M', 'G', 'V', 'S', 'D']
const calendarMonthNames = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre']
const calendarMonthStorageKey = 'workflow-calendar-month-v1'

const createMonthDate = (year: number, month: number) => {
  const date = new Date(0)
  date.setFullYear(year, month, 1)
  date.setHours(12, 0, 0, 0)
  return date
}

const getMonthValue = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

const getInitialMonth = () => {
  const savedMonth = localStorage.getItem(calendarMonthStorageKey)
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(savedMonth ?? '')
  if (match) return createMonthDate(Number(match[1]), Number(match[2]) - 1)

  const now = new Date()
  return createMonthDate(now.getFullYear(), now.getMonth())
}

const addDays = (date: Date, count: number) => {
  const next = new Date(date)
  next.setDate(next.getDate() + count)
  return next
}

export function CalendarView({ entries, jobs, onMoveEntry, onBack }: CalendarViewProps) {
  const [month, setMonth] = useState(getInitialMonth)
  const [monthPickerOpen, setMonthPickerOpen] = useState(false)
  const [monthPickerYear, setMonthPickerYear] = useState(() => String(month.getFullYear()))
  const [selectedDate, setSelectedDate] = useState<string | null>(() => {
    const now = new Date()
    const initialMonth = getInitialMonth()
    return getMonthValue(initialMonth) === getMonthValue(now) ? toIsoDate(now) : null
  })
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null)
  const [movingEntryId, setMovingEntryId] = useState<string | null>(null)
  const [targetDate, setTargetDate] = useState(selectedDate ?? toIsoDate(new Date()))
  const [saving, setSaving] = useState(false)
  const today = toIsoDate(new Date())

  const days = useMemo(() => {
    const first = new Date(month)
    first.setDate(1)
    const mondayOffset = (first.getDay() + 6) % 7
    const gridStart = addDays(first, -mondayOffset)
    return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index))
  }, [month])

  const entriesByDate = useMemo(() => {
    const grouped = new Map<string, CalendarEntry[]>()
    entries.forEach((entry) => grouped.set(entry.date, [...(grouped.get(entry.date) ?? []), entry]))
    return grouped
  }, [entries])
  const legendJobs = useMemo(() => {
    const monthKey = toIsoDate(month).slice(0, 7)
    const jobIds = new Set(entries.filter((entry) => entry.date.startsWith(monthKey)).map((entry) => entry.jobId))
    return jobs.filter((job) => jobIds.has(job.id))
  }, [entries, jobs, month])
  const selectedEntries = selectedDate
    ? (entriesByDate.get(selectedDate) ?? []).slice().sort((a, b) => a.start.localeCompare(b.start))
    : []
  const visibleSelectedEntries = focusedJobId
    ? selectedEntries.filter((entry) => entry.jobId === focusedJobId)
    : selectedEntries

  const selectMonth = (nextMonth: Date) => {
    const normalizedMonth = createMonthDate(nextMonth.getFullYear(), nextMonth.getMonth())
    setMonth(normalizedMonth)
    localStorage.setItem(calendarMonthStorageKey, getMonthValue(normalizedMonth))

    const monthKey = getMonthValue(normalizedMonth)
    const monthJobIds = new Set(entries.filter((entry) => entry.date.startsWith(monthKey)).map((entry) => entry.jobId))
    if (focusedJobId && !monthJobIds.has(focusedJobId)) setFocusedJobId(null)

    if (selectedDate) {
      const [selectedYear, selectedMonth] = selectedDate.split('-').map(Number)
      if (selectedYear !== normalizedMonth.getFullYear() || selectedMonth !== normalizedMonth.getMonth() + 1) {
        setSelectedDate(null)
      }
    }
  }

  const changeMonth = (offset: number) => {
    selectMonth(createMonthDate(month.getFullYear(), month.getMonth() + offset))
  }

  const openMonthPicker = () => {
    setMonthPickerYear(String(month.getFullYear()))
    setMonthPickerOpen(true)
  }

  const changePickerYear = (offset: number) => {
    const year = Number(monthPickerYear)
    if (!Number.isInteger(year) || year < 1 || year > 9999) return
    setMonthPickerYear(String(Math.max(1, Math.min(9999, year + offset))))
  }

  const choosePickerMonth = (monthIndex: number) => {
    const year = Number(monthPickerYear)
    if (!Number.isInteger(year) || year < 1 || year > 9999) return
    selectMonth(createMonthDate(year, monthIndex))
    setMonthPickerOpen(false)
  }

  const goToCurrentMonth = () => {
    const now = new Date()
    selectMonth(createMonthDate(now.getFullYear(), now.getMonth()))
    setSelectedDate(toIsoDate(now))
  }

  const saveMove = async (entry: CalendarEntry) => {
    if (!targetDate || targetDate === entry.date || saving) return
    setSaving(true)
    try {
      const saved = await onMoveEntry(entry, targetDate)
      if (saved === false) return
      setMovingEntryId(null)
      setSelectedDate(targetDate)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="view-enter space-y-4 pb-24" aria-label="Calendario delle ore">
      <button type="button" onClick={onBack} className="flex min-h-10 items-center gap-2 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Torna al registro
      </button>
      <header className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Le tue ore</p>
          <h2 className="text-2xl font-black">Calendario</h2>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Mese precedente" onClick={() => changeMonth(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" aria-label="Mese successivo" onClick={() => changeMonth(1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </header>

      <Card>
        <CardContent className="p-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Scegli mese e anno"
              aria-haspopup="dialog"
              aria-expanded={monthPickerOpen}
              onClick={openMonthPicker}
              className="flex h-10 min-w-0 items-center gap-2 rounded-full border border-border/80 bg-background/80 px-4 text-sm font-semibold text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/50"
            >
              <CalendarDays className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate capitalize">{month.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</span>
              <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${monthPickerOpen ? 'rotate-180' : ''}`} />
            </button>
            <Button variant="outline" size="sm" className="h-10 rounded-full px-4 text-xs" onClick={goToCurrentMonth}>Oggi</Button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdayLabels.map((label, index) => <span key={`${label}-${index}`} className="py-1 text-[10px] font-semibold text-muted-foreground">{label}</span>)}
            {days.map((day) => {
              const date = toIsoDate(day)
              const dayEntries = entriesByDate.get(date) ?? []
              const inMonth = day.getMonth() === month.getMonth()
              const isToday = date === today
              const isSelected = selectedDate === date
              const countLabel = dayEntries.length === 1 ? '1 registrazione' : `${dayEntries.length} registrazioni`
              return (
                <button
                  type="button"
                  key={date}
                  onClick={() => setSelectedDate(date)}
                  aria-label={`${day.getDate()} ${day.toLocaleDateString('it-IT', { month: 'long' })}${isToday ? ', oggi' : ''}, ${countLabel}`}
                  aria-pressed={isSelected}
                  className={`relative flex aspect-square flex-col items-center justify-center rounded-xl text-xs transition-colors ${
                    isSelected ? `bg-primary font-bold text-primary-foreground ${isToday ? 'ring-2 ring-primary/60 ring-offset-2 ring-offset-background' : ''}`
                      : isToday ? 'border border-primary/60 bg-primary/10 font-bold text-primary'
                      : inMonth ? 'text-foreground hover:bg-muted/70' : 'text-muted-foreground/50'
                  }`}
                >
                  {day.getDate()}
                  {dayEntries.length > 0 && (
                    <span className="mt-0.5 flex h-1.5 items-center justify-center gap-0.5" aria-hidden="true">
                      {dayEntries.slice(0, 3).map((entry) => {
                        const job = jobs.find((item) => item.id === entry.jobId)
                        const isFocused = focusedJobId === entry.jobId
                        const isDimmed = focusedJobId !== null && !isFocused
                        const sizeClass = focusedJobId === null ? 'h-2 w-2' : isFocused ? 'h-3 w-3' : 'h-1.5 w-1.5'
                        return (
                          <span
                            key={entry.id}
                            className={`shrink-0 rounded-full border border-primary shadow-[0_0_0_1px_rgba(156,163,175,0.45)] transition-[width,height,opacity] duration-200 ${sizeClass} ${isDimmed ? 'opacity-40' : 'opacity-100'}`}
                            style={{ backgroundColor: job?.color ?? 'var(--primary)' }}
                          />
                        )
                      })}
                      {dayEntries.length > 3 && <span className={`text-[7px] font-bold leading-none ${isSelected ? 'text-primary-foreground' : 'text-muted-foreground'}`}>+{dayEntries.length - 3}</span>}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {legendJobs.length > 0 && (
            <div className="mt-3 border-t border-border/60 pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Lavori del mese</p>
                {focusedJobId && (
                  <button type="button" onClick={() => setFocusedJobId(null)} className="text-[11px] font-semibold text-primary">
                    Mostra tutti
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-2">
                {legendJobs.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    aria-pressed={focusedJobId === job.id}
                    title={focusedJobId === job.id ? 'Mostra tutti i lavori' : `Filtra ${job.name}`}
                    onClick={() => setFocusedJobId((current) => current === job.id ? null : job.id)}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-1 text-[11px] transition-colors ${
                      focusedJobId === job.id ? 'bg-primary/10 font-semibold text-foreground'
                        : focusedJobId ? 'text-muted-foreground/60 hover:text-muted-foreground'
                          : 'text-muted-foreground hover:bg-muted/70'
                    }`}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-primary" style={{ backgroundColor: job.color ?? 'var(--primary)' }} />
                    <span className="truncate">{job.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div>
        <h3 className="text-sm font-bold">
          {selectedDate
            ? new Date(`${selectedDate}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
            : 'Seleziona un giorno'}
        </h3>
        {selectedDate === null ? (
          <p className="mt-2 rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">Scegli un giorno per vedere le attività.</p>
        ) : visibleSelectedEntries.length === 0 ? (
          <p className="mt-2 rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
            {focusedJobId ? 'Nessuna registrazione di questo lavoro in questo giorno.' : 'Nessuna ora registrata in questo giorno.'}
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {visibleSelectedEntries.map((entry) => {
              const job = jobs.find((item) => item.id === entry.jobId)
              const amount = (entry.minutes / 60) * entry.rate
                + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
              return (
                <Card key={entry.id}>
                  <CardContent className="space-y-2 p-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-1 h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: job?.color ?? 'var(--primary)' }} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{job?.name ?? 'Lavoro'}{job?.client ? ` · ${job.client}` : ''}</p>
                        <p className="text-xs text-muted-foreground">{entry.start}–{entry.end} · {formatDuration(entry.minutes + entry.overtimeMinutes)}</p>
                      </div>
                      <p className="text-xs font-bold text-success">{formatCurrency(amount)}</p>
                    </div>
                    {movingEntryId === entry.id ? (
                      <div className="flex gap-2 border-t border-border/60 pt-2">
                        <input type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} className="min-w-0 flex-1 rounded-xl border border-border bg-card px-3 py-2 text-xs" aria-label="Nuova data della registrazione" />
                        <Button size="sm" disabled={saving || !targetDate || targetDate === entry.date} onClick={() => void saveMove(entry)}>Sposta</Button>
                        <Button size="sm" variant="outline" onClick={() => setMovingEntryId(null)}>Annulla</Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setMovingEntryId(entry.id); setTargetDate(entry.date) }}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary/10 px-3 text-xs font-semibold text-primary"
                      >
                        <MoveRight className="h-3.5 w-3.5" /> Sposta in un altro giorno
                      </button>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      {monthPickerOpen && createPortal(
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm"
          onClick={() => setMonthPickerOpen(false)}
        >
          <Card
            role="dialog"
            aria-modal="true"
            aria-labelledby="calendar-month-picker-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setMonthPickerOpen(false)
            }}
            className="sheet-enter max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-[28px] border-border/70 shadow-2xl"
          >
            <CardContent className="space-y-4 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              <div className="mx-auto h-1.5 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <CalendarDays className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 id="calendar-month-picker-title" className="font-bold">Scegli mese e anno</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">Seleziona il periodo da visualizzare</p>
                  </div>
                </div>
                <Button variant="ghost" size="icon" aria-label="Chiudi selezione mese" onClick={() => setMonthPickerOpen(false)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-border/60 bg-background/60 px-3 py-2">
                <Button variant="ghost" size="icon" aria-label="Anno precedente" onClick={() => changePickerYear(-1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  Anno
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="9999"
                    step="1"
                    aria-label="Anno"
                    value={monthPickerYear}
                    onChange={(event) => setMonthPickerYear(event.target.value)}
                    className="h-10 w-24 rounded-full border border-border/70 bg-card px-3 text-center text-base font-bold text-foreground outline-none focus:border-primary/60"
                  />
                </label>
                <Button variant="ghost" size="icon" aria-label="Anno successivo" onClick={() => changePickerYear(1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {calendarMonthNames.map((name, monthIndex) => {
                  const isCurrentChoice = Number(monthPickerYear) === month.getFullYear() && monthIndex === month.getMonth()
                  const validYear = Number.isInteger(Number(monthPickerYear)) && Number(monthPickerYear) >= 1 && Number(monthPickerYear) <= 9999
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={isCurrentChoice}
                      disabled={!validYear}
                      onClick={() => choosePickerMonth(monthIndex)}
                      className={`min-h-11 rounded-2xl px-2 text-xs font-semibold capitalize transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        isCurrentChoice ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'border border-border/60 bg-background/60 text-foreground hover:border-primary/35 hover:bg-primary/5'
                      }`}
                    >
                      {name}
                    </button>
                  )
                })}
              </div>

              <Button variant="outline" className="w-full rounded-2xl" onClick={() => setMonthPickerOpen(false)}>Annulla</Button>
            </CardContent>
          </Card>
        </div>,
        document.body,
      )}
    </section>
  )
}

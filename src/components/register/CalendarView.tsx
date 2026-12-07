/** Presents registered work in a dedicated calendar subview with date moving. */
import { type FormEvent, useMemo, useState } from 'react'
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, MoveRight, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { adjustEndTimeAfterStart, calculateMinutes, formatCurrency, formatDuration, formatShiftTimeRange, toIsoDate } from '@/lib/utils'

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
  presets: Array<{ id: string; start: string; end: string }>
}

interface CalendarViewProps {
  entries: CalendarEntry[]
  jobs: CalendarJob[]
  onMoveEntry: (entry: CalendarEntry, date: string) => Promise<void | boolean>
  onAddEntries?: (jobId: string, dates: string[], start: string, end: string, breakMinutes: number) => Promise<boolean>
  onBack: () => void
}

const weekdayLabels = ['L', 'M', 'M', 'G', 'V', 'S', 'D']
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

export function CalendarView({ entries, jobs, onMoveEntry, onAddEntries, onBack }: CalendarViewProps) {
  const [month, setMonth] = useState(getInitialMonth)
  const [selectedDate, setSelectedDate] = useState<string | null>(() => {
    const now = new Date()
    const initialMonth = getInitialMonth()
    return getMonthValue(initialMonth) === getMonthValue(now) ? toIsoDate(now) : null
  })
  const [focusedJobId, setFocusedJobId] = useState<string | null>(null)
  const [movingEntryId, setMovingEntryId] = useState<string | null>(null)
  const [targetDate, setTargetDate] = useState(selectedDate ?? toIsoDate(new Date()))
  const [saving, setSaving] = useState(false)
  const [quickEntryOpen, setQuickEntryOpen] = useState(false)
  const [selectingQuickDates, setSelectingQuickDates] = useState(false)
  const [multiDayMode, setMultiDayMode] = useState(false)
  const [quickEntryDates, setQuickEntryDates] = useState<string[]>([])
  const [quickJobId, setQuickJobId] = useState(jobs[0]?.id ?? '')
  const [quickStart, setQuickStart] = useState('16:00')
  const [quickEnd, setQuickEnd] = useState('18:00')
  const [quickBreak, setQuickBreak] = useState('0')
  const [savingQuickEntry, setSavingQuickEntry] = useState(false)
  const [quickEntryFeedback, setQuickEntryFeedback] = useState('')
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
  const quickJob = jobs.find((job) => job.id === quickJobId)
  const quickMinutes = calculateMinutes(quickStart, quickEnd)

  const openQuickEntry = () => {
    if (!selectedDate || !onAddEntries) return
    setQuickEntryDates([selectedDate])
    setSelectingQuickDates(false)
    setMultiDayMode(false)
    setQuickJobId(jobs[0]?.id ?? '')
    setQuickEntryFeedback('')
    setQuickEntryOpen(true)
  }

  const selectDate = (date: string) => {
    setSelectedDate(date)
    if (!selectingQuickDates) return
    setQuickEntryFeedback('')
    setQuickEntryDates((current) => {
      return current.includes(date)
        ? current.filter((item) => item !== date)
        : [...current, date].sort()
    })
  }

  const startMultiDaySelection = () => {
    setMultiDayMode(true)
    setQuickEntryDates((current) => current.length > 0 ? current : selectedDate ? [selectedDate] : [])
    setQuickEntryOpen(false)
    setSelectingQuickDates(true)
    setQuickEntryFeedback('')
  }

  const returnToQuickEntry = () => {
    setSelectingQuickDates(false)
    setQuickEntryOpen(true)
  }

  const editMultiDaySelection = () => {
    setQuickEntryFeedback('')
    setQuickEntryOpen(false)
    setSelectingQuickDates(true)
  }

  const submitQuickEntry = async (event: FormEvent) => {
    event.preventDefault()
    if (!onAddEntries || !quickJobId || quickEntryDates.length === 0 || quickMinutes <= 0 || savingQuickEntry) return

    setSavingQuickEntry(true)
    setQuickEntryFeedback('')
    const dates = [...quickEntryDates].sort()
    try {
      const saved = await onAddEntries(
        quickJobId,
        dates,
        quickStart,
        quickEnd,
        Math.max(0, Number(quickBreak) || 0),
      )
      setQuickEntryFeedback(saved
        ? `${dates.length} ${dates.length === 1 ? 'registrazione aggiunta' : 'registrazioni aggiunte'}. Puoi selezionare un altro lavoro.`
        : 'Nessuna registrazione aggiunta. Controlla i dati e riprova.')
    } finally {
      setSavingQuickEntry(false)
    }
  }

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
        if (quickEntryOpen && !multiDayMode) setQuickEntryDates([])
      }
    }
  }

  const changeMonth = (offset: number) => {
    selectMonth(createMonthDate(month.getFullYear(), month.getMonth() + offset))
  }

  const chooseMonth = (value: string) => {
    const [year, selectedMonth] = value.split('-').map(Number)
    if (!year || selectedMonth < 1 || selectedMonth > 12) return
    selectMonth(createMonthDate(year, selectedMonth - 1))
  }

  const goToCurrentMonth = () => {
    const now = new Date()
    const currentDate = toIsoDate(now)
    selectMonth(createMonthDate(now.getFullYear(), now.getMonth()))
    setSelectedDate(currentDate)
    if (quickEntryOpen && !multiDayMode) {
      setQuickEntryDates([currentDate])
      setQuickEntryFeedback('')
    }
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
            <DateTimePicker
              mode="month"
              value={getMonthValue(month)}
              label="Scegli mese e anno"
              onChange={chooseMonth}
              className="flex-1 rounded-full"
            />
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
              const isQuickDate = multiDayMode && quickEntryDates.includes(date)
              const isMultiDaySelection = selectingQuickDates
              const countLabel = dayEntries.length === 1 ? '1 registrazione' : `${dayEntries.length} registrazioni`
              return (
                <button
                  type="button"
                  key={date}
                  onClick={() => selectDate(date)}
                  aria-label={`${day.getDate()} ${day.toLocaleDateString('it-IT', { month: 'long' })}${isToday ? ', oggi' : ''}, ${countLabel}${isQuickDate ? ', inclusa nella registrazione' : ''}`}
                  aria-pressed={isMultiDaySelection ? isQuickDate : isSelected}
                  className={`relative flex aspect-square flex-col items-center justify-center rounded-xl text-xs transition-colors ${
                    isSelected && (!isMultiDaySelection || isQuickDate) ? `bg-primary font-bold text-primary-foreground ${isQuickDate ? 'ring-2 ring-success ring-offset-2 ring-offset-background' : isToday ? 'ring-2 ring-primary/60 ring-offset-2 ring-offset-background' : ''}`
                      : isQuickDate ? 'bg-success/10 font-bold text-success ring-2 ring-inset ring-success/70'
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
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">
            {selectedDate
              ? new Date(`${selectedDate}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
              : 'Seleziona un giorno'}
          </h3>
          {selectedDate && onAddEntries && (
            <Button type="button" size="sm" className="shrink-0 rounded-full" disabled={jobs.length === 0} onClick={openQuickEntry}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Aggiungi
            </Button>
          )}
        </div>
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
                        <DateTimePicker mode="date" value={targetDate} onChange={setTargetDate} label="Nuova data della registrazione" className="flex-1" />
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

      {selectingQuickDates && (
        <div className="fixed inset-x-0 bottom-0 z-[70] px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]" role="region" aria-label="Selezione giorni">
          <Card className="mx-auto max-w-md border-primary/25 shadow-2xl">
            <CardContent className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="text-sm font-bold">Seleziona i giorni</p>
                <p aria-live="polite" className="truncate text-xs text-muted-foreground">
                  {quickEntryDates.length} {quickEntryDates.length === 1 ? 'giorno selezionato' : 'giorni selezionati'} · stessi orari
                </p>
              </div>
              <Button type="button" className="shrink-0 rounded-full" onClick={returnToQuickEntry}>
                Torna alla registrazione
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {quickEntryOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-entry-title"
          onClick={(event) => {
            if (!savingQuickEntry && event.target === event.currentTarget) setQuickEntryOpen(false)
          }}
        >
          <Card className="sheet-enter max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain border-border/70 shadow-2xl">
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 id="quick-entry-title" className="text-sm font-bold">Aggiungi una registrazione</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">Compila una volta, poi puoi aggiungere altri lavori o giorni.</p>
                </div>
                <button type="button" onClick={() => setQuickEntryOpen(false)} disabled={savingQuickEntry} className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label="Chiudi registrazione rapida">
                  <X className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                aria-pressed={multiDayMode}
                onClick={multiDayMode ? editMultiDaySelection : startMultiDaySelection}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
                  multiDayMode ? 'bg-success/10 text-success' : 'bg-primary/10 text-primary hover:bg-primary/15'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {multiDayMode ? `Modifica giorni selezionati (${quickEntryDates.length})` : 'Stessi orari su più giorni'}
              </button>

              {multiDayMode && (
                <div className="rounded-xl border border-success/25 bg-success/5 p-3">
                  <p className="text-xs font-semibold text-success">
                    Gli stessi orari verranno registrati in questi giorni
                  </p>
                  {quickEntryDates.length > 0 && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {quickEntryDates.map((date) => new Date(`${date}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })).join(' · ')}
                    </p>
                  )}
                  {quickEntryDates.length === 0 && (
                    <p role="status" className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                      Seleziona almeno un giorno per continuare.
                    </p>
                  )}
                </div>
              )}

              <form aria-label="Registrazione rapida calendario" onSubmit={(event) => void submitQuickEntry(event)} className="space-y-3">
                <label className="block text-xs font-medium text-muted-foreground">
                  Lavoro
                  <Select
                    value={quickJobId}
                    onChange={setQuickJobId}
                    className="mt-1"
                    options={jobs.map((job) => ({ value: job.id, label: `${job.name}${job.client ? ` · ${job.client}` : ''}` }))}
                  />
                </label>
                <div className="grid min-w-0 grid-cols-2 gap-2">
                  <DateTimePicker
                    mode="time"
                    value={quickStart}
                    onChange={(value) => {
                      setQuickStart(value)
                      setQuickEnd((current) => adjustEndTimeAfterStart(value, current))
                    }}
                    label="Inizio registrazione rapida"
                  />
                  <DateTimePicker mode="time" value={quickEnd} onChange={setQuickEnd} label="Fine registrazione rapida" />
                </div>
                {quickEnd < quickStart && <p className="rounded-xl bg-primary/8 px-3 py-2 text-[11px] font-medium text-primary">Turno notturno: termina il giorno successivo.</p>}
                <div className="grid grid-cols-2 items-center gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Pausa (min)
                    <Input className="mt-1" type="number" min="0" step="5" value={quickBreak} onChange={(event) => setQuickBreak(event.target.value)} />
                  </label>
                  <p className="text-right text-xs font-semibold text-muted-foreground">
                    Durata: {formatDuration(Math.max(0, quickMinutes - (Number(quickBreak) || 0)))}
                  </p>
                </div>
                {quickJob?.presets.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {quickJob.presets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setQuickStart(preset.start)
                          setQuickEnd(preset.end)
                        }}
                        className="rounded-full border border-border/80 bg-surface-raised/70 px-3 py-1.5 text-xs font-semibold text-foreground transition-transform active:scale-95 hover:border-primary/50"
                      >
                        {formatShiftTimeRange(preset.start, preset.end)}
                      </button>
                    ))}
                  </div>
                ) : null}
                {quickEntryFeedback && (
                  <p role="status" className={`rounded-xl px-3 py-2 text-xs font-semibold ${quickEntryFeedback.startsWith('Nessuna') || quickEntryFeedback.includes(' di ') ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-success/10 text-success'}`}>
                    {quickEntryFeedback}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={savingQuickEntry || !quickJobId || quickEntryDates.length === 0 || quickMinutes <= 0}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  {savingQuickEntry ? 'Salvataggio…' : quickEntryDates.length > 1 ? `Aggiungi a ${quickEntryDates.length} giorni` : 'Aggiungi registrazione'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

    </section>
  )
}

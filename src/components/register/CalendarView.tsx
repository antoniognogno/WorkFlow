/** Presents registered work in a dedicated calendar subview with date moving. */
import { useMemo, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, MoveRight } from 'lucide-react'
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

const addDays = (date: Date, count: number) => {
  const next = new Date(date)
  next.setDate(next.getDate() + count)
  return next
}

export function CalendarView({ entries, jobs, onMoveEntry, onBack }: CalendarViewProps) {
  const [month, setMonth] = useState(() => {
    const date = new Date()
    date.setDate(1)
    date.setHours(12, 0, 0, 0)
    return date
  })
  const [selectedDate, setSelectedDate] = useState(() => toIsoDate(new Date()))
  const [movingEntryId, setMovingEntryId] = useState<string | null>(null)
  const [targetDate, setTargetDate] = useState(selectedDate)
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
  const selectedEntries = (entriesByDate.get(selectedDate) ?? []).slice().sort((a, b) => a.start.localeCompare(b.start))

  const changeMonth = (offset: number) => {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1, 12))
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
          <p className="mb-3 text-center text-sm font-bold capitalize">
            {month.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}
          </p>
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
                  <span className="mt-0.5 flex h-1.5 items-center justify-center gap-0.5" aria-hidden="true">
                    {dayEntries.length === 0 ? (
                      <span className="h-1 w-1 rounded-full bg-muted-foreground/20" />
                    ) : (
                      <>
                        {dayEntries.slice(0, 3).map((entry) => {
                          const job = jobs.find((item) => item.id === entry.jobId)
                          return <span key={entry.id} className="h-1 w-1 rounded-full ring-1 ring-background/70" style={{ backgroundColor: job?.color ?? 'var(--primary)' }} />
                        })}
                        {dayEntries.length > 3 && <span className={`text-[7px] font-bold leading-none ${isSelected ? 'text-primary-foreground' : 'text-muted-foreground'}`}>+{dayEntries.length - 3}</span>}
                      </>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
          {legendJobs.length > 0 && (
            <div className="mt-3 border-t border-border/60 pt-3">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Lavori del mese</p>
              <div className="flex flex-wrap gap-x-3 gap-y-2">
                {legendJobs.map((job) => (
                  <span key={job.id} className="inline-flex max-w-full items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: job.color ?? 'var(--primary)' }} />
                    <span className="truncate">{job.name}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div>
        <h3 className="text-sm font-bold">
          {new Date(`${selectedDate}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}
        </h3>
        {selectedEntries.length === 0 ? (
          <p className="mt-2 rounded-2xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">Nessuna ora registrata in questo giorno.</p>
        ) : (
          <div className="mt-2 space-y-2">
            {selectedEntries.map((entry) => {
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
    </section>
  )
}

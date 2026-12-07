/** Provides shared iOS-style bottom-sheet pickers for dates, months and times. */
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock3, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

export type DateTimePickerMode = 'date' | 'month' | 'time'

interface DateTimePickerProps {
  mode: DateTimePickerMode
  value: string
  onChange: (value: string) => void
  label: string
  className?: string
}

interface WheelColumnProps {
  label: string
  values: number[]
  value: number
  onChange: (value: number) => void
  formatValue: (value: number) => string
  loop?: boolean
  highlightedValues?: number[]
}

const monthNames = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre']
const wheelRowHeight = 48
const wheelLoopCount = 5
const wheelLoopCenter = Math.floor(wheelLoopCount / 2)

const createMonthDate = (year: number, month: number) => {
  const date = new Date(0)
  date.setFullYear(year, month, 1)
  date.setHours(12, 0, 0, 0)
  return date
}

const parseDateValue = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return new Date()
  const date = new Date(0)
  date.setFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  date.setHours(12, 0, 0, 0)
  return date
}

const parseMonthValue = (value: string) => {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value)
  return match ? createMonthDate(Number(match[1]), Number(match[2]) - 1) : createMonthDate(new Date().getFullYear(), new Date().getMonth())
}

const daysInMonth = (year: number, month: number) => {
  const date = new Date(0)
  date.setFullYear(year, month, 0)
  date.setHours(12, 0, 0, 0)
  return date.getDate()
}

const formatDateValue = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

const formatDisplayValue = (mode: DateTimePickerMode, value: string) => {
  if (mode === 'time') return value || '--:--'
  if (mode === 'month') {
    return parseMonthValue(value).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
  }
  if (!value) return 'Scegli data'
  return parseDateValue(value).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' })
}

function WheelColumn({ label, values, value, onChange, formatValue, loop = false, highlightedValues = [] }: WheelColumnProps) {
  const wheelRef = useRef<HTMLDivElement>(null)
  const valueIndex = Math.max(0, values.indexOf(value))
  const initialIndex = useRef((loop ? wheelLoopCenter * values.length : 0) + valueIndex)
  const selectedIndex = loop ? wheelLoopCenter * values.length + valueIndex : valueIndex
  const items = loop
    ? Array.from({ length: values.length * wheelLoopCount }, (_, index) => values[index % values.length])
    : values

  useLayoutEffect(() => {
    if (wheelRef.current) wheelRef.current.scrollTop = initialIndex.current * wheelRowHeight
  }, [])

  const selectIndex = (index: number) => {
    const boundedIndex = loop
      ? ((index % values.length) + values.length) % values.length
      : Math.max(0, Math.min(values.length - 1, index))
    const nextValue = values[boundedIndex]
    if (nextValue === undefined) return
    onChange(nextValue)
    if (wheelRef.current) {
      const currentIndex = loop ? wheelLoopCenter * values.length + boundedIndex : boundedIndex
      wheelRef.current.scrollTop = currentIndex * wheelRowHeight
    }
  }

  const handleScroll = () => {
    if (!wheelRef.current) return
    const rawIndex = Math.round(wheelRef.current.scrollTop / wheelRowHeight)
    const index = loop
      ? ((rawIndex % values.length) + values.length) % values.length
      : Math.max(0, Math.min(values.length - 1, rawIndex))
    if (values[index] !== undefined && values[index] !== value) onChange(values[index])

    if (loop) {
      const cycle = Math.floor(rawIndex / values.length)
      if (cycle <= 1 || cycle >= wheelLoopCount - 2) {
        wheelRef.current.scrollTop = (wheelLoopCenter * values.length + index) * wheelRowHeight
      }
    }
  }

  return (
    <div className="min-w-0 flex-1">
      <div
        ref={wheelRef}
        role="spinbutton"
        aria-label={label}
        aria-valuemin={values[0]}
        aria-valuemax={values[values.length - 1]}
        aria-valuenow={value}
        aria-valuetext={formatValue(value)}
        tabIndex={0}
        onScroll={handleScroll}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            selectIndex(selectedIndex + (event.key === 'ArrowDown' ? 1 : -1))
          } else if (event.key === 'Home') {
            event.preventDefault()
            if (!loop) selectIndex(0)
          } else if (event.key === 'End') {
            event.preventDefault()
            if (!loop) selectIndex(values.length - 1)
          }
        }}
        onClick={(event) => {
          const target = event.target
          if (!(target instanceof HTMLElement)) return
          const row = target.closest<HTMLElement>('[data-wheel-index]')
          if (row) selectIndex(Number(row.dataset.wheelIndex))
        }}
        className="wheel-picker-scroll relative h-60 snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-2xl bg-background/45 text-center outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        style={{
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          maskImage: 'linear-gradient(to bottom, transparent, black 24%, black 76%, transparent)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 24%, black 76%, transparent)',
        }}
      >
        <div className="py-24" aria-hidden="true">
          {items.map((option, index) => {
            const optionIndex = index % values.length
            const distance = Math.abs(index - selectedIndex)
            const isSelected = loop ? optionIndex === valueIndex && Math.floor(index / values.length) === wheelLoopCenter : index === selectedIndex
            const isHighlighted = highlightedValues.includes(option)
            return (
              <div
                key={`${index}-${option}`}
                data-wheel-index={index}
                className={`flex h-12 snap-center items-center justify-center px-2 tabular-nums transition-[opacity,transform,color,background-color] duration-150 ${
                  isSelected ? 'scale-105 text-3xl font-semibold text-foreground'
                    : isHighlighted ? 'rounded-xl bg-primary/[0.08] text-2xl font-medium text-primary/90'
                      : 'text-2xl text-muted-foreground'
                }`}
                style={{ opacity: isSelected ? 1 : Math.max(0.18, 1 - distance * 0.22) }}
              >
                {formatValue(option)}
              </div>
            )
          })}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-12 -translate-y-1/2 border-y border-border/70 bg-primary/[0.035]" />
      </div>
    </div>
  )
}

export function DateTimePicker({ mode, value, onChange, label, className = '' }: DateTimePickerProps) {
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState(1)
  const [month, setMonth] = useState(1)
  const [year, setYear] = useState(String(new Date().getFullYear()))
  const [hour, setHour] = useState(16)
  const [minute, setMinute] = useState(0)
  const yearNumber = Number(year)
  const validYear = Number.isInteger(yearNumber) && yearNumber >= 1 && yearNumber <= 9999
  const maxDay = validYear ? daysInMonth(yearNumber, month) : 31
  const boundedDay = Math.min(day, maxDay)
  const title = mode === 'time' ? 'Scegli orario' : mode === 'month' ? 'Scegli mese e anno' : 'Scegli la data'
  const monthOptions = Array.from({ length: 12 }, (_, index) => index + 1)
  const dayOptions = Array.from({ length: maxDay }, (_, index) => index + 1)

  const openPicker = () => {
    const initialDate = mode === 'month' ? parseMonthValue(value) : mode === 'date' ? parseDateValue(value) : new Date()
    setDay(initialDate.getDate())
    setMonth(initialDate.getMonth() + 1)
    setYear(String(initialDate.getFullYear()))
    if (mode === 'time') {
      const [initialHour, initialMinute] = value.split(':').map(Number)
      setHour(Number.isInteger(initialHour) && initialHour >= 0 && initialHour <= 23 ? initialHour : 16)
      setMinute(Number.isInteger(initialMinute) && initialMinute >= 0 && initialMinute <= 59 ? initialMinute : 0)
    }
    setOpen(true)
  }

  const updateMonth = (nextMonth: number) => {
    setMonth(nextMonth)
    if (validYear) setDay((currentDay) => Math.min(currentDay, daysInMonth(yearNumber, nextMonth)))
  }

  const updateYear = (nextYear: string) => {
    setYear(nextYear)
    const parsedYear = Number(nextYear)
    if (Number.isInteger(parsedYear) && parsedYear >= 1 && parsedYear <= 9999) {
      setDay((currentDay) => Math.min(currentDay, daysInMonth(parsedYear, month)))
    }
  }

  const applySelection = () => {
    if (mode === 'time') onChange(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`)
    else if (!validYear) return
    else if (mode === 'month') onChange(`${String(yearNumber).padStart(4, '0')}-${String(month).padStart(2, '0')}`)
    else onChange(formatDateValue(yearNumber, month, boundedDay))
    setOpen(false)
  }

  const changeYear = (offset: number) => {
    if (!validYear) return
    updateYear(String(Math.max(1, Math.min(9999, yearNumber + offset))))
  }

  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openPicker}
        className={`flex min-h-11 w-full min-w-0 items-center gap-2 rounded-[13px] border border-border/80 bg-surface-raised/55 px-3 text-left text-sm text-foreground shadow-sm transition-[border-color,background-color,transform] hover:border-primary/45 active:scale-[0.99] ${className}`}
      >
        {mode === 'time' ? <Clock3 className="h-4 w-4 shrink-0 text-primary" /> : <CalendarDays className="h-4 w-4 shrink-0 text-primary" />}
        <span className={`min-w-0 flex-1 ${mode === 'time' ? 'whitespace-nowrap' : 'truncate'}`}>{formatDisplayValue(mode, value)}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>

      {open && createPortal(
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <Card
            role="dialog"
            aria-modal="true"
            aria-labelledby="date-time-picker-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false)
            }}
            className="sheet-enter max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-[28px] border-border/70 shadow-2xl"
          >
            <CardContent className="space-y-4 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              <div className="mx-auto h-1.5 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    {mode === 'time' ? <Clock3 className="h-5 w-5" /> : <CalendarDays className="h-5 w-5" />}
                  </div>
                  <div>
                    <h3 id="date-time-picker-title" className="font-bold">{title}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {mode === 'time' ? 'Scorri le ruote per impostare l’orario' : 'Scorri le ruote per selezionare la data'}
                    </p>
                  </div>
                </div>
                <Button variant="ghost" size="icon" aria-label="Chiudi selettore" onClick={() => setOpen(false)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>

              {mode === 'time' ? (
                <>
                  <p className="text-center text-4xl font-black tabular-nums tracking-tight">
                    {String(hour).padStart(2, '0')}:{String(minute).padStart(2, '0')}
                  </p>
                  <div className="flex gap-3">
                    <WheelColumn label="Ore" values={Array.from({ length: 24 }, (_, index) => index)} value={hour} onChange={setHour} formatValue={(item) => String(item).padStart(2, '0')} loop />
                    <WheelColumn label="Minuti" values={Array.from({ length: 60 }, (_, index) => index)} value={minute} onChange={setMinute} formatValue={(item) => String(item).padStart(2, '0')} loop highlightedValues={[15, 30, 45]} />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex gap-3">
                    {mode === 'date' && (
                      <WheelColumn label="Giorno" values={dayOptions} value={boundedDay} onChange={setDay} formatValue={(item) => String(item)} />
                    )}
                    <WheelColumn
                      label="Mese"
                      values={monthOptions}
                      value={month}
                      onChange={updateMonth}
                      formatValue={(item) => monthNames[item - 1].slice(0, 3)}
                    />
                  </div>
                  <div className="flex items-center justify-center gap-3 rounded-2xl border border-border/60 bg-background/60 px-3 py-2">
                    <Button variant="ghost" size="icon" aria-label="Anno precedente" onClick={() => changeYear(-1)} disabled={!validYear || yearNumber <= 1}>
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
                        value={year}
                        onChange={(event) => updateYear(event.target.value)}
                        className="h-10 w-24 rounded-full border border-border/70 bg-card px-3 text-center text-base font-bold text-foreground outline-none focus:border-primary/60"
                      />
                    </label>
                    <Button variant="ghost" size="icon" aria-label="Anno successivo" onClick={() => changeYear(1)} disabled={!validYear || yearNumber >= 9999}>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="rounded-2xl" onClick={() => setOpen(false)}>Annulla</Button>
                <Button className="rounded-2xl" onClick={applySelection} disabled={mode !== 'time' && !validYear}>
                  {mode === 'time' ? 'Imposta orario' : mode === 'month' ? 'Imposta mese' : 'Imposta data'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>,
        document.body,
      )}
    </>
  )
}

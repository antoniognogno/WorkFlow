/** Displays unpaid work and records payment status and payment details. */
import React, { useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { formatCurrency, formatDateItalian, formatDateLongItalian, formatDuration, getPeriodRange, toIsoDate } from '@/lib/utils'
import { ArrowLeft, CalendarRange, CheckCircle2, ChevronDown, Pencil, Plus, ReceiptText, Trash2, WalletCards } from 'lucide-react'
import { Select } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import type { Payment } from '@/lib/workflow-repository'
import { allocateOldestFirst } from '@/lib/payment-allocation'

interface PaymentAdvance {
  id: string
  client: string
  amount: number
  date: string
  note: string
}

const loadAdvances = (): PaymentAdvance[] => {
  try {
    const raw = localStorage.getItem('workflow-payment-advances')
    return raw ? (JSON.parse(raw) as PaymentAdvance[]) : []
  } catch {
    return []
  }
}

interface Job {
  id: string
  name: string
  client: string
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
  paymentNote: string | null
}

type PaymentCancellation =
  | { type: 'entry'; entry: Entry }
  | { type: 'transaction'; payment: Payment }

interface PaymentsViewProps {
  jobs: Job[]
  entries: Entry[]
  payments: Payment[]
  onMarkEntriesPaid: (ids: string[], paidDate: string, paymentMethod: string | null, paymentNote: string | null) => Promise<boolean>
  onRecordPartialPayment: (jobId: string, amount: number, paidDate: string, paymentMethod: string | null, paymentNote: string | null) => Promise<boolean>
  onCancelPaymentTransaction: (id: string) => Promise<boolean>
  onUpdatePayment: (id: string, paidDate: string, paymentMethod: string | null, paymentNote: string | null) => Promise<void>
  onCancelPayment: (id: string) => Promise<void>
}

type Period = 'last30' | 'month' | 'quarter' | 'custom'
type StatementPeriod = 'day' | 'week' | 'month' | 'quarter' | 'semester' | 'year' | 'custom'

const amountFor = (entry: Entry) =>
  (entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
const amountDueFor = (entry: Entry) => {
  const paid = entry.amountPaid && entry.amountPaid > 0 ? entry.amountPaid : entry.paid ? amountFor(entry) : 0
  return Math.max(0, Math.round((amountFor(entry) - paid) * 100) / 100)
}

const rollingRange = (days: number): [string, string] => {
  const end = new Date()
  const start = new Date(end)
  start.setDate(end.getDate() - (days - 1))
  return [toIsoDate(start), toIsoDate(end)]
}

/**
 * Payments page for outstanding balances, partial receipts, payment history,
 * and period statements.
 */
export const PaymentsView: React.FC<PaymentsViewProps> = ({ jobs, entries, payments, onMarkEntriesPaid, onRecordPartialPayment, onCancelPaymentTransaction, onUpdatePayment, onCancelPayment }) => {
  const [period, setPeriod] = useState<Period>('last30')
  const [offset, setOffset] = useState(0)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [clientFilter, setClientFilter] = useState(() => {
    const requested = localStorage.getItem('workflow-payments-client')
    if (requested) {
      localStorage.removeItem('workflow-payments-client')
      return requested
    }
    return 'all'
  })
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [showPaid, setShowPaid] = useState(() => localStorage.getItem('workflow-payments-show-paid') === 'true')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [paymentDate, setPaymentDate] = useState(() => toIsoDate(new Date()))
  const [paymentNote, setPaymentNote] = useState('')
  const [showPaymentDetails, setShowPaymentDetails] = useState(false)
  const [showStatement, setShowStatement] = useState(false)
  const [statementPeriod, setStatementPeriod] = useState<StatementPeriod>('month')
  const [statementOffset, setStatementOffset] = useState(0)
  const [statementFrom, setStatementFrom] = useState('')
  const [statementTo, setStatementTo] = useState('')
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null)
  const [editPaymentDate, setEditPaymentDate] = useState('')
  const [editPaymentMethod, setEditPaymentMethod] = useState('')
  const [editPaymentNote, setEditPaymentNote] = useState('')
  const [paymentCancellation, setPaymentCancellation] = useState<PaymentCancellation | null>(null)
  const [advances, setAdvances] = useState<PaymentAdvance[]>(loadAdvances)
  const [showAdvanceForm, setShowAdvanceForm] = useState(false)
  const [advanceClient, setAdvanceClient] = useState('')
  const [advanceAmount, setAdvanceAmount] = useState('')
  const [advanceNote, setAdvanceNote] = useState('')
  const [partialJobId, setPartialJobId] = useState('')
  const [partialAmount, setPartialAmount] = useState('')
  const [partialDate, setPartialDate] = useState(() => toIsoDate(new Date()))
  const [partialMethod, setPartialMethod] = useState('')
  const [partialNote, setPartialNote] = useState('')
  const [showPaymentHistory, setShowPaymentHistory] = useState(false)
  const [showPartialForm, setShowPartialForm] = useState(false)
  const [showPartialDetails, setShowPartialDetails] = useState(false)

  const saveAdvances = (next: PaymentAdvance[]) => {
    setAdvances(next)
    localStorage.setItem('workflow-payment-advances', JSON.stringify(next))
  }

  const availableAdvanceClients = Array.from(
    new Set(jobs.map((job) => job.client || job.name).filter(Boolean)),
  )

  const addAdvance = (event: React.FormEvent) => {
    event.preventDefault()
    const amount = Number(advanceAmount)
    const targetClient = advanceClient || (clientFilter !== 'all' ? clientFilter : availableAdvanceClients[0] || 'Generale')
    if (!amount || amount <= 0) return
    saveAdvances([
      ...advances,
      {
        id: crypto.randomUUID(),
        client: targetClient,
        amount,
        date: toIsoDate(new Date()),
        note: advanceNote.trim(),
      },
    ])
    setAdvanceAmount('')
    setAdvanceNote('')
    setShowAdvanceForm(false)
  }

  const removeAdvance = (id: string) => {
    saveAdvances(advances.filter((item) => item.id !== id))
  }

  const [startDate, endDate] = period === 'last30'
    ? rollingRange(30)
    : period === 'custom'
      ? getPeriodRange('custom', 0, customFrom, customTo)
      : getPeriodRange(period, offset)

  const getJob = (id: string) => jobs.find((job) => job.id === id)
  const periodEntries = entries.filter((entry) => entry.date >= startDate && entry.date <= endDate)
  const unpaidEntries = periodEntries.filter((entry) => amountDueFor(entry) > 0)
  const unpaidClients = Array.from(new Set(
    unpaidEntries.map((entry) => getJob(entry.jobId)?.client || '').filter(Boolean),
  ))
  const visibleUnpaidEntries = clientFilter === 'all'
    ? unpaidEntries
    : unpaidEntries.filter((entry) => (getJob(entry.jobId)?.client || '') === clientFilter)
  const paidEntries = periodEntries.filter((entry) => entry.paid)
  const allPaidEntries = [...entries]
    .filter((entry) => entry.paid)
    .sort((first, second) => (second.paidAt ?? second.date).localeCompare(first.paidAt ?? first.date))
  const [statementStart, statementEnd] = statementPeriod === 'day'
    ? rollingRange(1)
    : statementPeriod === 'custom'
      ? getPeriodRange('custom', 0, statementFrom, statementTo)
      : getPeriodRange(statementPeriod, statementOffset)
  const statementEntries = allPaidEntries.filter((entry) => {
    const paymentDate = entry.paidAt?.slice(0, 10) ?? entry.date
    return paymentDate >= statementStart && paymentDate <= statementEnd
  })
  const activePayments = payments.filter((payment) => payment.status === 'completed')
  const statementPayments = activePayments.filter((payment) => payment.paidAt >= statementStart && payment.paidAt <= statementEnd)
  const statementTotal = statementPayments.length > 0
    ? statementPayments.reduce((sum, payment) => sum + payment.amount, 0)
    : statementEntries.reduce((sum, entry) => sum + amountFor(entry), 0)
  const statementDayCount = Math.max(
    1,
    Math.round((new Date(`${statementEnd}T12:00:00`).getTime() - new Date(`${statementStart}T12:00:00`).getTime()) / 86400000) + 1,
  )
  const statementPreviousEnd = new Date(`${statementStart}T12:00:00`)
  statementPreviousEnd.setDate(statementPreviousEnd.getDate() - 1)
  const statementPreviousStart = new Date(statementPreviousEnd)
  statementPreviousStart.setDate(statementPreviousStart.getDate() - statementDayCount + 1)
  const statementPreviousEntries = allPaidEntries.filter((entry) => {
    const paymentDate = entry.paidAt?.slice(0, 10) ?? entry.date
    return paymentDate >= toIsoDate(statementPreviousStart)
      && paymentDate <= toIsoDate(statementPreviousEnd)
  })
  const statementPreviousPayments = activePayments.filter((payment) => payment.paidAt >= toIsoDate(statementPreviousStart) && payment.paidAt <= toIsoDate(statementPreviousEnd))
  const statementPreviousTotal = statementPreviousPayments.length > 0
    ? statementPreviousPayments.reduce((sum, payment) => sum + payment.amount, 0)
    : statementPreviousEntries.reduce((sum, entry) => sum + amountFor(entry), 0)
  const statementVariation = statementPreviousTotal > 0
    ? ((statementTotal - statementPreviousTotal) / statementPreviousTotal) * 100
    : statementTotal > 0 ? 100 : 0
  const statementAverage = (statementPayments.length || statementEntries.length) > 0
    ? statementTotal / (statementPayments.length || statementEntries.length)
    : 0
  const statementCount = statementPayments.length || statementEntries.length
  const statementByJob = statementPayments.length > 0
    ? statementPayments.reduce((groups, payment) => {
    const jobName = getJob(payment.jobId)?.name ?? 'Lavoro'
    const current = groups.get(jobName) ?? { entries: 0, total: 0 }
    current.entries += 1
    current.total += payment.amount
    groups.set(jobName, current)
    return groups
  }, new Map<string, { entries: number; total: number }>())
    : [...statementEntries].reduce((groups, entry) => {
      const jobName = getJob(entry.jobId)?.name ?? 'Lavoro'
      const current = groups.get(jobName) ?? { entries: 0, total: 0 }
      current.entries += 1
      current.total += amountFor(entry)
      groups.set(jobName, current)
      return groups
    }, new Map<string, { entries: number; total: number }>())

  const beginPaymentEdit = (entry: Entry) => {
    setEditingPaymentId(entry.id)
    setEditPaymentDate(entry.paidAt?.slice(0, 10) ?? entry.date)
    setEditPaymentMethod(entry.paymentMethod ?? '')
    setEditPaymentNote(entry.paymentNote ?? '')
    setPaymentCancellation(null)
  }

  const savePaymentEdit = async () => {
    if (!editingPaymentId || !editPaymentDate) return
    await onUpdatePayment(editingPaymentId, editPaymentDate, editPaymentMethod || null, editPaymentNote.trim() || null)
    setEditingPaymentId(null)
  }

  const confirmPaymentCancellation = async () => {
    if (!paymentCancellation) return
    if (paymentCancellation.type === 'entry') {
      await onCancelPayment(paymentCancellation.entry.id)
    } else {
      const cancelled = await onCancelPaymentTransaction(paymentCancellation.payment.id)
      if (!cancelled) return
    }
    setPaymentCancellation(null)
  }

  const renderPaidEntry = (entry: Entry) => {
    const isEditing = editingPaymentId === entry.id
    const managedByLedger = payments.some((payment) =>
      payment.status === 'completed' && payment.allocations.some((allocation) => allocation.entryId === entry.id),
    )
    const job = getJob(entry.jobId)
    return (
      <div key={entry.id} className="rounded-2xl border border-border/80 bg-background/40 p-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-success/30 bg-success/10 text-success">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          {isEditing ? (
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-bold">Modifica dettagli pagamento</p>
              <DateTimePicker mode="date" value={editPaymentDate} onChange={setEditPaymentDate} label="Data pagamento modificata" />
              <Select value={editPaymentMethod} onChange={setEditPaymentMethod} options={[{ value: '', label: 'Non specificato' }, { value: 'bonifico', label: 'Bonifico bancario' }, { value: 'contanti', label: 'Contanti' }, { value: 'carta', label: 'Carta' }, { value: 'paypal', label: 'PayPal' }, { value: 'altro', label: 'Altro' }]} />
              <input type="text" value={editPaymentNote} onChange={(event) => setEditPaymentNote(event.target.value)} placeholder="Nota o riferimento" className="select-modern" maxLength={120} aria-label="Nota pagamento modificata" />
              <div className="flex gap-2"><Button size="sm" onClick={() => void savePaymentEdit()}>Salva</Button><Button size="sm" variant="outline" onClick={() => setEditingPaymentId(null)}>Annulla</Button></div>
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{job?.name ?? 'Lavoro'}{job?.client ? ` · ${job.client}` : ''}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {entry.paidAt ? `Ricevuto il ${formatDateLongItalian(entry.paidAt.slice(0, 10))}` : `Registrato il ${formatDateLongItalian(entry.date)}`}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-black text-success">{formatCurrency(amountFor(entry))}</p>
              </div>
              {(entry.paymentMethod || entry.paymentNote) && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {[entry.paymentMethod, entry.paymentNote].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          )}
          {!isEditing && !managedByLedger && (
            <div className="flex shrink-0 flex-col gap-1">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => beginPaymentEdit(entry)} aria-label="Modifica dettagli pagamento"><Pencil className="h-3.5 w-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 bg-destructive/10 text-destructive hover:bg-destructive hover:text-destructive-foreground" onClick={() => setPaymentCancellation({ type: 'entry', entry })} aria-label="Annulla pagamento"><WalletCards className="h-3.5 w-3.5" /></Button>
            </div>
          )}
        </div>
        {managedByLedger && <p className="mt-2 text-[10px] text-muted-foreground">Gestisci questo incasso dalla cronologia pagamenti.</p>}
      </div>
    )
  }

  if (showStatement) {
    return (
      <div className="space-y-4 pb-24">
        <button type="button" onClick={() => setShowStatement(false)} className="flex min-h-10 items-center gap-2 rounded-xl text-sm font-semibold text-muted-foreground transition-colors hover:text-primary">
          <ArrowLeft className="h-4 w-4" /> Torna ai pagamenti
        </button>
        <div>
          <p className="text-sm text-muted-foreground">Incassi</p>
          <h2 className="text-2xl font-black">Estratto conto</h2>
          <p className="mt-1 text-xs text-muted-foreground">Storico degli importi ricevuti nel periodo selezionato.</p>
        </div>

        <Card className="overflow-hidden">
          <CardContent className="relative p-4">
            <div className="absolute inset-y-0 left-0 w-1 bg-success" />
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-success/10 text-success"><ReceiptText className="h-5 w-5" /></div>
                <div>
                  <p className="text-xs font-semibold text-muted-foreground">Totale ricevuto</p>
                  <p className="mt-1 text-3xl font-black text-success">{formatCurrency(statementTotal)}</p>
                </div>
              </div>
              <p className="rounded-full bg-surface-raised px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                {statementCount} {statementCount === 1 ? 'operazione' : 'operazioni'}
              </p>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Media per operazione</p>
              <p className="mt-2 text-xl font-black">{formatCurrency(statementAverage)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{statementCount} pagamenti ricevuti</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Rispetto periodo precedente</p>
              <p className={`mt-2 text-xl font-black ${statementVariation >= 0 ? 'text-success' : 'text-destructive'}`}>
                {statementVariation >= 0 ? '+' : ''}{statementVariation.toFixed(1)}%
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">Prima: {formatCurrency(statementPreviousTotal)}</p>
            </CardContent>
          </Card>
        </div>

        {statementByJob.size > 0 && (
          <Card>
            <CardContent className="p-4">
              <p className="text-sm font-bold">Ripartizione incassi</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Totale ricevuto per lavoro nel periodo</p>
              <div className="mt-3 space-y-2">
                {[...statementByJob.entries()]
                  .sort(([, first], [, second]) => second.total - first.total)
                  .map(([name, summary]) => (
                    <div key={name} className="flex items-center justify-between rounded-xl border border-border/70 bg-background/40 px-3 py-2.5">
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-xs font-bold">{name}</p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">{summary.entries} {summary.entries === 1 ? 'operazione' : 'operazioni'}</p>
                      </div>
                      <p className="shrink-0 text-sm font-black text-success">{formatCurrency(summary.total)}</p>
                    </div>
                  ))}
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex items-center gap-2"><CalendarRange className="h-4 w-4 text-primary" /><p className="text-sm font-bold">Intervallo estratto conto</p></div>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted/60 p-1">
              {([['day', 'Giorno'], ['week', 'Settimana'], ['month', 'Mese'], ['quarter', 'Trim.'], ['semester', '6 mesi'], ['year', 'Anno'], ['custom', 'Date']] as const).map(([value, label]) => (
                <button key={value} type="button" onClick={() => { setStatementPeriod(value); setStatementOffset(0) }} className={`rounded-lg px-1 py-2 text-[11px] font-semibold ${statementPeriod === value ? 'bg-primary text-primary-foreground shadow-md' : 'text-muted-foreground hover:bg-surface-raised hover:text-foreground'}`}>
                  {label}
                </button>
              ))}
            </div>
            {statementPeriod === 'custom' ? (
              <div className="flex gap-2">
                <DateTimePicker mode="date" value={statementFrom} onChange={setStatementFrom} label="Data iniziale estratto conto" className="flex-1" />
                <DateTimePicker mode="date" value={statementTo} onChange={setStatementTo} label="Data finale estratto conto" className="flex-1" />
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <button type="button" onClick={() => setStatementOffset((value) => value - 1)} aria-label="Intervallo precedente">←</button>
                <span>{formatDateItalian(statementStart)} – {formatDateItalian(statementEnd)}</span>
                <button type="button" onClick={() => setStatementOffset((value) => value + 1)} aria-label="Intervallo successivo">→</button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            {statementCount === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nessun incasso nel periodo selezionato.</p> : statementPayments.length > 0 ? (
              <div className="space-y-2">
                {statementPayments.map((payment) => (
                  <div key={payment.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-surface-raised/35 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{getJob(payment.jobId)?.name ?? 'Lavoro'}</p>
                      <p className="text-xs text-muted-foreground">{formatDateItalian(payment.paidAt)}{payment.paymentMethod ? ` · ${payment.paymentMethod}` : ''}</p>
                      {payment.paymentNote && <p className="text-xs text-muted-foreground">{payment.paymentNote}</p>}
                    </div>
                    <p className="shrink-0 text-sm font-bold text-success">{formatCurrency(payment.amount)}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {statementEntries.map(renderPaidEntry)}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }
  const selectedEntries = unpaidEntries.filter((entry) => selectedIds.includes(entry.id))
  const selectedMinutes = selectedEntries.reduce((sum, entry) => sum + entry.minutes + entry.overtimeMinutes, 0)
  const selectedAmount = selectedEntries.reduce((sum, entry) => sum + amountDueFor(entry), 0)
  const currentMonth = toIsoDate(new Date()).slice(0, 7)
  const receivedThisMonth = activePayments.length > 0
    ? activePayments.filter((payment) => payment.paidAt.startsWith(currentMonth)).reduce((sum, payment) => sum + payment.amount, 0)
    : entries.filter((entry) => entry.paid && (entry.paidAt?.slice(0, 7) ?? '') === currentMonth).reduce((sum, entry) => sum + amountFor(entry), 0)
  const dueThisMonth = entries.filter((entry) => entry.date.startsWith(currentMonth)).reduce((sum, entry) => sum + amountDueFor(entry), 0)

  const groupedEntries = (() => {
    const groups = new Map<string, Entry[]>()
    visibleUnpaidEntries.forEach((entry) => groups.set(entry.jobId, [...(groups.get(entry.jobId) ?? []), entry]))
    return [...groups.entries()].sort(([, first], [, second]) => second[0].date.localeCompare(first[0].date))
  })()

  const toggleEntry = (id: string) => {
    setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  const toggleJob = (jobEntries: Entry[]) => {
    const ids = jobEntries.map((entry) => entry.id)
    const allSelected = ids.every((id) => selectedIds.includes(id))
    setSelectedIds((current) => allSelected
      ? current.filter((id) => !ids.includes(id))
      : [...new Set([...current, ...ids])])
  }

  const selectAll = () => {
    const visibleIds = visibleUnpaidEntries.map((entry) => entry.id)
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id))
    setSelectedIds((current) => allVisibleSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])])
  }

  const confirmPayment = async () => {
    const saved = await onMarkEntriesPaid(selectedEntries.map((entry) => entry.id), paymentDate, paymentMethod || null, paymentNote.trim() || null)
    if (!saved) return
    setSelectedIds([])
    setPaymentMethod('')
    setPaymentNote('')
    setPaymentDate(toIsoDate(new Date()))
    setShowPaymentDetails(false)
  }

  const visibleGrossDue = visibleUnpaidEntries.reduce((sum, entry) => sum + amountDueFor(entry), 0)
  const visibleAdvances = clientFilter === 'all'
    ? advances
    : advances.filter((item) => item.client === clientFilter)
  const visibleAdvancesTotal = visibleAdvances.reduce((sum, item) => sum + item.amount, 0)
  const visibleNetRemaining = Math.max(0, visibleGrossDue - visibleAdvancesTotal)
  const totalAllAdvances = advances.reduce((sum, item) => sum + item.amount, 0)
  const jobsWithDue = jobs.filter((job) => entries.some((entry) => entry.jobId === job.id && amountDueFor(entry) > 0))
  const selectedPartialJob = jobsWithDue.find((job) => job.id === partialJobId) ?? jobsWithDue[0]
  const selectedPartialEntries = selectedPartialJob
    ? entries.filter((entry) => entry.jobId === selectedPartialJob.id && amountDueFor(entry) > 0)
    : []
  const selectedPartialDue = selectedPartialEntries.reduce((sum, entry) => sum + amountDueFor(entry), 0)
  const partialAmountValue = Number(partialAmount)
  const partialPreview = Number.isFinite(partialAmountValue) && partialAmountValue > 0
    ? allocateOldestFirst(selectedPartialEntries.map((entry) => ({
      id: entry.id,
      date: entry.date,
      start: entry.start,
      amount: amountFor(entry),
      amountPaid: entry.amountPaid ?? 0,
    })), partialAmountValue)
    : []

  const submitPartialPayment = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedPartialJob || partialAmountValue <= 0 || partialAmountValue > selectedPartialDue) return
    const saved = await onRecordPartialPayment(
      selectedPartialJob.id,
      partialAmountValue,
      partialDate,
      partialMethod || null,
      partialNote.trim() || null,
    )
    if (saved) {
      setPartialAmount('')
      setPartialJobId('')
      setPartialNote('')
      setPartialMethod('')
      setPartialDate(toIsoDate(new Date()))
      setShowPartialDetails(false)
      setShowPartialForm(false)
    }
  }

  return (
    <div className="space-y-3.5 pb-24">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Incassi</p>
          <h2 className="text-2xl font-black tracking-tight">Pagamenti</h2>
        </div>
        <Button variant="outline" size="sm" className="rounded-full text-xs" onClick={() => setShowStatement(true)}>
          <ReceiptText className="mr-1.5 h-3.5 w-3.5" /> Estratto conto
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Card><CardContent className="px-3.5 py-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Ricevuto</p><p className="mt-1 text-xl font-black text-success">{formatCurrency(receivedThisMonth)}</p><p className="mt-0.5 text-[10px] text-muted-foreground">Questo mese</p></CardContent></Card>
        <Card><CardContent className="px-3.5 py-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Da ricevere</p><p className="mt-1 text-xl font-black text-primary">{formatCurrency(dueThisMonth)}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{totalAllAdvances > 0 ? `Ancora da ricevere: ${formatCurrency(Math.max(0, dueThisMonth - totalAllAdvances))}` : 'Questo mese'}</p></CardContent></Card>
      </div>

      <Card className="border-primary/40">
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-primary/12 p-2.5 text-primary"><WalletCards className="h-5 w-5" /></div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Stai confermando</p>
                <p className="text-2xl font-black text-primary">{formatCurrency(selectedAmount)}</p>
              </div>
            </div>
            <p className="text-right text-[11px] text-muted-foreground">
              <span className="block font-semibold text-foreground">{selectedEntries.length} {selectedEntries.length === 1 ? 'voce' : 'voci'}</span>
              {formatDuration(selectedMinutes)}
            </p>
          </div>
          <Button className="w-full" disabled={selectedEntries.length === 0} onClick={() => void confirmPayment()}>
            <CheckCircle2 className="mr-2 h-4 w-4" /> Conferma come pagato
          </Button>
          <button type="button" onClick={() => setShowPaymentDetails((value) => !value)} className="mx-auto block text-xs font-semibold text-primary">
            {showPaymentDetails ? 'Nascondi dettagli facoltativi' : 'Aggiungi dettagli facoltativi'}
          </button>
          {showPaymentDetails && <div className="space-y-3 rounded-[14px] border border-border/70 bg-surface-raised/50 p-3">
            <div className="text-xs text-muted-foreground"><p>Data pagamento</p>
              <DateTimePicker mode="date" value={paymentDate} onChange={setPaymentDate} label="Data pagamento" className="mt-1" />
            </div>
            <label className="block text-xs text-muted-foreground">Metodo di pagamento
              <Select value={paymentMethod} onChange={setPaymentMethod} className="mt-1" options={[{ value: '', label: 'Non specificato' }, { value: 'bonifico', label: 'Bonifico bancario' }, { value: 'contanti', label: 'Contanti' }, { value: 'carta', label: 'Carta' }, { value: 'paypal', label: 'PayPal' }, { value: 'altro', label: 'Altro' }]} />
            </label>
            <label className="block text-xs text-muted-foreground">Nota o riferimento (facoltativo)
              <input type="text" value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} placeholder="Es. ricevuta, CRO, nota cliente" className="select-modern mt-1" maxLength={120} />
            </label>
          </div>}
        </CardContent>
      </Card>

      <div className="space-y-2">
        <div className="grid grid-cols-4 gap-1 rounded-[13px] bg-muted/60 p-1">
          {([['last30', '30 giorni'], ['month', 'Mese'], ['quarter', 'Trim.'], ['custom', 'Date']] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => { setPeriod(value); setOffset(0) }} className={`rounded-[10px] px-1 py-1.5 text-[11px] font-semibold transition-all ${period === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              {label}
            </button>
          ))}
        </div>
        {period === 'custom' ? (
          <div className="flex gap-2">
            <DateTimePicker mode="date" value={customFrom} onChange={setCustomFrom} label="Data iniziale" className="flex-1" />
            <DateTimePicker mode="date" value={customTo} onChange={setCustomTo} label="Data finale" className="flex-1" />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setOffset((value) => value - 1)} className="rounded-lg px-2 py-1 hover:bg-muted/50" aria-label="Periodo precedente">←</button>
              <span className="font-medium">{formatDateItalian(startDate)} – {formatDateItalian(endDate)}</span>
              <button type="button" onClick={() => setOffset((value) => value + 1)} className="rounded-lg px-2 py-1 hover:bg-muted/50" aria-label="Periodo successivo">→</button>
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
      </div>

      {unpaidClients.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setClientFilter('all')}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
              clientFilter === 'all' ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border/80 bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            Tutti
          </button>
          {unpaidClients.map((client) => (
            <button
              key={client}
              type="button"
              onClick={() => setClientFilter(client)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all active:scale-95 ${
                clientFilter === client ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border/80 bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {client}
            </button>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Da pagare</p><p className="text-xs text-muted-foreground">{visibleUnpaidEntries.length} voci nel periodo</p></div>
            <button type="button" onClick={selectAll} className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary active:scale-95">{visibleUnpaidEntries.length > 0 && visibleUnpaidEntries.every((entry) => selectedIds.includes(entry.id)) ? 'Deseleziona' : 'Seleziona tutte'}</button>
          </div>
          {groupedEntries.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nessun pagamento da confermare nel periodo.</p> : (
            <div className="space-y-3">
              {groupedEntries.map(([jobId, jobEntries]) => {
                const job = getJob(jobId)
                const jobSelected = jobEntries.filter((entry) => selectedIds.includes(entry.id))
                return (
                  <div key={jobId} className="overflow-hidden rounded-[16px] border border-border/70 bg-surface-raised/35">
                    <div className="flex w-full items-center gap-3 p-3 text-left">
                      <input type="checkbox" checked={jobSelected.length === jobEntries.length} onChange={() => toggleJob(jobEntries)} className="h-5 w-5 accent-primary" aria-label={`Seleziona ${job?.name ?? 'lavoro'}`} />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{job?.name ?? 'Lavoro'}</span><span className="block text-xs text-muted-foreground">{job?.client || 'Nessun cliente'} · {jobSelected.length}/{jobEntries.length} selezionate</span></span>
                      <span className="text-sm font-bold">{formatCurrency(jobEntries.reduce((sum, entry) => sum + amountDueFor(entry), 0))}</span>
                    </div>
                    <div className="border-t border-border/60 bg-card/60 px-3">
                      {jobEntries.map((entry) => (
                        <label key={entry.id} className="flex cursor-pointer items-center gap-3 border-b border-border/50 py-2.5 last:border-0">
                          <input type="checkbox" checked={selectedIds.includes(entry.id)} onChange={() => toggleEntry(entry.id)} className="h-5 w-5 accent-primary" />
                          <span className="min-w-0 flex-1"><span className="block text-xs font-semibold">{formatDateLongItalian(entry.date)} · {entry.start}–{entry.end}</span><span className="text-[11px] text-muted-foreground">{formatDuration(entry.minutes + entry.overtimeMinutes)}</span></span>
                          <span className="text-xs font-bold">{formatCurrency(amountDueFor(entry))}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold">Pagamenti parziali</p>
              <p className="text-xs text-muted-foreground">Gli importi vengono assegnati alle ore più vecchie del lavoro.</p>
            </div>
            <Button type="button" variant="outline" size="sm" className="shrink-0 rounded-full" disabled={jobsWithDue.length === 0} onClick={() => setShowPartialForm(true)}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Registra
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          <button type="button" onClick={() => setShowPaymentHistory((value) => !value)} className="flex w-full items-center justify-between text-sm font-semibold">
            <span>Cronologia incassi ({payments.length})</span>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${showPaymentHistory ? 'rotate-180' : ''}`} />
          </button>
          {showPaymentHistory && <div className="mt-3 space-y-2 border-t border-border/60 pt-3">
            {payments.length === 0 ? <p className="py-3 text-center text-xs text-muted-foreground">Non ci sono ancora pagamenti registrati.</p> : [...payments].sort((first, second) => second.paidAt.localeCompare(first.paidAt)).map((payment) => {
              const job = getJob(payment.jobId)
              return (
                <div key={payment.id} className="rounded-xl border border-border/60 bg-surface-raised/35 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{job?.name ?? 'Lavoro'}</p>
                      <p className="text-xs text-muted-foreground">{formatDateItalian(payment.paidAt)}{payment.paymentMethod ? ` · ${payment.paymentMethod}` : ''}</p>
                      {payment.paymentNote && <p className="mt-1 text-xs text-muted-foreground">{payment.paymentNote}</p>}
                    </div>
                    <div className="text-right">
                      <p className={`text-sm font-bold ${payment.status === 'completed' ? 'text-success' : 'text-muted-foreground line-through'}`}>{formatCurrency(payment.amount)}</p>
                      <p className="text-[10px] text-muted-foreground">{payment.status === 'completed' ? 'Registrato' : 'Annullato'}</p>
                    </div>
                  </div>
                  {payment.events.length > 0 && <div className="mt-2 border-t border-border/50 pt-2 text-[10px] text-muted-foreground">
                    {payment.events.map((item) => <p key={item.id}>{item.eventType === 'created' ? 'Registrato' : 'Annullato'} · {new Date(item.createdAt).toLocaleString('it-IT')}</p>)}
                  </div>}
                  {payment.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => setPaymentCancellation({ type: 'transaction', payment })}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground"
                    >
                      <WalletCards className="h-3.5 w-3.5" /> Annulla incasso
                    </button>
                  )}
                </div>
              )
            })}
          </div>}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Acconti</p>
              <p className="text-xs text-muted-foreground">
                Ancora da ricevere: <strong className="text-foreground">{formatCurrency(visibleNetRemaining)}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAdvanceForm(true)}
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" /> Acconto
            </button>
          </div>
          {visibleAdvances.length > 0 && (
            <div className="divide-y divide-border/60 rounded-[14px] border border-border/60 bg-surface-raised/35 px-3">
              {visibleAdvances.map((adv) => (
                <div key={adv.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{adv.client} · <span className="text-success">-{formatCurrency(adv.amount)}</span></p>
                    <p className="text-[11px] text-muted-foreground">{formatDateItalian(adv.date)}{adv.note ? ` · ${adv.note}` : ''}</p>
                  </div>
                  <button type="button" onClick={() => removeAdvance(adv.id)} className="p-1 text-muted-foreground hover:text-destructive" aria-label={`Rimuovi acconto ${adv.client}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {paidEntries.length > 0 && <Card>
        <CardContent className="p-4">
          <button type="button" onClick={() => { const next = !showPaid; setShowPaid(next); localStorage.setItem('workflow-payments-show-paid', String(next)) }} className="flex w-full items-center justify-between text-sm font-bold">
            <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-success" /> Già pagati ({paidEntries.length})</span>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${showPaid ? 'rotate-180' : ''}`} />
          </button>
          {showPaid && <div className="mt-3 space-y-2 border-t border-border/60 pt-3">{paidEntries.map(renderPaidEntry)}</div>}
        </CardContent>
      </Card>}

      {showPartialForm && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="partial-payment-title">
          <Card className="sheet-enter max-h-[90dvh] w-full max-w-md overflow-y-auto">
            <CardContent className="space-y-4 p-5">
              <div>
                <h3 id="partial-payment-title" className="font-bold">Registra un pagamento parziale</h3>
                <p className="mt-1 text-xs text-muted-foreground">L’importo verrà assegnato prima alle ore più vecchie del lavoro.</p>
              </div>
              <form onSubmit={(event) => void submitPartialPayment(event)} className="space-y-3">
                <label className="block text-xs text-muted-foreground">Lavoro
                  <Select
                    value={selectedPartialJob?.id ?? ''}
                    onChange={(value) => { setPartialJobId(value); setPartialAmount('') }}
                    className="mt-1"
                    options={jobsWithDue.map((job) => ({ value: job.id, label: `${job.name}${job.client ? ` · ${job.client}` : ''}` }))}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs text-muted-foreground">Importo
                    <Input type="number" inputMode="decimal" min="0.01" step="0.01" max={selectedPartialDue.toFixed(2)} value={partialAmount} onChange={(event) => setPartialAmount(event.target.value)} placeholder="€" className="mt-1" required />
                  </label>
                  <div className="text-xs text-muted-foreground"><p>Data</p>
                    <DateTimePicker mode="date" value={partialDate} onChange={setPartialDate} label="Data del pagamento parziale" className="mt-1" />
                  </div>
                </div>
                <p className="rounded-xl bg-surface-raised/70 px-3 py-2 text-xs text-muted-foreground">
                  Ancora da ricevere: <strong className="text-foreground">{formatCurrency(selectedPartialDue)}</strong>
                </p>
                {partialPreview.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-border/70 bg-background/60 p-3 text-xs">
                    <p className="font-semibold">Ripartizione prevista</p>
                    {partialPreview.map((allocation) => {
                      const item = selectedPartialEntries.find((candidate) => candidate.id === allocation.entryId)
                      return <p key={allocation.entryId} className="flex justify-between gap-2 text-muted-foreground"><span>{item ? formatDateItalian(item.date) : 'Registrazione'}</span><span>{formatCurrency(allocation.amount)}</span></p>
                    })}
                  </div>
                )}
                <button type="button" onClick={() => setShowPartialDetails((value) => !value)} className="text-xs font-semibold text-primary">
                  {showPartialDetails ? 'Nascondi dettagli' : 'Metodo e nota (facoltativi)'}
                </button>
                {showPartialDetails && <div className="space-y-2">
                  <Select value={partialMethod} onChange={setPartialMethod} options={[{ value: '', label: 'Metodo non specificato' }, { value: 'bonifico', label: 'Bonifico bancario' }, { value: 'contanti', label: 'Contanti' }, { value: 'carta', label: 'Carta' }, { value: 'paypal', label: 'PayPal' }, { value: 'altro', label: 'Altro' }]} />
                  <Input value={partialNote} onChange={(event) => setPartialNote(event.target.value)} placeholder="Nota o riferimento" maxLength={120} />
                </div>}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button type="button" variant="outline" onClick={() => setShowPartialForm(false)}>Indietro</Button>
                  <Button type="submit" disabled={!selectedPartialJob || !Number.isFinite(partialAmountValue) || partialAmountValue <= 0 || partialAmountValue > selectedPartialDue}>
                    Registra {partialAmountValue > 0 ? formatCurrency(partialAmountValue) : 'pagamento'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {showAdvanceForm && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="advance-payment-title">
          <Card className="sheet-enter w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div>
                <h3 id="advance-payment-title" className="font-bold">Registra un acconto</h3>
                <p className="mt-1 text-xs text-muted-foreground">L’acconto verrà sottratto da quanto resta da ricevere per il cliente.</p>
              </div>
              <form onSubmit={addAdvance} className="space-y-3">
                <label className="block text-xs text-muted-foreground">Cliente
                  <Select
                    value={advanceClient || (clientFilter !== 'all' ? clientFilter : availableAdvanceClients[0] || 'Generale')}
                    onChange={setAdvanceClient}
                    className="mt-1"
                    options={
                      availableAdvanceClients.length > 0
                        ? availableAdvanceClients.map((client) => ({ value: client, label: client }))
                        : [{ value: 'Generale', label: 'Generale' }]
                    }
                  />
                </label>
                <label className="block text-xs text-muted-foreground">Importo
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0.5"
                    step="0.5"
                    value={advanceAmount}
                    onChange={(event) => setAdvanceAmount(event.target.value)}
                    placeholder="€"
                    aria-label="Importo acconto"
                    className="mt-1"
                    required
                  />
                </label>
                <label className="block text-xs text-muted-foreground">Nota (facoltativa)
                  <Input
                    value={advanceNote}
                    onChange={(event) => setAdvanceNote(event.target.value)}
                    placeholder="Es. acconto per il mese"
                    aria-label="Nota acconto"
                    className="mt-1"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button type="button" variant="outline" onClick={() => setShowAdvanceForm(false)}>Indietro</Button>
                  <Button type="submit">Salva acconto</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {paymentCancellation && (() => {
        const isTransaction = paymentCancellation.type === 'transaction'
        const jobId = isTransaction ? paymentCancellation.payment.jobId : paymentCancellation.entry.jobId
        const amount = isTransaction ? paymentCancellation.payment.amount : amountFor(paymentCancellation.entry)
        const date = isTransaction ? paymentCancellation.payment.paidAt : paymentCancellation.entry.paidAt?.slice(0, 10) ?? paymentCancellation.entry.date
        const job = getJob(jobId)
        return (
          <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="payment-cancel-title">
            <Card className="sheet-enter w-full max-w-md">
              <CardContent className="space-y-4 p-5">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                    <WalletCards className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 id="payment-cancel-title" className="font-bold">Annullare questo incasso?</h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      Annullando {formatCurrency(amount)}, questa somma tornerà tra gli importi da ricevere. Le ore registrate non verranno eliminate.
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl border border-border bg-background/60 p-3">
                  <p className="text-sm font-bold">{job?.name ?? 'Lavoro'}{job?.client ? ` · ${job.client}` : ''}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Incasso del {formatDateItalian(date)}</p>
                  <p className="mt-2 text-right text-base font-black text-destructive">{formatCurrency(amount)}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" onClick={() => setPaymentCancellation(null)}>Indietro</Button>
                  <Button type="button" className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => void confirmPaymentCancellation()}>
                    Annulla incasso
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )
      })()}
    </div>
  )
}

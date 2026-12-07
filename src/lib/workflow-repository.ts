/** Loads and maps workspace records, using IndexedDB for offline reads and queued writes. */
import { db, type LocalEntry } from '@/db'
import { getDefaultJobColor } from '@/lib/job-colors'
import { defaultGoals, type WorkGoals } from '@/lib/goals'
import {
  completeRecurringShiftImport,
  hasPendingRecurringShiftImport,
  loadRecurringShifts,
  saveRecurringShifts,
  type RecurringShift,
} from '@/lib/recurring-shifts'
import { supabase } from '@/lib/supabase'
import { normalizeClientName } from '@/lib/clients'
import type { RateVersion } from '@/lib/job-rates'

export interface Client {
  id: string
  name: string
  email: string
  phone: string
  billingAddress: string
  taxId: string
}

export interface Job {
  id: string
  name: string
  client: string
  clientId: string | null
  rateHistory: RateVersion[]
  rate: number
  overtimeEnabled: boolean
  overtimeMultiplier: number
  color: string
  presets: Array<{ id: string; start: string; end: string }>
}

export interface Entry {
  id: string
  jobId: string
  date: string
  start: string
  end: string
  minutes: number
  rate: number
  paid: boolean
  amountPaid: number
  paidAt: string | null
  paymentMethod: string | null
  paymentNote: string | null
  breakMinutes: number
  overtimeMinutes: number
  overtimeRate: number
  deletedAt: string | null
  note: string
}

export interface PaymentEvent {
  id: string
  eventType: 'created' | 'cancelled'
  details: Record<string, unknown>
  createdAt: string
}

export interface Payment {
  id: string
  jobId: string
  amount: number
  paidAt: string
  paymentMethod: string | null
  paymentNote: string | null
  status: 'completed' | 'cancelled'
  cancelledAt: string | null
  createdAt: string
  events: PaymentEvent[]
  allocations: Array<{ entryId: string; amount: number }>
}

interface RemoteJob {
  id: string
  name: string
  client: string | null
  rate: number
  overtime_enabled: boolean
  overtime_multiplier: number
  color: string | null
}

interface RemotePreset {
  id: string
  job_id: string
  start_time: string
  end_time: string
}

interface RemoteEntry {
  id: string
  job_id: string
  date: string
  start_time: string
  end_time: string
  minutes: number
  rate: number
  paid: boolean
  amount_paid?: number
  paid_at: string | null
  payment_method: string | null
  payment_note: string | null
  break_minutes: number
  overtime_minutes: number
  overtime_rate: number
  deleted_at: string | null
  note: string | null
}

interface RemoteRecurringShift {
  id: string
  job_id: string
  weekday: number
  start_time: string
  end_time: string
  break_minutes: number
}

interface RemoteClient {
  id: string
  name: string
  email: string | null
  phone: string | null
  billing_address: string | null
  tax_id: string | null
}

interface RemoteJobRate {
  id: string
  job_id: string
  effective_from: string
  rate: number
  overtime_enabled: boolean
  overtime_multiplier: number
}

interface RemotePayment {
  id: string
  job_id: string
  amount: number
  paid_at: string
  payment_method: string | null
  payment_note: string | null
  status: 'completed' | 'cancelled'
  cancelled_at: string | null
  created_at: string
}

interface RemotePaymentEvent {
  id: string
  payment_id: string
  event_type: 'created' | 'cancelled'
  details: Record<string, unknown>
  created_at: string
}

interface RemotePaymentAllocation {
  payment_id: string
  entry_id: string
  amount: number
}

export interface WorkspaceData {
  clients: Client[]
  jobs: Job[]
  entries: Entry[]
  payments: Payment[]
  trashEntries: Entry[]
  recurringShifts: RecurringShift[]
  goals?: WorkGoals
  notices: Array<{ message: string; severity: 'info' | 'error' }>
}

export const isMissingColumnError = (message: string | undefined, column: string) =>
  Boolean(message?.includes(column) && (message.includes('schema cache') || message.includes('does not exist')))

export const isMissingTableError = (message: string | undefined, table: string) => {
  const normalized = message?.toLowerCase() ?? ''
  return normalized.includes(table.toLowerCase())
    && (normalized.includes('schema cache') || normalized.includes('does not exist') || normalized.includes('could not find the table'))
}

const mapLocalEntry = (entry: LocalEntry): Entry => ({
  id: entry.id,
  jobId: entry.jobId,
  date: entry.date,
  start: entry.startTime,
  end: entry.endTime,
  minutes: entry.minutes,
  rate: entry.rate,
  paid: entry.paid,
  amountPaid: entry.amountPaid ?? 0,
  paidAt: entry.paidAt,
  paymentMethod: entry.paymentMethod,
  paymentNote: entry.paymentNote,
  breakMinutes: entry.breakMinutes,
  overtimeMinutes: entry.overtimeMinutes,
  overtimeRate: entry.overtimeRate,
  deletedAt: entry.deletedAt,
  note: entry.note,
})

export const loadWorkspaceData = async (userId: string, isOnline: boolean): Promise<WorkspaceData> => {
  if (!isOnline) {
    const [localClients, localJobs, localPresets, localEntries, localPayments] = await Promise.all([
      db.clients.toArray(),
      db.jobs.toArray(),
      db.presets.toArray(),
      db.entries.toArray(),
      db.payments.toArray(),
    ])
    const clients: Client[] = localClients.map((client) => ({
      id: client.id,
      name: client.name,
      email: client.email,
      phone: client.phone,
      billingAddress: client.billingAddress,
      taxId: client.taxId,
    }))
    const clientByName = new Map(clients.map((client) => [normalizeClientName(client.name), client]))
    localJobs.forEach((job) => {
      const normalized = normalizeClientName(job.client)
      if (normalized && !clientByName.has(normalized)) {
        const client = { id: `legacy:${normalized}`, name: job.client.trim(), email: '', phone: '', billingAddress: '', taxId: '' }
        clients.push(client)
        clientByName.set(normalized, client)
      }
    })
    const entries = localEntries.map(mapLocalEntry)
    return {
      clients,
      jobs: localJobs.map((job) => ({
        id: job.id,
        name: job.name,
        client: job.client,
        clientId: job.clientId ?? clientByName.get(normalizeClientName(job.client))?.id ?? null,
        rateHistory: job.rateHistory ?? [],
        rate: job.rate,
        overtimeEnabled: job.overtimeEnabled,
        overtimeMultiplier: job.overtimeMultiplier,
        color: job.color,
        presets: localPresets.filter((preset) => preset.jobId === job.id).map((preset) => ({
          id: preset.id,
          start: preset.startTime,
          end: preset.endTime,
        })),
      })),
      entries: entries.filter((entry) => !entry.deletedAt),
      payments: localPayments.map((payment) => ({
        id: payment.id,
        jobId: payment.jobId,
        amount: payment.amount,
        paidAt: payment.paidAt,
        paymentMethod: payment.paymentMethod,
        paymentNote: payment.paymentNote,
        status: payment.status,
        cancelledAt: payment.cancelledAt,
        createdAt: payment.createdAt,
        events: payment.events ?? [],
        allocations: payment.allocations ?? [],
      })),
      trashEntries: entries.filter((entry) => Boolean(entry.deletedAt)),
      recurringShifts: loadRecurringShifts(userId),
      notices: [],
    }
  }

  const notices: WorkspaceData['notices'] = []
  const expiry = new Date()
  expiry.setDate(expiry.getDate() - 30)
  const cleanupResult = await supabase.from('entries').delete().lt('deleted_at', expiry.toISOString())
  if (cleanupResult.error && !isMissingColumnError(cleanupResult.error.message, 'deleted_at')) {
    notices.push({ message: cleanupResult.error.message, severity: 'error' })
  }

  const [jobsWithOvertime, presetsResult, entriesWithFeatures, settingsResult, recurringShiftsResult, clientsResult, jobRatesResult, paymentsResult, paymentEventsResult, paymentAllocationsResult] = await Promise.all([
    supabase.from('jobs').select('id,name,client,rate,overtime_enabled,overtime_multiplier,color').order('name'),
    supabase.from('presets').select('id,job_id,start_time,end_time'),
    supabase.from('entries').select('id,job_id,date,start_time,end_time,minutes,rate,amount_paid,break_minutes,overtime_minutes,overtime_rate,paid,paid_at,payment_method,payment_note,deleted_at,note').order('date', { ascending: false }),
    supabase.from('settings').select('monthly_hours_goal,monthly_earnings_goal,weekly_hours_goal,job_monthly_earnings_goals').maybeSingle(),
    supabase.from('recurring_shifts').select('id,job_id,weekday,start_time,end_time,break_minutes').order('weekday'),
    supabase.from('clients').select('id,name,email,phone,billing_address,tax_id').order('name'),
    supabase.from('job_rate_history').select('id,job_id,effective_from,rate,overtime_enabled,overtime_multiplier').order('effective_from'),
    supabase.from('payment_transactions').select('id,job_id,amount,paid_at,payment_method,payment_note,status,cancelled_at,created_at').order('paid_at', { ascending: false }),
    supabase.from('payment_events').select('id,payment_id,event_type,details,created_at').order('created_at', { ascending: false }),
    supabase.from('payment_allocations').select('payment_id,entry_id,amount'),
  ])

  let jobsData = (jobsWithOvertime.data ?? []) as RemoteJob[]
  let jobsError = jobsWithOvertime.error
  if (jobsWithOvertime.error?.message.includes('overtime_enabled')) {
    const fallbackJobs = await supabase.from('jobs').select('id,name,client,rate,color').order('name')
    jobsData = (fallbackJobs.data ?? []) as RemoteJob[]
    jobsError = fallbackJobs.error
  }
  if (jobsError?.message.includes('color')) {
    const fallbackJobs = await supabase.from('jobs').select('id,name,client,rate,overtime_enabled,overtime_multiplier').order('name')
    jobsData = (fallbackJobs.data ?? []) as RemoteJob[]
    jobsError = fallbackJobs.error
  }

  let entriesData = (entriesWithFeatures.data ?? []) as RemoteEntry[]
  let entriesError = entriesWithFeatures.error
  if (
    isMissingColumnError(entriesWithFeatures.error?.message, 'break_minutes')
    || isMissingColumnError(entriesWithFeatures.error?.message, 'deleted_at')
    || isMissingColumnError(entriesWithFeatures.error?.message, 'paid_at')
    || isMissingColumnError(entriesWithFeatures.error?.message, 'payment_method')
    || isMissingColumnError(entriesWithFeatures.error?.message, 'payment_note')
    || isMissingColumnError(entriesWithFeatures.error?.message, 'note')
    || isMissingColumnError(entriesWithFeatures.error?.message, 'amount_paid')
  ) {
    const fallbackEntries = await supabase.from('entries').select('id,job_id,date,start_time,end_time,minutes,rate,paid').order('date', { ascending: false })
    entriesData = (fallbackEntries.data ?? []) as RemoteEntry[]
    entriesError = fallbackEntries.error
  }

  const coreError = jobsError || presetsResult.error || entriesError
  if (coreError) throw new Error(coreError.message)

  let clients: Client[] = []
  if (!clientsResult.error) {
    clients = ((clientsResult.data ?? []) as RemoteClient[]).map((client) => ({
      id: client.id,
      name: client.name,
      email: client.email ?? '',
      phone: client.phone ?? '',
      billingAddress: client.billing_address ?? '',
      taxId: client.tax_id ?? '',
    }))
  } else if (isMissingTableError(clientsResult.error.message, 'clients')) {
    notices.push({ message: 'Per usare l’anagrafica clienti, esegui supabase/migration-clients.sql nel SQL Editor.', severity: 'info' })
  } else {
    notices.push({ message: `Impossibile caricare i clienti: ${clientsResult.error.message}`, severity: 'error' })
  }
  if (jobRatesResult.error && isMissingTableError(jobRatesResult.error.message, 'job_rate_history')) {
    notices.push({ message: 'Per conservare lo storico tariffe, esegui supabase/migration-job-rate-history.sql nel SQL Editor.', severity: 'info' })
  } else if (jobRatesResult.error) {
    notices.push({ message: `Impossibile caricare lo storico tariffe: ${jobRatesResult.error.message}`, severity: 'error' })
  }
  if (paymentsResult.error && isMissingTableError(paymentsResult.error.message, 'payment_transactions')) {
    notices.push({ message: 'Per registrare pagamenti parziali e conservarne lo storico, esegui supabase/migration-partial-payments.sql nel SQL Editor.', severity: 'info' })
  } else if (paymentsResult.error) {
    notices.push({ message: `Impossibile caricare i pagamenti: ${paymentsResult.error.message}`, severity: 'error' })
  }
  if (paymentEventsResult.error && !isMissingTableError(paymentEventsResult.error.message, 'payment_events')) {
    notices.push({ message: `Impossibile caricare la cronologia pagamenti: ${paymentEventsResult.error.message}`, severity: 'error' })
  }
  if (paymentAllocationsResult.error && !isMissingTableError(paymentAllocationsResult.error.message, 'payment_allocations')) {
    notices.push({ message: `Impossibile caricare la ripartizione dei pagamenti: ${paymentAllocationsResult.error.message}`, severity: 'error' })
  }
  const rateHistoryByJob = new Map<string, RateVersion[]>()
  ;((jobRatesResult.data ?? []) as RemoteJobRate[]).forEach((version) => {
    const history = rateHistoryByJob.get(version.job_id) ?? []
    history.push({
      id: version.id,
      effectiveFrom: version.effective_from,
      rate: Number(version.rate),
      overtimeEnabled: version.overtime_enabled,
      overtimeMultiplier: Number(version.overtime_multiplier),
    })
    rateHistoryByJob.set(version.job_id, history)
  })
  const clientByName = new Map(clients.map((client) => [normalizeClientName(client.name), client]))
  ;(jobsData as RemoteJob[]).forEach((job) => {
    const name = job.client?.trim() ?? ''
    const normalized = normalizeClientName(name)
    if (normalized && !clientByName.has(normalized)) {
      const client = { id: `legacy:${normalized}`, name, email: '', phone: '', billingAddress: '', taxId: '' }
      clients.push(client)
      clientByName.set(normalized, client)
    }
  })

  const jobs = (jobsData as RemoteJob[]).map((job, index) => ({
    id: job.id,
    name: job.name,
    client: clientByName.get(normalizeClientName(job.client ?? ''))?.name ?? job.client ?? '',
    clientId: clientByName.get(normalizeClientName(job.client ?? ''))?.id ?? null,
    rateHistory: rateHistoryByJob.get(job.id) ?? [],
    rate: Number(job.rate),
    overtimeEnabled: job.overtime_enabled ?? false,
    overtimeMultiplier: Number(job.overtime_multiplier ?? 1.5),
    color: job.color ?? getDefaultJobColor(index),
    presets: ((presetsResult.data ?? []) as RemotePreset[])
      .filter((preset) => preset.job_id === job.id)
      .map((preset) => ({ id: preset.id, start: preset.start_time.slice(0, 5), end: preset.end_time.slice(0, 5) })),
  }))

  const entries = ((entriesData ?? []) as RemoteEntry[]).map((entry) => ({
    id: entry.id,
    jobId: entry.job_id,
    date: entry.date,
    start: entry.start_time.slice(0, 5),
    end: entry.end_time.slice(0, 5),
    minutes: entry.minutes,
    rate: Number(entry.rate),
    paid: entry.paid,
    amountPaid: Number(entry.amount_paid ?? 0),
    paidAt: entry.paid_at ?? null,
    paymentMethod: entry.payment_method ?? null,
    paymentNote: entry.payment_note ?? null,
    breakMinutes: entry.break_minutes ?? 0,
    overtimeMinutes: entry.overtime_minutes ?? 0,
    overtimeRate: Number(entry.overtime_rate ?? 0),
    deletedAt: entry.deleted_at,
    note: entry.note ?? '',
  }))

  const eventsByPayment = new Map<string, PaymentEvent[]>()
  const allocationsByPayment = new Map<string, Array<{ entryId: string; amount: number }>>()
  ;((paymentEventsResult.data ?? []) as RemotePaymentEvent[]).forEach((event) => {
    const events = eventsByPayment.get(event.payment_id) ?? []
    events.push({
      id: event.id,
      eventType: event.event_type,
      details: event.details ?? {},
      createdAt: event.created_at,
    })
    eventsByPayment.set(event.payment_id, events)
  })
  ;((paymentAllocationsResult.data ?? []) as RemotePaymentAllocation[]).forEach((allocation) => {
    const allocations = allocationsByPayment.get(allocation.payment_id) ?? []
    allocations.push({ entryId: allocation.entry_id, amount: Number(allocation.amount) })
    allocationsByPayment.set(allocation.payment_id, allocations)
  })
  const payments: Payment[] = ((paymentsResult.data ?? []) as RemotePayment[]).map((payment) => ({
    id: payment.id,
    jobId: payment.job_id,
    amount: Number(payment.amount),
    paidAt: payment.paid_at,
    paymentMethod: payment.payment_method,
    paymentNote: payment.payment_note,
    status: payment.status,
    cancelledAt: payment.cancelled_at,
    createdAt: payment.created_at,
    events: eventsByPayment.get(payment.id) ?? [],
    allocations: allocationsByPayment.get(payment.id) ?? [],
  }))

  let recurringShifts = loadRecurringShifts(userId)
  if (recurringShiftsResult.error) {
    if (isMissingTableError(recurringShiftsResult.error.message, 'recurring_shifts')) {
      const warningKey = `workflow-recurring-shifts-schema-warning:${userId}`
      if (localStorage.getItem(warningKey) !== 'true') {
        notices.push({
          message: 'I turni ricorrenti restano su questo dispositivo finché non esegui la migration Supabase.',
          severity: 'info',
        })
        localStorage.setItem(warningKey, 'true')
      }
    } else {
      notices.push({ message: `Impossibile caricare i turni ricorrenti: ${recurringShiftsResult.error.message}`, severity: 'error' })
    }
  } else {
    const remote = ((recurringShiftsResult.data ?? []) as RemoteRecurringShift[]).map((shift) => ({
      id: shift.id,
      jobId: shift.job_id,
      weekday: shift.weekday,
      start: shift.start_time.slice(0, 5),
      end: shift.end_time.slice(0, 5),
      breakMinutes: shift.break_minutes,
    }))
    recurringShifts = remote
    if (hasPendingRecurringShiftImport(userId)) {
      const local = loadRecurringShifts(userId)
      if (local.length > 0) {
        const imported = await supabase.from('recurring_shifts').upsert(
          local.map((shift) => ({
            id: shift.id,
            user_id: userId,
            job_id: shift.jobId,
            weekday: shift.weekday,
            start_time: shift.start,
            end_time: shift.end,
            break_minutes: shift.breakMinutes,
          })),
          { onConflict: 'id' },
        )
        if (imported.error) {
          notices.push({ message: `Impossibile importare i turni locali: ${imported.error.message}`, severity: 'error' })
          recurringShifts = [...remote, ...local.filter((shift) => !remote.some((item) => item.id === shift.id))]
        } else {
          recurringShifts = [...remote, ...local.filter((shift) => !remote.some((item) => item.id === shift.id))]
          completeRecurringShiftImport(userId)
        }
      } else {
        completeRecurringShiftImport(userId)
      }
    }
    saveRecurringShifts(userId, recurringShifts)
  }

  let goals: WorkGoals | undefined
  if (settingsResult.data) {
    goals = {
      monthlyHours: Number(settingsResult.data.monthly_hours_goal ?? defaultGoals.monthlyHours),
      monthlyEarnings: Number(settingsResult.data.monthly_earnings_goal ?? defaultGoals.monthlyEarnings),
      weeklyHours: Number(settingsResult.data.weekly_hours_goal ?? defaultGoals.weeklyHours),
      jobMonthlyEarnings: (settingsResult.data.job_monthly_earnings_goals as Record<string, number>) ?? {},
    }
  }

  await db.transaction('rw', db.clients, db.jobs, db.presets, db.entries, db.payments, async () => {
    await db.clients.clear()
    await db.clients.bulkPut(clients.filter((client) => !client.id.startsWith('legacy:')).map((client) => ({
      ...client,
      synced: true,
      updatedAt: new Date().toISOString(),
    })))
    await db.jobs.clear()
    await db.jobs.bulkPut(jobs.map((job) => ({
      id: job.id,
      name: job.name,
      client: job.client,
      clientId: job.clientId,
      rateHistory: job.rateHistory,
      rate: job.rate,
      overtimeEnabled: job.overtimeEnabled,
      overtimeMultiplier: job.overtimeMultiplier,
      color: job.color,
      synced: true,
      updatedAt: new Date().toISOString(),
    })))
    await db.presets.clear()
    await db.presets.bulkPut(jobs.flatMap((job) => job.presets.map((preset) => ({
      id: preset.id,
      jobId: job.id,
      startTime: preset.start,
      endTime: preset.end,
      synced: true,
    }))))
    await db.entries.clear()
    await db.entries.bulkPut(entries.map((entry) => ({
      id: entry.id,
      jobId: entry.jobId,
      date: entry.date,
      startTime: entry.start,
      endTime: entry.end,
      minutes: entry.minutes,
      rate: entry.rate,
      paid: entry.paid,
      amountPaid: entry.amountPaid,
      paidAt: entry.paidAt,
      paymentMethod: entry.paymentMethod,
      paymentNote: entry.paymentNote,
      breakMinutes: entry.breakMinutes,
      overtimeMinutes: entry.overtimeMinutes,
      overtimeRate: entry.overtimeRate,
      deletedAt: entry.deletedAt,
      note: entry.note,
      synced: true,
      updatedAt: new Date().toISOString(),
    })))
    await db.payments.clear()
    await db.payments.bulkPut(payments.map((payment) => ({
      id: payment.id,
      jobId: payment.jobId,
      amount: payment.amount,
      paidAt: payment.paidAt,
      paymentMethod: payment.paymentMethod,
      paymentNote: payment.paymentNote,
      status: payment.status,
      cancelledAt: payment.cancelledAt,
      createdAt: payment.createdAt,
      events: payment.events,
      allocations: payment.allocations,
      synced: true,
    })))
  })

  return {
    clients,
    jobs,
    entries: entries.filter((entry) => !entry.deletedAt),
    payments,
    trashEntries: entries.filter((entry) => Boolean(entry.deletedAt)),
    recurringShifts,
    goals,
    notices,
  }
}

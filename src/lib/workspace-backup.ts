/** Defines the versioned workspace backup format and validates imported JSON files. */
import type { WorkGoals } from '@/lib/goals'
import type { RecurringShift } from '@/lib/recurring-shifts'
import type { Client, Entry, Job, Payment } from '@/lib/workflow-repository'

export interface WorkspaceBackup {
  schemaVersion: 3
  exportedAt: string
  clients: Client[]
  jobs: Job[]
  entries: Entry[]
  payments: Payment[]
  recurringShifts: RecurringShift[]
  goals: WorkGoals
}

interface BackupInput {
  clients: Client[]
  jobs: Job[]
  entries: Entry[]
  trashEntries: Entry[]
  payments: Payment[]
  recurringShifts: RecurringShift[]
  goals: WorkGoals
}

export const createWorkspaceBackup = (input: BackupInput): WorkspaceBackup => ({
  schemaVersion: 3,
  exportedAt: new Date().toISOString(),
  clients: input.clients.filter((client) => !client.id.startsWith('legacy:')),
  jobs: input.jobs.map((job) => ({
    ...job,
    clientId: job.clientId?.startsWith('legacy:') ? null : job.clientId,
  })),
  entries: [...input.entries, ...input.trashEntries],
  payments: input.payments,
  recurringShifts: input.recurringShifts,
  goals: input.goals,
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasString = (value: Record<string, unknown>, key: string) => typeof value[key] === 'string'
const hasNumber = (value: Record<string, unknown>, key: string) => typeof value[key] === 'number' && Number.isFinite(value[key])

const isPreset = (value: unknown): value is Job['presets'][number] =>
  isRecord(value) && hasString(value, 'id') && hasString(value, 'start') && hasString(value, 'end')

const isJob = (value: unknown): value is Job =>
  isRecord(value)
  && hasString(value, 'id')
  && hasString(value, 'name')
  && hasString(value, 'client')
  && hasNumber(value, 'rate')
  && typeof value.overtimeEnabled === 'boolean'
  && hasNumber(value, 'overtimeMultiplier')
  && hasString(value, 'color')
  && (value.clientId === undefined || value.clientId === null || hasString(value, 'clientId'))
  && (value.rateHistory === undefined || (Array.isArray(value.rateHistory) && value.rateHistory.every((version) =>
    isRecord(version)
    && hasString(version, 'id')
    && hasString(version, 'effectiveFrom')
    && hasNumber(version, 'rate')
    && typeof version.overtimeEnabled === 'boolean'
    && hasNumber(version, 'overtimeMultiplier')))
  )
  && Array.isArray(value.presets)
  && value.presets.every(isPreset)

const isClient = (value: unknown): value is Client =>
  isRecord(value)
  && hasString(value, 'id')
  && hasString(value, 'name')
  && hasString(value, 'email')
  && hasString(value, 'phone')
  && hasString(value, 'billingAddress')
  && hasString(value, 'taxId')

const isEntry = (value: unknown): value is Entry =>
  isRecord(value)
  && hasString(value, 'id')
  && hasString(value, 'jobId')
  && hasString(value, 'date')
  && hasString(value, 'start')
  && hasString(value, 'end')
  && hasNumber(value, 'minutes')
  && hasNumber(value, 'rate')
  && typeof value.paid === 'boolean'
  && (value.paidAt === null || hasString(value, 'paidAt'))
  && (value.paymentMethod === null || hasString(value, 'paymentMethod'))
  && (value.paymentNote === null || hasString(value, 'paymentNote'))
  && hasNumber(value, 'breakMinutes')
  && hasNumber(value, 'overtimeMinutes')
  && hasNumber(value, 'overtimeRate')
  && (value.amountPaid === undefined || hasNumber(value, 'amountPaid'))
  && (value.deletedAt === null || hasString(value, 'deletedAt'))
  && hasString(value, 'note')

const isRecurringShift = (value: unknown): value is RecurringShift =>
  isRecord(value)
  && hasString(value, 'id')
  && hasString(value, 'jobId')
  && hasNumber(value, 'weekday')
  && hasString(value, 'start')
  && hasString(value, 'end')
  && hasNumber(value, 'breakMinutes')

const isPayment = (value: unknown): value is Payment =>
  isRecord(value)
  && hasString(value, 'id')
  && hasString(value, 'jobId')
  && hasNumber(value, 'amount')
  && hasString(value, 'paidAt')
  && (value.paymentMethod === null || hasString(value, 'paymentMethod'))
  && (value.paymentNote === null || hasString(value, 'paymentNote'))
  && (value.status === 'completed' || value.status === 'cancelled')
  && (value.cancelledAt === null || hasString(value, 'cancelledAt'))
  && hasString(value, 'createdAt')
  && Array.isArray(value.events)
  && value.events.every((event) =>
    isRecord(event)
    && hasString(event, 'id')
    && (event.eventType === 'created' || event.eventType === 'cancelled')
    && isRecord(event.details)
    && hasString(event, 'createdAt'))
  && Array.isArray(value.allocations)
  && value.allocations.every((allocation) =>
    isRecord(allocation)
    && hasString(allocation, 'entryId')
    && hasNumber(allocation, 'amount'))

const isGoals = (value: unknown): value is WorkGoals =>
  isRecord(value)
  && hasNumber(value, 'monthlyHours')
  && hasNumber(value, 'monthlyEarnings')
  && hasNumber(value, 'weeklyHours')
  && isRecord(value.jobMonthlyEarnings)
  && Object.values(value.jobMonthlyEarnings).every((amount) => typeof amount === 'number' && Number.isFinite(amount))

const isCalendarDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const date = new Date(`${value}T12:00:00`)
  return date.getFullYear() === Number(match[1])
    && date.getMonth() + 1 === Number(match[2])
    && date.getDate() === Number(match[3])
}

export const parseWorkspaceBackup = (value: unknown): WorkspaceBackup => {
  if (
    !isRecord(value)
    || (value.schemaVersion !== 1 && value.schemaVersion !== 2 && value.schemaVersion !== 3)
    || typeof value.exportedAt !== 'string'
    || !Array.isArray(value.jobs)
    || !value.jobs.every(isJob)
    || !Array.isArray(value.entries)
    || !value.entries.every(isEntry)
    || (value.schemaVersion >= 2 && (!Array.isArray(value.payments) || !value.payments.every(isPayment)))
    || (value.schemaVersion === 3 && (!Array.isArray(value.clients) || !value.clients.every(isClient)))
    || !Array.isArray(value.recurringShifts)
    || !value.recurringShifts.every(isRecurringShift)
    || !isGoals(value.goals)
  ) {
    throw new Error('Il file non è un backup WorkFlow valido o usa una versione non supportata.')
  }

  const clients = value.schemaVersion === 3 ? value.clients as Client[] : []
  const jobs = (value.jobs as Job[]).map((job) => ({
    ...job,
    clientId: value.schemaVersion === 3 && !job.clientId?.startsWith('legacy:') ? job.clientId ?? null : null,
    rateHistory: job.rateHistory ?? [],
  }))
  const entries = (value.entries as Entry[]).map((entry) => ({
    ...entry,
    amountPaid: entry.amountPaid ?? (entry.paid
      ? Math.round(((entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)) * 100) / 100
      : 0),
  }))
  const payments = value.schemaVersion >= 2 ? value.payments as Payment[] : []
  const recurringShifts = value.recurringShifts
  const rawJobIds = jobs.map((job) => job.id)
  const jobIds = new Set(rawJobIds)
  const presetIds = jobs.flatMap((job) => job.presets.map((preset) => preset.id))
  const entryIds = entries.map((entry) => entry.id)
  const shiftIds = recurringShifts.map((shift) => shift.id)
  const paymentIds = payments.map((payment) => payment.id)
  const paymentEventIds = payments.flatMap((payment) => payment.events.map((event) => event.id))
  const clientIds = clients.map((client) => client.id)
  const rateVersionIds = jobs.flatMap((job) => job.rateHistory.map((version) => version.id))
  const unique = (ids: string[]) => new Set(ids).size === ids.length
  if (
    !unique(rawJobIds)
    || !unique(presetIds)
    || !unique(entryIds)
    || !unique(shiftIds)
    || !unique(paymentIds)
    || !unique(paymentEventIds)
    || !unique(clientIds)
    || !unique(rateVersionIds)
    || entries.some((entry) => !jobIds.has(entry.jobId) || !isCalendarDate(entry.date) || entry.minutes < 0 || entry.breakMinutes < 0 || entry.overtimeMinutes < 0)
    || recurringShifts.some((shift) => !jobIds.has(shift.jobId) || shift.weekday < 0 || shift.weekday > 6)
    || jobs.some((job) => job.clientId !== null && !clientIds.includes(job.clientId))
    || jobs.some((job) => job.rateHistory.some((version) => !isCalendarDate(version.effectiveFrom) || version.rate < 0))
    || entries.some((entry) => entry.amountPaid < 0 || entry.amountPaid > ((entry.minutes / 60) * entry.rate + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)) + 0.01)
    || payments.some((payment) =>
      !jobIds.has(payment.jobId)
      || payment.amount <= 0
      || !isCalendarDate(payment.paidAt.slice(0, 10))
      || (payment.status === 'cancelled' && !payment.cancelledAt)
      || payment.allocations.length === 0
      || !unique(payment.allocations.map((allocation) => allocation.entryId))
      || payment.allocations.some((allocation) =>
        !entryIds.includes(allocation.entryId)
        || entries.find((entry) => entry.id === allocation.entryId)?.jobId !== payment.jobId
        || allocation.amount <= 0)
      || Math.round(payment.allocations.reduce((sum, allocation) => sum + allocation.amount, 0) * 100) !== Math.round(payment.amount * 100))
  ) {
    throw new Error('Il backup contiene identificativi duplicati o registrazioni collegate a lavori mancanti.')
  }

  return {
    schemaVersion: 3,
    exportedAt: value.exportedAt,
    clients,
    jobs,
    entries,
    payments,
    recurringShifts,
    goals: value.goals,
  }
}

export const downloadWorkspaceBackup = (backup: WorkspaceBackup) => {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `workflow-backup-${backup.exportedAt.slice(0, 10)}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

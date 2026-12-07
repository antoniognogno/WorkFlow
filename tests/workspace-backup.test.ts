/** Covers creation and validation of versioned workspace backup files. */
import { describe, expect, it } from 'vitest'
import { createWorkspaceBackup, parseWorkspaceBackup } from '@/lib/workspace-backup'

const job = {
  id: 'job-1',
  name: 'Lezioni',
  client: 'Cliente',
  clientId: null,
  rateHistory: [],
  rate: 20,
  overtimeEnabled: false,
  overtimeMultiplier: 1.5,
  color: '#7aa6bd',
  presets: [{ id: 'preset-1', start: '09:00', end: '11:00' }],
}

const entry = {
  id: 'entry-1',
  jobId: job.id,
  date: '2026-12-01',
  start: '09:00',
  end: '11:00',
  minutes: 120,
  rate: 20,
  paid: false,
  amountPaid: 0,
  paidAt: null,
  paymentMethod: null,
  paymentNote: null,
  breakMinutes: 0,
  overtimeMinutes: 0,
  overtimeRate: 20,
  deletedAt: null,
  note: '',
}

const goals = {
  monthlyHours: 50,
  monthlyEarnings: 500,
  weeklyHours: 12,
  jobMonthlyEarnings: {},
}

describe('workspace backup', () => {
  it('creates a versioned backup including active and trashed entries', () => {
    const backup = createWorkspaceBackup({
      clients: [],
      jobs: [job],
      entries: [entry],
      trashEntries: [{ ...entry, id: 'entry-trash', deletedAt: '2026-12-02T10:00:00.000Z' }],
      payments: [],
      recurringShifts: [],
      goals,
    })

    expect(backup.schemaVersion).toBe(3)
    expect(backup.entries.map((item) => item.id)).toEqual(['entry-1', 'entry-trash'])
    expect(parseWorkspaceBackup(backup)).toEqual(backup)
  })

  it('rejects malformed or internally inconsistent backups', () => {
    expect(() => parseWorkspaceBackup({ schemaVersion: 99 })).toThrow(/non è un backup WorkFlow valido/)

    const backup = createWorkspaceBackup({
      clients: [],
      jobs: [job],
      entries: [{ ...entry, jobId: 'missing-job' }],
      trashEntries: [],
      payments: [],
      recurringShifts: [],
      goals,
    })
    expect(() => parseWorkspaceBackup(backup)).toThrow(/identificativi duplicati o registrazioni collegate/)
  })

  it('accepts version-one backups and infers the full amount for previously paid entries', () => {
    const legacy = createWorkspaceBackup({
      clients: [],
      jobs: [job],
      entries: [{ ...entry, paid: true, paidAt: '2026-12-01T12:00:00.000Z' }],
      trashEntries: [],
      payments: [],
      recurringShifts: [],
      goals,
    })
    const versionOne = JSON.parse(JSON.stringify(legacy)) as Record<string, unknown>
    versionOne.schemaVersion = 1
    delete versionOne.payments
    delete versionOne.clients
    ;(versionOne.jobs as Array<Record<string, unknown>>).forEach((oldJob) => {
      delete oldJob.clientId
      delete oldJob.rateHistory
    })
    ;(versionOne.entries as Array<Record<string, unknown>>).forEach((oldEntry) => {
      delete oldEntry.amountPaid
    })
    const parsed = parseWorkspaceBackup(versionOne)

    expect(parsed.payments).toEqual([])
    expect(parsed.entries[0].amountPaid).toBe(40)
  })

  it('preserves partial payment allocations and their audit events', () => {
    const payment = {
      id: 'payment-1',
      jobId: job.id,
      amount: 10,
      paidAt: '2026-12-01',
      paymentMethod: 'bonifico',
      paymentNote: null,
      status: 'completed' as const,
      cancelledAt: null,
      createdAt: '2026-12-01T10:00:00.000Z',
      events: [{ id: 'event-1', eventType: 'created' as const, details: { amount: 10 }, createdAt: '2026-12-01T10:00:00.000Z' }],
      allocations: [{ entryId: entry.id, amount: 10 }],
    }
    const backup = createWorkspaceBackup({
      clients: [],
      jobs: [job],
      entries: [{ ...entry, amountPaid: 10 }],
      trashEntries: [],
      payments: [payment],
      recurringShifts: [],
      goals,
    })

    expect(parseWorkspaceBackup(backup).payments).toEqual([payment])
  })

  it('preserves client details and job rate history', () => {
    const client = {
      id: 'client-1',
      name: 'Cliente',
      email: 'cliente@example.test',
      phone: '123',
      billingAddress: 'Via Roma',
      taxId: 'ABC',
    }
    const jobWithHistory = {
      ...job,
      clientId: client.id,
      rateHistory: [{
        id: 'rate-1',
        effectiveFrom: '2026-01-01',
        rate: 25,
        overtimeEnabled: true,
        overtimeMultiplier: 1.5,
      }],
    }
    const backup = createWorkspaceBackup({
      clients: [client],
      jobs: [jobWithHistory],
      entries: [entry],
      trashEntries: [],
      payments: [],
      recurringShifts: [],
      goals,
    })
    const parsed = parseWorkspaceBackup(backup)

    expect(parsed.clients).toEqual([client])
    expect(parsed.jobs[0].rateHistory).toEqual(jobWithHistory.rateHistory)
  })
})

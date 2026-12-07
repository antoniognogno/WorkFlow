/** Covers duplicate-safe additive restoration of workspace backup data. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorkspaceBackup } from '@/lib/workspace-backup'

const mocks = vi.hoisted(() => ({
  existing: { jobs: [] as string[], presets: [] as string[], entries: [] as string[], recurring_shifts: [] as string[], payment_transactions: [] as string[], clients: [] as string[], job_rate_history: [] as string[] },
  paymentAllocations: [] as string[],
  paymentEventIds: [] as string[],
  inserted: [] as Array<{ table: string; rows: Array<Record<string, unknown>> }>,
  from: vi.fn(),
}))

vi.mock('@/lib/workflow-repository', () => ({
  isMissingColumnError: vi.fn(() => false),
  isMissingTableError: vi.fn(() => false),
}))

vi.mock('@/lib/recurring-shifts', () => ({
  loadRecurringShifts: vi.fn(() => []),
  saveRecurringShifts: vi.fn(),
  markRecurringShiftImportPending: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabase: { from: mocks.from },
}))

import { mergeWorkspaceBackup } from '@/lib/workspace-backup-service'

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

const backup = createWorkspaceBackup({
  clients: [],
  jobs: [job],
  entries: [{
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
  }],
  trashEntries: [],
  payments: [],
  recurringShifts: [{ id: 'shift-1', jobId: job.id, weekday: 1, start: '09:00', end: '11:00', breakMinutes: 0 }],
  goals: { monthlyHours: 50, monthlyEarnings: 500, weeklyHours: 12, jobMonthlyEarnings: {} },
})

const paymentBackup = createWorkspaceBackup({
  clients: [],
  jobs: [job],
  entries: [{
    id: 'entry-paid-part',
    jobId: job.id,
    date: '2026-12-01',
    start: '09:00',
    end: '11:00',
    minutes: 120,
    rate: 20,
    paid: false,
    amountPaid: 10,
    paidAt: null,
    paymentMethod: null,
    paymentNote: null,
    breakMinutes: 0,
    overtimeMinutes: 0,
    overtimeRate: 20,
    deletedAt: null,
    note: '',
  }],
  trashEntries: [],
  payments: [{
    id: 'payment-1',
    jobId: job.id,
    amount: 10,
    paidAt: '2026-12-01',
    paymentMethod: 'bonifico',
    paymentNote: null,
    status: 'completed',
    cancelledAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    events: [{ id: 'event-1', eventType: 'created', details: { amount: 10 }, createdAt: '2026-12-01T10:00:00.000Z' }],
    allocations: [{ entryId: 'entry-paid-part', amount: 10 }],
  }],
  recurringShifts: [],
  goals: { monthlyHours: 50, monthlyEarnings: 500, weeklyHours: 12, jobMonthlyEarnings: {} },
})

const clientAndRatesBackup = createWorkspaceBackup({
  clients: [{
    id: 'client-1',
    name: 'Cliente',
    email: 'cliente@example.test',
    phone: '',
    billingAddress: '',
    taxId: '',
  }],
  jobs: [{
    ...job,
    clientId: 'client-1',
    rateHistory: [{
      id: 'rate-1',
      effectiveFrom: '2026-01-01',
      rate: 25,
      overtimeEnabled: true,
      overtimeMultiplier: 1.5,
    }],
  }],
  entries: [],
  trashEntries: [],
  payments: [],
  recurringShifts: [],
  goals: { monthlyHours: 50, monthlyEarnings: 500, weeklyHours: 12, jobMonthlyEarnings: {} },
})

describe('workspace backup merge', () => {
  beforeEach(() => {
    mocks.existing = { jobs: [], presets: [], entries: [], recurring_shifts: [], payment_transactions: [], clients: [], job_rate_history: [] }
    mocks.paymentAllocations = []
    mocks.paymentEventIds = []
    mocks.inserted = []
    mocks.from.mockImplementation((table: string) => {
      const builder = {
        in: vi.fn(async (column: string, ids: string[]) => {
          if (table === 'payment_allocations') {
            return {
              data: mocks.paymentAllocations.filter((key) => ids.includes(key.split(':')[0])).map((key) => {
                const [payment_id, entry_id] = key.split(':')
                return { payment_id, entry_id }
              }),
              error: null,
            }
          }
          if (table === 'payment_events') {
            return { data: mocks.paymentEventIds.filter((id) => ids.includes(id)).map((id) => ({ id })), error: null }
          }
          const records = mocks.existing[table as keyof typeof mocks.existing] ?? []
          return {
            data: records.filter((id) => ids.includes(id)).map((id) => ({ id })),
            error: null,
          }
        }),
        eq: vi.fn(() => ({
          maybeSingle: async () => ({ data: { user_id: 'user-1' }, error: null }),
        })),
      }
      return {
        select: vi.fn(() => builder),
        insert: vi.fn(async (rows: Array<Record<string, unknown>>) => {
          mocks.inserted.push({ table, rows })
          const ids = rows.map((row) => row.id).filter((id): id is string => typeof id === 'string')
          const key = table as keyof typeof mocks.existing
          if (key in mocks.existing) mocks.existing[key] = [...mocks.existing[key], ...ids]
          if (table === 'payment_allocations') {
            mocks.paymentAllocations.push(...rows.map((row) => `${row.payment_id}:${row.entry_id}` as string))
          }
          if (table === 'payment_events') mocks.paymentEventIds.push(...ids)
          return { error: null }
        }),
      }
    })
  })

  it('inserts missing records once and leaves existing IDs untouched on repeat imports', async () => {
    const first = await mergeWorkspaceBackup('user-1', backup)
    const second = await mergeWorkspaceBackup('user-1', backup)

    expect(first).toMatchObject({
      jobsAdded: 1,
      presetsAdded: 1,
      entriesAdded: 1,
      recurringShiftsAdded: 1,
      goalsImported: false,
    })
    expect(second).toMatchObject({
      jobsAdded: 0,
      presetsAdded: 0,
      entriesAdded: 0,
      recurringShiftsAdded: 0,
    })
    expect(mocks.inserted).toHaveLength(4)
    expect(mocks.inserted.map((item) => item.table).sort()).toEqual(['entries', 'jobs', 'presets', 'recurring_shifts'])
  })

  it('restores payment transactions, allocations and audit events without duplicating them', async () => {
    const first = await mergeWorkspaceBackup('user-1', paymentBackup)
    const second = await mergeWorkspaceBackup('user-1', paymentBackup)

    expect(first.paymentsAdded).toBe(1)
    expect(second.paymentsAdded).toBe(0)
    expect(mocks.inserted.filter((item) => item.table.startsWith('payment_')).map((item) => item.table).sort()).toEqual([
      'payment_allocations',
      'payment_events',
      'payment_transactions',
    ])
    expect(mocks.inserted.find((item) => item.table === 'entries')?.rows[0].amount_paid).toBe(10)
  })

  it('restores client details and historical job rates additively', async () => {
    const result = await mergeWorkspaceBackup('user-1', clientAndRatesBackup)

    expect(result.clientsAdded).toBe(1)
    expect(result.rateVersionsAdded).toBe(1)
    expect(mocks.inserted.map((item) => item.table).sort()).toEqual(['clients', 'job_rate_history', 'jobs', 'presets'])
    expect(mocks.inserted.find((item) => item.table === 'jobs')?.rows[0].client_id).toBe('client-1')
  })
})

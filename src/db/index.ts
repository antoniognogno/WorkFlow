/** Defines the IndexedDB schema and local record types used for offline storage. */
import Dexie from 'dexie'
import type { Table } from 'dexie'
import type { RateVersion } from '@/lib/job-rates'

export interface LocalJob {
  id: string
  name: string
  client: string
  clientId?: string | null
  rateHistory?: RateVersion[]
  rate: number
  overtimeEnabled: boolean
  overtimeMultiplier: number
  color: string
  synced: boolean
  updatedAt: string
}

export interface LocalPayment {
  id: string
  jobId: string
  amount: number
  paidAt: string
  paymentMethod: string | null
  paymentNote: string | null
  status: 'completed' | 'cancelled'
  cancelledAt: string | null
  createdAt: string
  events?: Array<{ id: string; eventType: 'created' | 'cancelled'; details: Record<string, unknown>; createdAt: string }>
  allocations?: Array<{ entryId: string; amount: number }>
  synced: boolean
}

export interface LocalClient {
  id: string
  name: string
  email: string
  phone: string
  billingAddress: string
  taxId: string
  synced: boolean
  updatedAt: string
}

export interface LocalPreset {
  id: string
  jobId: string
  startTime: string
  endTime: string
  synced: boolean
}

export interface LocalEntry {
  id: string
  jobId: string
  date: string
  startTime: string
  endTime: string
  minutes: number
  rate: number
  paid: boolean
  amountPaid?: number
  paidAt: string | null
  paymentMethod: string | null
  paymentNote: string | null
  breakMinutes: number
  overtimeMinutes: number
  overtimeRate: number
  deletedAt: string | null
  note: string
  synced: boolean
  updatedAt: string
}

export interface MutationQueueItem {
  id: string
  operation: string
  payload: Record<string, unknown>
  createdAt: string
  attempts: number
  lastError?: string
  nextAttemptAt?: string
}

class AppDatabase extends Dexie {
  jobs!: Table<LocalJob, string>
  clients!: Table<LocalClient, string>
  payments!: Table<LocalPayment, string>
  presets!: Table<LocalPreset, string>
  entries!: Table<LocalEntry, string>
  mutations!: Table<MutationQueueItem, string>

  constructor() {
    super('OreEPagaDB')
    this.version(1).stores({
      jobs: 'id, name, client, synced',
      presets: 'id, jobId, synced',
      entries: 'id, jobId, date, paid, synced',
    })
    this.version(2).stores({
      jobs: 'id, name, client, synced',
      presets: 'id, jobId, synced',
      entries: 'id, jobId, date, paid, synced',
      mutations: 'id, operation, createdAt',
    })
    this.version(4).stores({
      jobs: 'id, name, client, clientId, synced',
      clients: 'id, name, synced, updatedAt',
      presets: 'id, jobId, synced',
      entries: 'id, jobId, date, paid, synced',
      payments: 'id, jobId, paidAt, status, synced',
      mutations: 'id, operation, createdAt',
    })
    this.version(3).stores({
      jobs: 'id, name, client, clientId, synced',
      clients: 'id, name, synced, updatedAt',
      presets: 'id, jobId, synced',
      entries: 'id, jobId, date, paid, synced',
      mutations: 'id, operation, createdAt',
    })
  }
}

export const db = new AppDatabase()
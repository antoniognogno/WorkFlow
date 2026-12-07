/** Covers retrying queued offline mutations and recording retry state. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MutationQueueItem } from '@/db'

type TestMutation = Pick<MutationQueueItem, 'id' | 'operation' | 'payload' | 'createdAt' | 'attempts'>
type TestResponse = { error: { message: string } | null } | null
type TestUpdate = { id: string; changes: Partial<MutationQueueItem> }

const mocks = vi.hoisted(() => ({
  items: [] as TestMutation[],
  updates: [] as TestUpdate[],
  response: null as TestResponse,
  from: vi.fn(),
}))

vi.mock('@/db', () => ({
  db: {
    mutations: {
      add: vi.fn(),
      count: vi.fn(async () => mocks.items.length),
      orderBy: vi.fn(() => ({ toArray: async () => mocks.items })),
      delete: vi.fn(async (id: string) => {
        mocks.items = mocks.items.filter((item) => item.id !== id)
      }),
      update: vi.fn(async (id: string, changes: Record<string, unknown>) => {
        mocks.updates.push({ id, changes })
        mocks.items = mocks.items.map((item) => item.id === id ? { ...item, ...changes } : item)
      }),
    },
  },
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } } })) },
  },
}))

import { syncPendingMutations } from '@/lib/offline-sync'

describe('offline mutation synchronization', () => {
  beforeEach(() => {
    mocks.items = []
    mocks.updates = []
    mocks.response = { error: null }
    mocks.from.mockImplementation(() => ({
      upsert: vi.fn(async () => mocks.response),
      insert: vi.fn(async () => mocks.response),
      update: vi.fn(() => ({
        eq: vi.fn(async () => mocks.response),
        in: vi.fn(async () => mocks.response),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(async () => mocks.response),
      })),
    }))
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  })

  it('records a failed attempt and schedules a retry without dropping the queue item', async () => {
    mocks.items = [{
      id: 'mutation-1',
      operation: 'addEntry',
      payload: { id: 'entry-1' },
      createdAt: '2026-12-07T10:00:00.000Z',
      attempts: 0,
    }, {
      id: 'mutation-2',
      operation: 'createJob',
      payload: { id: 'job-1' },
      createdAt: '2026-12-07T10:00:01.000Z',
      attempts: 0,
    }]
    mocks.response = { error: { message: 'Temporary network error' } }
    mocks.from.mockImplementation((table: string) => ({
      upsert: vi.fn(async () => table === 'entries' ? mocks.response : { error: null }),
      insert: vi.fn(async () => mocks.response),
      update: vi.fn(() => ({
        eq: vi.fn(async () => mocks.response),
        in: vi.fn(async () => mocks.response),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(async () => mocks.response),
      })),
    }))

    const result = await syncPendingMutations()

    expect(result.synced).toBe(1)
    expect(result.pending).toBe(1)
    expect(result.lastError).toBe('Temporary network error')
    expect(result.nextAttemptAt).not.toBeNull()
    expect(Date.parse(result.nextAttemptAt!)).toBeGreaterThan(Date.now())
    expect(mocks.updates).toHaveLength(1)
    expect(mocks.from).toHaveBeenCalledWith('jobs')
    expect(mocks.updates[0].changes).toMatchObject({
      attempts: 1,
      lastError: 'Temporary network error',
    })
  })

  it('retries creates idempotently and removes successful mutations', async () => {
    mocks.items = [{
      id: 'mutation-2',
      operation: 'addEntry',
      payload: { id: 'entry-2' },
      createdAt: '2026-12-07T10:00:00.000Z',
      attempts: 1,
      nextAttemptAt: '2026-12-07T10:00:01.000Z',
    }]

    const result = await syncPendingMutations({ force: true })

    expect(result).toEqual({ synced: 1, pending: 0, lastError: null, nextAttemptAt: null })
    expect(mocks.from).toHaveBeenCalledWith('entries')
  })
})

/** Covers oldest-first allocation and partial balances in payment previews. */
import { describe, expect, it } from 'vitest'
import { allocateOldestFirst, outstandingFor } from '@/lib/payment-allocation'

describe('partial payment allocation', () => {
  const entries = [
    { id: 'later', date: '2026-12-08', start: '09:00', amount: 40, amountPaid: 0 },
    { id: 'oldest', date: '2026-12-07', start: '09:00', amount: 30, amountPaid: 10 },
  ]

  it('applies the payment to oldest outstanding work first', () => {
    expect(allocateOldestFirst(entries, 25)).toEqual([
      { entryId: 'oldest', amount: 20 },
      { entryId: 'later', amount: 5 },
    ])
  })

  it('does not allocate more than the remaining balance', () => {
    expect(outstandingFor(entries[1])).toBe(20)
    expect(allocateOldestFirst(entries, 100)).toEqual([
      { entryId: 'oldest', amount: 20 },
      { entryId: 'later', amount: 40 },
    ])
  })
})

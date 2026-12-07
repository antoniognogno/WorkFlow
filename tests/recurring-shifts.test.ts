/** Covers recurring-shift storage, account isolation and legacy migration. */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  hasPendingRecurringShiftImport,
  loadRecurringShifts,
  recurringShiftStorageKey,
  saveRecurringShifts,
} from '@/lib/recurring-shifts'

const legacyKey = 'workflow-recurring-shifts'
const userAKey = recurringShiftStorageKey('user-a')
const userBKey = recurringShiftStorageKey('user-b')

describe('recurring shift storage', () => {
  beforeEach(() => {
    localStorage.removeItem(legacyKey)
    localStorage.removeItem(userAKey)
    localStorage.removeItem(userBKey)
    localStorage.removeItem('workflow-recurring-shifts-import-pending:user-a')
    localStorage.removeItem('workflow-recurring-shifts-import-pending:user-b')
  })

  it('imports legacy shifts only for the currently selected account', () => {
    const shifts = [{
      id: 'legacy-shift',
      jobId: 'job-1',
      weekday: 2,
      start: '09:00',
      end: '12:00',
      breakMinutes: 15,
    }]
    localStorage.setItem(legacyKey, JSON.stringify(shifts))

    expect(loadRecurringShifts('user-a')).toEqual(shifts)
    expect(hasPendingRecurringShiftImport('user-a')).toBe(true)
    expect(loadRecurringShifts('user-b')).toEqual([])
    expect(hasPendingRecurringShiftImport('user-b')).toBe(false)
  })

  it('keeps recurring shifts separate between accounts', () => {
    const first = [{ id: 'shift-a', jobId: 'job-a', weekday: 1, start: '08:00', end: '10:00', breakMinutes: 0 }]
    const second = [{ id: 'shift-b', jobId: 'job-b', weekday: 4, start: '13:00', end: '15:00', breakMinutes: 10 }]
    saveRecurringShifts('user-a', first)
    saveRecurringShifts('user-b', second)

    expect(loadRecurringShifts('user-a')).toEqual(first)
    expect(loadRecurringShifts('user-b')).toEqual(second)
  })
})

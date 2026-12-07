/** Stores recurring shift templates per account and supports legacy data migration. */
export interface RecurringShift {
  id: string
  jobId: string
  weekday: number
  start: string
  end: string
  breakMinutes: number
}

const LEGACY_STORAGE_KEY = 'workflow-recurring-shifts'
const IMPORT_PENDING_PREFIX = 'workflow-recurring-shifts-import-pending:'

export const recurringShiftStorageKey = (userId: string) => `workflow-recurring-shifts:${userId}`

export const hasPendingRecurringShiftImport = (userId: string) =>
  localStorage.getItem(`${IMPORT_PENDING_PREFIX}${userId}`) === 'true'

export const completeRecurringShiftImport = (userId: string) =>
  localStorage.removeItem(`${IMPORT_PENDING_PREFIX}${userId}`)

export const markRecurringShiftImportPending = (userId: string) =>
  localStorage.setItem(`${IMPORT_PENDING_PREFIX}${userId}`, 'true')

export const loadRecurringShifts = (userId: string): RecurringShift[] => {
  const key = recurringShiftStorageKey(userId)
  let raw = localStorage.getItem(key)

  if (!raw) {
    raw = localStorage.getItem(LEGACY_STORAGE_KEY)
    if (raw) {
      localStorage.setItem(key, raw)
      localStorage.removeItem(LEGACY_STORAGE_KEY)
      localStorage.setItem(`${IMPORT_PENDING_PREFIX}${userId}`, 'true')
    }
  }

  if (!raw) return []

  try {
    const shifts = JSON.parse(raw) as RecurringShift[]
    return Array.isArray(shifts) ? shifts : []
  } catch {
    return []
  }
}

export const saveRecurringShifts = (userId: string, shifts: RecurringShift[]) => {
  localStorage.setItem(recurringShiftStorageKey(userId), JSON.stringify(shifts))
}

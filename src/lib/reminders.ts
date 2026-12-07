/** Defines reminder preferences and selects upcoming shifts or unpaid work to surface. */
import { toIsoDate } from '@/lib/utils'
import type { RecurringShift } from '@/lib/recurring-shifts'
import type { Entry, Job } from '@/lib/workflow-repository'

export interface ReminderPreferences {
  shiftsEnabled: boolean
  shiftMinutesBefore: 15 | 30 | 60
  unpaidEnabled: boolean
  unpaidAfterDays: 7 | 14 | 30
}

export interface ReminderCandidate {
  id: string
  message: string
}

export const defaultReminderPreferences: ReminderPreferences = {
  shiftsEnabled: false,
  shiftMinutesBefore: 30,
  unpaidEnabled: false,
  unpaidAfterDays: 7,
}

const preferencesKey = (userId: string) => `workflow-reminder-preferences:${userId}`

export const loadReminderPreferences = (userId: string): ReminderPreferences => {
  try {
    const stored = JSON.parse(localStorage.getItem(preferencesKey(userId)) || '{}') as Partial<ReminderPreferences>
    return {
      shiftsEnabled: stored.shiftsEnabled === true,
      shiftMinutesBefore: [15, 30, 60].includes(Number(stored.shiftMinutesBefore))
        ? Number(stored.shiftMinutesBefore) as ReminderPreferences['shiftMinutesBefore']
        : defaultReminderPreferences.shiftMinutesBefore,
      unpaidEnabled: stored.unpaidEnabled === true,
      unpaidAfterDays: [7, 14, 30].includes(Number(stored.unpaidAfterDays))
        ? Number(stored.unpaidAfterDays) as ReminderPreferences['unpaidAfterDays']
        : defaultReminderPreferences.unpaidAfterDays,
    }
  } catch {
    return defaultReminderPreferences
  }
}

export const saveReminderPreferences = (userId: string, preferences: ReminderPreferences) => {
  localStorage.setItem(preferencesKey(userId), JSON.stringify(preferences))
}

const calendarDayNumber = (date: Date) =>
  Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000)

export const getDueReminderCandidates = (
  preferences: ReminderPreferences,
  jobs: Pick<Job, 'id' | 'name'>[],
  entries: Entry[],
  shifts: RecurringShift[],
  now: Date,
): ReminderCandidate[] => {
  const candidates: ReminderCandidate[] = []
  const today = toIsoDate(now)

  if (preferences.shiftsEnabled) {
    const minutesNow = now.getHours() * 60 + now.getMinutes()
    const todaysShifts = shifts.filter((shift) => shift.weekday === now.getDay())
    todaysShifts.forEach((shift) => {
      const [hours, minutes] = shift.start.split(':').map(Number)
      const minutesUntilShift = hours * 60 + minutes - minutesNow
      const alreadyLogged = entries.some((entry) =>
        entry.jobId === shift.jobId
        && entry.date === today
        && entry.start === shift.start
        && entry.end === shift.end,
      )
      if (!alreadyLogged && minutesUntilShift >= 0 && minutesUntilShift <= preferences.shiftMinutesBefore) {
        const jobName = jobs.find((job) => job.id === shift.jobId)?.name ?? 'Il tuo turno'
        candidates.push({
          id: `shift:${today}:${shift.id}`,
          message: `${jobName}: turno alle ${shift.start}.`,
        })
      }
    })
  }

  if (preferences.unpaidEnabled) {
    const overdueCount = entries.filter((entry) => {
      const age = calendarDayNumber(now) - calendarDayNumber(new Date(`${entry.date}T12:00:00`))
      const amount = (entry.minutes / 60) * entry.rate
        + (entry.overtimeMinutes / 60) * (entry.overtimeRate || entry.rate)
      return !entry.paid && !entry.deletedAt && amount > 0 && age >= preferences.unpaidAfterDays
    }).length
    if (overdueCount > 0) {
      candidates.push({
        id: `unpaid:${today}`,
        message: `Hai ${overdueCount} ${overdueCount === 1 ? 'registrazione' : 'registrazioni'} da incassare da almeno ${preferences.unpaidAfterDays} giorni.`,
      })
    }
  }

  return candidates
}

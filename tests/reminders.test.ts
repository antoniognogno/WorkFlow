/** Covers reminder defaults and selection of shifts or unpaid work needing attention. */
import { describe, expect, it } from 'vitest'
import { defaultReminderPreferences, getDueReminderCandidates } from '@/lib/reminders'

const job = {
  id: 'job-1',
  name: 'Lezioni',
  client: 'Cliente',
  rate: 20,
  overtimeEnabled: false,
  overtimeMultiplier: 1.5,
  color: '#7aa6bd',
  presets: [],
}

const entry = {
  id: 'entry-1',
  jobId: job.id,
  date: '2026-11-30',
  start: '09:00',
  end: '11:00',
  minutes: 120,
  rate: 20,
  paid: false,
  paidAt: null,
  paymentMethod: null,
  paymentNote: null,
  breakMinutes: 0,
  overtimeMinutes: 0,
  overtimeRate: 20,
  deletedAt: null,
  note: '',
}

describe('in-app reminders', () => {
  it('is quiet by default', () => {
    const candidates = getDueReminderCandidates(
      defaultReminderPreferences,
      [job],
      [entry],
      [{ id: 'shift-1', jobId: job.id, weekday: 1, start: '09:00', end: '11:00', breakMinutes: 0 }],
      new Date('2026-12-07T08:45:00'),
    )
    expect(candidates).toEqual([])
  })

  it('reminds about a shift within the selected lead time and skips logged shifts', () => {
    const preferences = { ...defaultReminderPreferences, shiftsEnabled: true, shiftMinutesBefore: 30 as const }
    const shift = { id: 'shift-1', jobId: job.id, weekday: 1, start: '09:00', end: '11:00', breakMinutes: 0 }
    const now = new Date('2026-12-07T08:45:00')
    expect(getDueReminderCandidates(preferences, [job], [], [shift], now)).toEqual([
      { id: 'shift:2026-12-07:shift-1', message: 'Lezioni: turno alle 09:00.' },
    ])
    expect(getDueReminderCandidates(preferences, [job], [{
      ...entry,
      date: '2026-12-07',
      start: '09:00',
      end: '11:00',
    }], [shift], now)).toEqual([])
  })

  it('reminds only for unpaid work that meets the selected age threshold', () => {
    const preferences = { ...defaultReminderPreferences, unpaidEnabled: true, unpaidAfterDays: 7 as const }
    const candidates = getDueReminderCandidates(preferences, [job], [entry], [], new Date('2026-12-07T12:00:00'))
    expect(candidates).toEqual([{
      id: 'unpaid:2026-12-07',
      message: 'Hai 1 registrazione da incassare da almeno 7 giorni.',
    }])
    expect(getDueReminderCandidates(preferences, [job], [{ ...entry, paid: true }], [], new Date('2026-12-07T12:00:00'))).toEqual([])
  })
})

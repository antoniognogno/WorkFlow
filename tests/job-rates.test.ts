/** Covers effective-date selection for ordinary and overtime rates. */
import { describe, expect, it } from 'vitest'
import { overtimeRateForDate, rateForDate, type RateVersion } from '@/lib/job-rates'

const history: RateVersion[] = [
  { id: 'old', effectiveFrom: '2026-01-01', rate: 10, overtimeEnabled: true, overtimeMultiplier: 1.5 },
  { id: 'new', effectiveFrom: '2026-12-01', rate: 12, overtimeEnabled: true, overtimeMultiplier: 2 },
]

describe('job rate history', () => {
  it('uses the last rate effective on the entry date', () => {
    expect(rateForDate(history, 99, '2026-11-30')).toBe(10)
    expect(rateForDate(history, 99, '2026-12-07')).toBe(12)
  })

  it('uses the configured multiplier for overtime', () => {
    expect(overtimeRateForDate(history, { rate: 99, overtimeEnabled: false, overtimeMultiplier: 1 }, '2026-12-07')).toBe(24)
  })

  it('falls back to the current job rate before the first stored version', () => {
    expect(rateForDate(history, 8, '2025-12-31')).toBe(8)
  })
})

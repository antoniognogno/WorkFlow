/** Covers duplicate and overlap warnings, including valid overnight shifts. */
import { describe, expect, it } from 'vitest'
import { getEntryWarnings, type EntryTimeRange } from '@/lib/entry-validation'

const entry: EntryTimeRange = {
  id: 'existing',
  jobId: 'job-1',
  date: '2026-12-07',
  start: '22:00',
  end: '02:00',
}

describe('work entry warnings', () => {
  it('warns about an exact duplicate and overlapping time', () => {
    expect(getEntryWarnings({
      jobId: entry.jobId,
      date: entry.date,
      start: entry.start,
      end: entry.end,
    }, [entry])).toEqual([
      'Esiste già una registrazione identica per questo lavoro e orario.',
      'Questo turno si sovrappone a un’altra registrazione.',
    ])
  })

  it('accepts a shift that ends the following day without a warning', () => {
    expect(getEntryWarnings({
      jobId: 'job-1',
      date: '2026-12-07',
      start: '21:00',
      end: '10:00',
    }, [])).toEqual([])
  })

  it('detects an overlap with an overnight entry on the following day', () => {
    expect(getEntryWarnings({
      jobId: 'job-2',
      date: '2026-12-08',
      start: '01:00',
      end: '03:00',
    }, [entry])).toContain('Questo turno si sovrappone a un’altra registrazione.')
  })

  it('does not warn for adjacent or trashed entries', () => {
    expect(getEntryWarnings({
      jobId: 'job-2',
      date: '2026-12-08',
      start: '02:00',
      end: '03:00',
    }, [{ ...entry, deletedAt: '2026-12-08T10:00:00Z' }])).toEqual([])
  })
})

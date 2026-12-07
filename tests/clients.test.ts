/** Covers normalization used when matching reusable client records. */
import { describe, expect, it } from 'vitest'
import { normalizeClientName } from '@/lib/clients'

describe('client name normalization', () => {
  it('trims and collapses whitespace and ignores letter case', () => {
    expect(normalizeClientName('  Studio   Rossi  ')).toBe('studio rossi')
    expect(normalizeClientName('STUDIO ROSSI')).toBe('studio rossi')
  })
})

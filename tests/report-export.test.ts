/** Covers CSV contents, escaping and client-period report summaries. */
import { describe, expect, it } from 'vitest'
import { buildReportCsv } from '@/lib/report-export'

describe('report CSV export', () => {
  it('includes period detail and client-level invoice summaries with escaped fields', () => {
    const csv = buildReportCsv(
      [['2026-12-01', '09:00', '11:00', 'Ripetizioni', 'Cliente "A"', '2.00', '0.00', '40.00', 'nota; urgente']],
      [['Cliente "A"', '1', '2.00', '40.00']],
      '2026-12-01',
      '2026-12-31',
    )

    expect(csv.startsWith('\ufeff')).toBe(true)
    expect(csv).toContain('Riepilogo per cliente · 2026-12-01 – 2026-12-31')
    expect(csv).toContain('"Cliente ""A""";"1";"2.00";"40.00"')
    expect(csv).toContain('"nota; urgente"')
  })
})

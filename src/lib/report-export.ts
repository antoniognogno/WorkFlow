/** Formats filtered report rows and per-client totals as a downloadable CSV file. */
export type CsvValue = string | number

const escapeCsv = (value: CsvValue) =>
  `"${String(value).replaceAll('"', '""')}"`

export const buildReportCsv = (
  detailRows: CsvValue[][],
  clientRows: CsvValue[][],
  startDate: string,
  endDate: string,
) => {
  const rows: CsvValue[][] = [
    ['Data', 'Inizio', 'Fine', 'Lavoro', 'Cliente', 'Ore', 'Straordinari', 'Compenso lordo', 'Incassato', 'Residuo', 'Note'],
    ...detailRows,
    [],
    [`Riepilogo per cliente · ${startDate} – ${endDate}`],
    ['Cliente', 'Registrazioni', 'Ore totali', 'Compenso nel filtro', 'Incassato', 'Residuo'],
    ...clientRows,
  ]
  return `\ufeff${rows.map((row) => row.map(escapeCsv).join(';')).join('\n')}`
}

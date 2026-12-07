/** Detects duplicate and overlapping work entries without rejecting overnight shifts. */
export interface EntryTimeRange {
  id: string
  jobId: string
  date: string
  start: string
  end: string
  deletedAt?: string | null
}

export interface EntryDraft extends Omit<EntryTimeRange, 'id' | 'deletedAt'> {
  id?: string
}

const minutesFromDateTime = (date: string, time: string) => {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)
  return Math.floor(Date.UTC(year, month - 1, day, hours, minutes) / 60000)
}

const getRange = ({ date, start, end }: EntryDraft | EntryTimeRange) => {
  const startAt = minutesFromDateTime(date, start)
  let endAt = minutesFromDateTime(date, end)
  if (endAt <= startAt) endAt += 24 * 60
  return { startAt, endAt }
}

export const getEntryWarnings = (draft: EntryDraft, entries: EntryTimeRange[]): string[] => {
  const warnings: string[] = []
  const activeEntries = entries.filter((entry) => !entry.deletedAt && entry.id !== draft.id)

  if (draft.end <= draft.start) {
    warnings.push('L’orario di fine è precedente a quello di inizio: verifica che sia un turno notturno.')
  }

  if (activeEntries.some((entry) =>
    entry.jobId === draft.jobId
    && entry.date === draft.date
    && entry.start === draft.start
    && entry.end === draft.end,
  )) {
    warnings.push('Esiste già una registrazione identica per questo lavoro e orario.')
  }

  const draftRange = getRange(draft)
  if (activeEntries.some((entry) => {
    const range = getRange(entry)
    return draftRange.startAt < range.endAt && range.startAt < draftRange.endAt
  })) {
    warnings.push('Questo turno si sovrappone a un’altra registrazione.')
  }

  return warnings
}

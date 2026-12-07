/** Calculates a first-in-first-out payment allocation for preview and client-side validation. */
export interface PayableEntry {
  id: string
  date: string
  start: string
  amount: number
  amountPaid: number
}

export interface PaymentAllocation {
  entryId: string
  amount: number
}

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)

export const outstandingFor = (entry: PayableEntry) =>
  Math.max(0, cents(entry.amount) - cents(entry.amountPaid)) / 100

export const allocateOldestFirst = (entries: PayableEntry[], requestedAmount: number): PaymentAllocation[] => {
  let remaining = cents(requestedAmount)
  if (remaining <= 0) return []
  const allocations: PaymentAllocation[] = []
  const ordered = [...entries].sort((first, second) =>
    `${first.date}${first.start}${first.id}`.localeCompare(`${second.date}${second.start}${second.id}`),
  )
  for (const entry of ordered) {
    const due = cents(outstandingFor(entry))
    const allocated = Math.min(due, remaining)
    if (allocated > 0) {
      allocations.push({ entryId: entry.id, amount: allocated / 100 })
      remaining -= allocated
    }
    if (remaining === 0) break
  }
  return allocations
}

/** Selects the latest stored job rate whose effective date applies to a work entry. */
export interface RateVersion {
  id: string
  effectiveFrom: string
  rate: number
  overtimeEnabled: boolean
  overtimeMultiplier: number
}

export const rateForDate = (history: RateVersion[], fallbackRate: number, date: string) =>
  history
    .filter((version) => version.effectiveFrom <= date)
    .sort((first, second) => second.effectiveFrom.localeCompare(first.effectiveFrom))[0]
    ?.rate ?? fallbackRate

export const overtimeRateForDate = (
  history: RateVersion[],
  fallback: { rate: number; overtimeEnabled: boolean; overtimeMultiplier: number },
  date: string,
) => {
  const version = history
    .filter((item) => item.effectiveFrom <= date)
    .sort((first, second) => second.effectiveFrom.localeCompare(first.effectiveFrom))[0]
  const rate = version?.rate ?? fallback.rate
  const overtimeEnabled = version?.overtimeEnabled ?? fallback.overtimeEnabled
  const multiplier = version?.overtimeMultiplier ?? fallback.overtimeMultiplier
  return overtimeEnabled ? rate * multiplier : rate
}

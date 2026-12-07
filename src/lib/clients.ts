/** Normalizes client names for reuse without making capitalization or extra spaces significant. */
export const normalizeClientName = (name: string) =>
  name.trim().replace(/\s+/g, ' ').toLowerCase()

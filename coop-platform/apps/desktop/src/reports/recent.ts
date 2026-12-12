/** The reports a person opened last, newest first, kept on this computer per person (no report data, only which reports). */
const MAX = 4
const keyOf = (username: string) => `reports.recent.${username.toLowerCase()}`

export function recentReports(username: string): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(keyOf(username)) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX) : []
  } catch {
    return []
  }
}

/** Puts a report first in the person's recent list and returns the new list. */
export function rememberReport(username: string, id: string): string[] {
  const next = [id, ...recentReports(username).filter((x) => x !== id)].slice(0, MAX)
  try { localStorage.setItem(keyOf(username), JSON.stringify(next)) } catch { /* storage full or off: the list is only a convenience */ }
  return next
}

import type { LoanSearch } from './api'

/** The statuses Find offers, as the server takes them, with the words shown. */
export const LOAN_STATUSES = [
  ['', 'Any status'],
  ['new', 'New (to verify)'],
  ['verified', 'Verified (to approve)'],
  ['approved', 'Approved, waiting for release'],
  ['released', 'Released'],
  ['disapproved', 'Disapproved'],
  ['cancelled', 'Cancelled'],
] as const

const KEYS = ['status', 'number', 'name', 'from', 'to'] as const

/** The filters as the part of an address after '?', only those filled in. */
export function searchQuery(s: LoanSearch): string {
  const q = new URLSearchParams()
  for (const k of KEYS) if (s[k]) q.set(k, s[k])
  return q.toString()
}

/** The filters back from that part of an address; missing ones are empty. */
export function searchFromQuery(query: string): LoanSearch {
  const q = new URLSearchParams(query)
  return { status: q.get('status') ?? '', number: q.get('number') ?? '', name: q.get('name') ?? '', from: q.get('from') ?? '', to: q.get('to') ?? '' }
}

/** The filters in words, for a heading: "Released · No. 0012 · name Osting · 2026-12-01 to 2026-12-18", or "All loan applications". */
export function describeSearch(s: LoanSearch): string {
  const parts: string[] = []
  if (s.status) parts.push(LOAN_STATUSES.find(([v]) => v === s.status)?.[1] ?? s.status)
  if (s.number) parts.push(`No. ${s.number}`)
  if (s.name) parts.push(`name ${s.name}`)
  if (s.from && s.to) parts.push(`${s.from} to ${s.to}`)
  else if (s.from) parts.push(`from ${s.from}`)
  else if (s.to) parts.push(`up to ${s.to}`)
  return parts.length ? parts.join(' · ') : 'All loan applications'
}

import type { InstalmentIn } from '../../api'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** 2026-01-31, 01/31/2026 (month first, as Philippine systems print), 31-Jan-2026 or Jan 31, 2026 → 2026-01-31; null when it is not a date. */
export function isoDate(v: string): string | null {
  const s = v.trim()
  const pad = (n: number) => String(n).padStart(2, '0')
  const ok = (y: number, m: number, d: number) => {
    const t = new Date(Date.UTC(y, m - 1, d))
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
  if (m) return ok(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  if (m) return ok(+m[3], +m[1], +m[2])
  m = /^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ,]+(\d{4})$/.exec(s)
  if (m && MONTHS.includes(m[2].toLowerCase())) return ok(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1])
  m = /^([A-Za-z]{3})[A-Za-z]*\.? (\d{1,2}),? (\d{4})$/.exec(s)
  if (m && MONTHS.includes(m[1].toLowerCase())) return ok(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2])
  return null
}

const amount = (v: string): number | null => {
  const s = v.trim().replace(/[₱,\s]/g, '')
  if (s === '' || s === '-') return 0
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null
}

/**
 * A schedule pasted from the cooperative's own system: one instalment a line, as due date, principal, interest (a number before the date is the instalment number;
 * columns after interest, such as the total or balance, are left alone). Lines with no date (headings, totals) are skipped.
 */
export function parseSchedule(text: string): { rows: InstalmentIn[]; problems: string[] } {
  const rows: InstalmentIn[] = []
  const problems: string[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return
    const cells = (line.includes('\t') ? line.split('\t') : line.split(/[;|]|,(?=\s*\D)|\s{2,}/)).map((c) => c.trim()).filter((c) => c !== '')
    const at = cells.findIndex((c) => isoDate(c) !== null)
    if (at < 0) return
    const principal = cells[at + 1] === undefined ? null : amount(cells[at + 1])
    const interest = cells[at + 2] === undefined ? 0 : amount(cells[at + 2])
    if (principal === null || interest === null) { problems.push(`Line ${i + 1}: the principal and interest after the date are not amounts.`); return }
    const seq = at > 0 && /^\d+$/.test(cells[at - 1]) ? Number(cells[at - 1]) : rows.length + 1
    rows.push({ seq, dueOn: isoDate(cells[at])!, principal, interest })
  })
  return { rows, problems }
}

import type { ReportResult } from '../../api'

const cell = (v: string | number | null) => {
  if (v == null) return ''
  const s = String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** A report's whole table as CSV: its title and run first, then the header, every row and the totals; numbers stay plain so a spreadsheet adds them up. */
export function reportCsv(r: ReportResult, choices: string): string {
  const lines = [[r.info.title], [choices], [`Run by ${r.ranBy} on ${r.ranAt.replace('T', ' ').slice(0, 19)}`], [], r.table.columns.map((c) => c.label), ...r.table.rows]
  if (r.table.totals) lines.push(r.table.totals)
  if (r.table.note) lines.push([], [r.table.note])
  return lines.filter((_, i) => i !== 1 || choices).map((l) => l.map(cell).join(',')).join('\r\n')
}

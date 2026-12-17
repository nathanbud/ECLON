import type { ListingLine, ListingRequest } from '../api/transactionListing'

/** Pure helpers for the transaction listing: nesting the lines into groups with their totals, and the CSV file. */

export interface ListingRow {
  kind: 'group' | 'line' | 'total'
  level: number
  /** a group's value ("12 Loans"); empty for a line */
  label: string
  /** the grouping key of a group */
  key: string | null
  count: number
  debit: number
  credit: number
  line: ListingLine | null
}

const sums = (ls: ListingLine[]) => ({ count: ls.length, debit: ls.reduce((s, l) => s + l.debit, 0), credit: ls.reduce((s, l) => s + l.credit, 0) })
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** The rows in tree order (a group, then what is in it), groups by value in natural order, lines in the server's order, the total last. Totals only drops the lines. */
export function listingRows(lines: ListingLine[], groupBy: string[], totalsOnly: boolean): ListingRow[] {
  const out: ListingRow[] = []
  const build = (ls: ListingLine[], keys: string[], level: number) => {
    if (keys.length === 0) {
      if (!totalsOnly) for (const l of ls) out.push({ kind: 'line', level, label: '', key: null, count: 1, debit: l.debit, credit: l.credit, line: l })
      return
    }
    const [key, ...rest] = keys
    const groups = new Map<string, ListingLine[]>()
    for (const l of ls) {
      const v = l.by[key] ?? '–'
      const g = groups.get(v)
      if (g) g.push(l)
      else groups.set(v, [l])
    }
    for (const [v, g] of [...groups].sort(([a], [b]) => natural(a, b))) {
      out.push({ kind: 'group', level, label: v, key, ...sums(g), line: null })
      build(g, rest, level + 1)
    }
  }
  build(lines, groupBy, 0)
  out.push({ kind: 'total', level: 0, label: 'Total', key: null, ...sums(lines), line: null })
  return out
}

const cell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** The rows as CSV, groups indented by level so the nesting survives in a spreadsheet. */
export function listingCsv(title: string, note: string, rows: ListingRow[], explanation: boolean): string {
  const head = ['Group', 'Date', 'Type', 'Control no.', 'Document', 'Member', 'GL account', ...(explanation ? ['Explanation'] : []), 'Debit', 'Credit', 'Lines', 'Posting tag', 'Encoded / approved / posted by']
  const body = rows.map((r) => {
    const l = r.line
    const group = r.kind === 'line' ? '' : `${'  '.repeat(r.level)}${r.label}`
    return [group, l?.date ?? '', l?.type ?? '', l ? String(l.ctl) : '', l?.doc ?? '', l?.member ?? '', l?.account ?? '', ...(explanation ? [l?.explanation ?? ''] : []),
      String(r.debit), String(r.credit), r.kind === 'line' ? '' : String(r.count), l?.tag ?? '', l?.people ?? '']
  })
  return [cell(title), cell(note), '', head.map(cell).join(','), ...body.map((x) => x.map(cell).join(','))].join('\r\n')
}

/** The choices of a run: what the server reads, and how the window shows it. */
export interface ListingForm extends ListingRequest {
  title: string
  showExplanation: boolean
  groupBy: string[]
  /** the groupings' names, in order, for the headings */
  groupLabels: string[]
  totalsOnly: boolean
}

/** The part the server reads. */
export function toListingRequest(f: ListingForm): ListingRequest {
  const { title: _t, showExplanation: _s, groupBy: _g, groupLabels: _l, totalsOnly: _o, ...req } = f
  return req
}

/** The choices from a report window's address (#/transaction-listing?f=…), or null when they are missing or broken. */
export function readListingForm(hash: string): ListingForm | null {
  try {
    const f = JSON.parse(new URLSearchParams(hash.split('?')[1] ?? '').get('f') ?? 'null') as ListingForm | null
    return f && typeof f.from === 'string' && typeof f.to === 'string' && Array.isArray(f.groupBy) && Array.isArray(f.groupLabels) ? f : null
  } catch {
    return null
  }
}

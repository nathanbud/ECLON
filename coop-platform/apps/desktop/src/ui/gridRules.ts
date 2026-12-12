import type { ReactNode } from 'react'
import type { XlsxSheet } from './xlsx'

/** The rules of the app's own data grid (`DataGrid.tsx`): sorting, searching, totals, windowing and CSV, kept pure so they are tested on their own. */

export type GridValue = string | number | null | undefined
export type GridType = 'text' | 'number' | 'money' | 'percent' | 'date'

export interface GridColumn<R> {
  key: string
  label: string
  /** How the value is shown, aligned, sorted and searched: numbers, money and percents right-aligned with tabular figures. */
  type?: GridType
  /** The plain value: sorted, searched, added up and written to CSV. */
  value: (row: R) => GridValue
  /** What the cell shows instead of the formatted value (a chip, a name with its number). Sorting and searching still use `value`. */
  render?: (row: R) => ReactNode
  /** Starting width in px; a column without one shares what is left. */
  width?: number
  /** Hidden until the person shows it from Columns. */
  hidden?: boolean
  /** Default true. */
  sortable?: boolean
  /** Add this column up for the totals row (over the rows shown, so a search narrows the totals too). */
  sum?: boolean
}

export type SortDir = 'asc' | 'desc'
export interface GridSort { key: string; dir: SortDir }

export const isNumeric = (t: GridType | undefined) => t === 'number' || t === 'money' || t === 'percent'

/** Starting widths by kind, so money columns line up from one report to the next. */
export const defaultWidth = (t: GridType | undefined): number | undefined =>
  t === 'money' ? 150 : t === 'number' ? 100 : t === 'percent' ? 100 : t === 'date' ? 115 : undefined

export const MIN_WIDTH = 60

/** A value as the cell shows it. */
export function formatValue(t: GridType | undefined, v: GridValue): string {
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'string') return v
  if (t === 'money') return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (t === 'percent') return `${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
  return v.toLocaleString(undefined, { maximumFractionDigits: 3 })
}

/** Blanks go last whichever way the column is sorted; numbers by size, text by the person's language, ignoring case. */
export function compareValues(a: GridValue, b: GridValue): number {
  const blankA = a === null || a === undefined || a === '', blankB = b === null || b === undefined || b === ''
  if (blankA || blankB) return blankA === blankB ? 0 : blankA ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

/** The rows in the sort's order; stable, so equal rows keep the server's order. No sort: the rows as they came. */
export function sortRows<R>(rows: R[], columns: GridColumn<R>[], sort: GridSort | null): R[] {
  if (!sort) return rows
  const col = columns.find((c) => c.key === sort.key)
  if (!col) return rows
  const sign = sort.dir === 'asc' ? 1 : -1
  return rows
    .map((r, i) => ({ r, i, v: col.value(r) }))
    .sort((x, y) => {
      const blankX = x.v === null || x.v === undefined || x.v === '', blankY = y.v === null || y.v === undefined || y.v === ''
      if (blankX !== blankY) return blankX ? 1 : -1 // blanks last both ways
      return sign * compareValues(x.v, y.v) || x.i - y.i
    })
    .map((x) => x.r)
}

/** Clicking a header: ascending, then descending, then back to the server's order. Numbers start with the largest, the usual question in a report. */
export function nextSort(current: GridSort | null, key: string, type: GridType | undefined): GridSort | null {
  const first: SortDir = isNumeric(type) ? 'desc' : 'asc'
  if (!current || current.key !== key) return { key, dir: first }
  if (current.dir === first) return { key, dir: first === 'asc' ? 'desc' : 'asc' }
  return null
}

/** The rows any of whose shown columns contain every word typed (as shown or as typed: 1,500.00 and 1500 both find 1500). */
export function filterRows<R>(rows: R[], columns: GridColumn<R>[], query: string): R[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return rows
  return rows.filter((r) => {
    const text = columns.map((c) => {
      const v = c.value(r)
      if (v === null || v === undefined) return ''
      return typeof v === 'number' ? `${v} ${formatValue(c.type, v)}` : v
    }).join(' \u0001 ').toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

/** The totals row over the rows given: a sum under each `sum` column, blank elsewhere. Null when no column is summed. */
export function sumRow<R>(rows: R[], columns: GridColumn<R>[]): Record<string, number> | null {
  if (!columns.some((c) => c.sum)) return null
  const out: Record<string, number> = {}
  for (const c of columns) {
    if (!c.sum) continue
    // in cents, so adding thousands of amounts does not drift
    let cents = 0
    for (const r of rows) {
      const v = c.value(r)
      if (typeof v === 'number' && Number.isFinite(v)) cents += Math.round(v * 100)
    }
    out[c.key] = cents / 100
  }
  return out
}

/**
 * Which rows to draw for a scrolled list of fixed-height rows: those in view plus `overscan` on each side, and the space the others take above and below,
 * so the scroll bar stays true while only a screenful is in the page.
 */
export function windowRange(count: number, rowHeight: number, scrollTop: number, viewHeight: number, overscan = 10) {
  if (count === 0 || rowHeight <= 0) return { start: 0, end: count, before: 0, after: 0 }
  const first = Math.floor(scrollTop / rowHeight)
  const start = Math.max(0, first - overscan)
  const end = Math.min(count, first + Math.ceil(viewHeight / rowHeight) + overscan)
  return { start, end, before: start * rowHeight, after: (count - end) * rowHeight }
}

const csvCell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** The rows as CSV, in the columns shown and the order on screen; numbers plain (no thousands separator) so a spreadsheet adds them up. */
export function gridCsv<R>(rows: R[], columns: GridColumn<R>[], totals?: Record<string, GridValue> | null): string {
  const plain = (v: GridValue) => (v === null || v === undefined ? '' : String(v))
  const lines = [columns.map((c) => csvCell(c.label)).join(',')]
  for (const r of rows) lines.push(columns.map((c) => csvCell(plain(c.value(r)))).join(','))
  if (totals) lines.push(columns.map((c, i) => csvCell(i === 0 && totals[c.key] === undefined ? 'Total' : plain(totals[c.key]))).join(','))
  return lines.join('\r\n')
}

/** The rows as an Excel sheet, in the columns shown and the order on screen, with the widths on screen and the totals row. */
export function gridSheet<R>(name: string, rows: R[], columns: GridColumn<R>[], width: (c: GridColumn<R>) => number | undefined,
  totals?: Record<string, GridValue> | null, title?: string[]): XlsxSheet {
  return {
    name, title,
    columns: columns.map((c) => ({ label: c.label, kind: c.type ?? 'text', width: width(c) })),
    rows: rows.map((r) => columns.map((c) => c.value(r))),
    totals: totals ? columns.map((c, i) => (totals[c.key] !== undefined ? totals[c.key] : i === 0 ? 'Total' : null)) : null,
  }
}

/** What the person changed about a grid, remembered on this computer under the grid's own name. */
export interface GridPrefs { widths: Record<string, number>; hidden: string[] }

export function readPrefs(storageKey: string | undefined): GridPrefs | null {
  if (!storageKey) return null
  try {
    const raw = localStorage.getItem(`grid:${storageKey}`)
    if (!raw) return null
    const p = JSON.parse(raw) as Partial<GridPrefs>
    return { widths: p.widths && typeof p.widths === 'object' ? p.widths : {}, hidden: Array.isArray(p.hidden) ? p.hidden.filter((h) => typeof h === 'string') : [] }
  } catch {
    return null
  }
}

export function writePrefs(storageKey: string | undefined, p: GridPrefs) {
  if (!storageKey) return
  try {
    localStorage.setItem(`grid:${storageKey}`, JSON.stringify(p))
  } catch {
    // storage is full or switched off; the grid still works, it just will not remember
  }
}

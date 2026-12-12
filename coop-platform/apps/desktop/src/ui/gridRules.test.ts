import { describe, expect, it } from 'vitest'
import { filterRows, gridCsv, nextSort, sortRows, sumRow, windowRange, type GridColumn } from './gridRules'

type R = { name: string; amount: number | null; ref: string }
const rows: R[] = [
  { name: 'Cruz, Ana', amount: 1500, ref: '10' },
  { name: 'santos, Ben', amount: null, ref: '9' },
  { name: 'Abad, Carl', amount: 200.1, ref: '100' },
  { name: 'Diaz, Dan', amount: 1500, ref: '2' },
]
const cols: GridColumn<R>[] = [
  { key: 'name', label: 'Member', value: (r) => r.name },
  { key: 'amount', label: 'Amount', type: 'money', sum: true, value: (r) => r.amount },
  { key: 'ref', label: 'Ref', value: (r) => r.ref },
]

describe('grid rules', () => {
  it('sorts text ignoring case, numbers by size, blanks last both ways, ties in the order they came', () => {
    expect(sortRows(rows, cols, { key: 'name', dir: 'asc' }).map((r) => r.name)).toEqual(['Abad, Carl', 'Cruz, Ana', 'Diaz, Dan', 'santos, Ben'])
    expect(sortRows(rows, cols, { key: 'amount', dir: 'desc' }).map((r) => r.name)).toEqual(['Cruz, Ana', 'Diaz, Dan', 'Abad, Carl', 'santos, Ben'])
    expect(sortRows(rows, cols, { key: 'amount', dir: 'asc' }).map((r) => r.name)).toEqual(['Abad, Carl', 'Cruz, Ana', 'Diaz, Dan', 'santos, Ben'])
    // numbers kept as text still sort as numbers
    expect(sortRows(rows, cols, { key: 'ref', dir: 'asc' }).map((r) => r.ref)).toEqual(['2', '9', '10', '100'])
    expect(sortRows(rows, cols, null)).toBe(rows)
  })

  it('cycles a header through its first direction, the other, then none; numbers start largest first', () => {
    expect(nextSort(null, 'amount', 'money')).toEqual({ key: 'amount', dir: 'desc' })
    expect(nextSort({ key: 'amount', dir: 'desc' }, 'amount', 'money')).toEqual({ key: 'amount', dir: 'asc' })
    expect(nextSort({ key: 'amount', dir: 'asc' }, 'amount', 'money')).toBeNull()
    expect(nextSort({ key: 'amount', dir: 'asc' }, 'name', 'text')).toEqual({ key: 'name', dir: 'asc' })
  })

  it('finds every word typed, in any shown column, as shown or as typed', () => {
    expect(filterRows(rows, cols, 'ana cruz').map((r) => r.name)).toEqual(['Cruz, Ana'])
    expect(filterRows(rows, cols, '1,500.00').length).toBe(2)
    expect(filterRows(rows, cols, '1500').length).toBe(2)
    expect(filterRows(rows, cols, '   ')).toBe(rows)
  })

  it('adds up the summed columns in cents', () => {
    const many = Array.from({ length: 1000 }, () => ({ name: 'x', amount: 0.1, ref: '1' }))
    expect(sumRow(many, cols)).toEqual({ amount: 100 })
    expect(sumRow(rows, cols.filter((c) => !c.sum))).toBeNull()
  })

  it('draws only the rows in view and keeps the space of the others', () => {
    expect(windowRange(1000, 30, 0, 300, 10)).toEqual({ start: 0, end: 20, before: 0, after: 980 * 30 })
    expect(windowRange(1000, 30, 3000, 300, 10)).toEqual({ start: 90, end: 120, before: 2700, after: 880 * 30 })
    expect(windowRange(1000, 30, 29_700, 300, 10)).toEqual({ start: 980, end: 1000, before: 980 * 30, after: 0 })
  })

  it('writes CSV in the columns shown with plain numbers and a total line', () => {
    const csv = gridCsv(rows.slice(0, 2), cols, sumRow(rows.slice(0, 2), cols))
    expect(csv.split('\r\n')).toEqual(['Member,Amount,Ref', '"Cruz, Ana",1500,10', '"santos, Ben",,9', 'Total,1500,'])
  })
})

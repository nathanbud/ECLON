import { describe, expect, it } from 'vitest'
import type { ListingLine } from '../api/transactionListing'
import { listingCsv, listingRows } from './listing'

const line = (type: string, gl: string, debit: number, credit: number): ListingLine => ({
  date: '2025-03-01', ctl: 1, doc: '', type, member: '–', account: gl, explanation: 'x, y', debit, credit, tag: '1 Posted', people: 'a / – / –', by: { type, gl },
})
const lines = [line('10 Deposit', '101 Cash', 100, 0), line('10 Deposit', '201 Savings', 0, 100), line('2 Loan release', '101 Cash', 0, 50), line('2 Loan release', '120 Loans', 50, 0)]

describe('transaction listing rows', () => {
  it('nests groups in natural order with their totals, lines inside, the total last', () => {
    const rows = listingRows(lines, ['type', 'gl'], false)
    expect(rows.filter((r) => r.kind === 'group' && r.level === 0).map((r) => r.label)).toEqual(['2 Loan release', '10 Deposit'])
    const deposit = rows.find((r) => r.label === '10 Deposit')!
    expect([deposit.count, deposit.debit, deposit.credit]).toEqual([2, 100, 100])
    expect(rows.filter((r) => r.kind === 'line')).toHaveLength(4)
    expect(rows[rows.length - 1]).toMatchObject({ kind: 'total', count: 4, debit: 150, credit: 150 })
  })

  it('totals only keeps the groups and the total', () => {
    const rows = listingRows(lines, ['type'], true)
    expect(rows.map((r) => r.kind)).toEqual(['group', 'group', 'total'])
    expect(listingRows(lines, [], true).map((r) => r.kind)).toEqual(['total'])
  })

  it('writes CSV with quoted cells and the explanation only when asked', () => {
    const csv = listingCsv('Transactions listing', 'note', listingRows(lines, ['type'], false), true)
    expect(csv).toContain('"x, y"')
    expect(listingCsv('t', 'n', listingRows(lines, [], false), false)).not.toContain('Explanation')
  })
})

describe('the report window address', () => {
  it('carries the choices to the window and back, and sends the server only what it reads', async () => {
    const { readListingForm, toListingRequest } = await import('./listing')
    const form = { from: '2025-03-01', to: '2025-03-31', types: [10], accounts: ['101'], tags: [1], amountOp: '<>', amount: 0, explanation: null,
      encodedBy: [42], approvedBy: [], postedBy: [], title: 'Transactions listing', showExplanation: true, groupBy: ['type'], groupLabels: ['Transaction type'], totalsOnly: false }
    const back = readListingForm(`#/transaction-listing?${new URLSearchParams({ f: JSON.stringify(form) })}`)
    expect(back).toEqual(form)
    expect(Object.keys(toListingRequest(back!)).sort()).toEqual(['accounts', 'amount', 'amountOp', 'approvedBy', 'encodedBy', 'explanation', 'from', 'postedBy', 'tags', 'to', 'types'])
    expect(readListingForm('#/transaction-listing?f=%7Bbroken')).toBeNull()
    expect(readListingForm('#/transaction-listing')).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { describeSearch, searchFromQuery, searchQuery } from './loanSearch'

describe('loan search filters', () => {
  it('go into an address and come back the same, only those filled in', () => {
    const s = { status: 'released', number: '', name: 'dela cruz', from: '2026-12-01', to: '2026-12-18' }
    expect(searchQuery(s)).toBe('status=released&name=dela+cruz&from=2026-12-01&to=2026-12-18')
    expect(searchFromQuery(searchQuery(s))).toEqual(s)
  })

  it('are put in words for a heading', () => {
    expect(describeSearch({ status: '', number: '', name: '', from: '', to: '' })).toBe('All loan applications')
    expect(describeSearch({ status: 'approved', number: '0012', name: '', from: '', to: '2026-12-18' })).toBe('Approved, waiting for release · No. 0012 · up to 2026-12-18')
  })
})

import { describe, expect, it } from 'vitest'
import { isOnlyOfficeChoice, singleOffice } from './offices'

describe('offices are hidden while there is only one', () => {
  it('counts the offices in the lookups', () => {
    expect(singleOffice({ restrik: { 1: 'MAIN OFFICE' } })).toBe(true)
    expect(singleOffice({ restrik: { 1: 'MAIN OFFICE', 2: 'BAUKO SATELLITE' } })).toBe(false)
    // none: the missing office must be seen, and nothing is hidden before the lookups load
    expect(singleOffice({ restrik: {} })).toBe(false)
    expect(singleOffice(undefined)).toBe(false)
  })
  it('hides a user’s Offices setting only when there is one office to choose', () => {
    expect(isOnlyOfficeChoice({ key: 'AccessRestrik', options: [{}] })).toBe(true)
    expect(isOnlyOfficeChoice({ key: 'AccessRestrik', options: [{}, {}] })).toBe(false)
    expect(isOnlyOfficeChoice({ key: 'AccessDepartment', options: [{}] })).toBe(false)
  })
})

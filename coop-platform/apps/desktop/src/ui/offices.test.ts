import { describe, expect, it } from 'vitest'
import { isOfficeField, officesVisible } from './offices'

describe('who sees offices', () => {
  it('shows them to a super administrator always', () => {
    expect(officesVisible({ roles: ['ADMIN', 'SUPERADMIN'], officesShown: false })).toBe(true)
    expect(officesVisible({ roles: ['ROLE_SUPERADMIN'] })).toBe(true)
  })
  it('shows them to administrators and staff only when a super administrator switched it on', () => {
    expect(officesVisible({ roles: ['ADMIN'], officesShown: false })).toBe(false)
    expect(officesVisible({ roles: ['ADMIN'] })).toBe(false)
    expect(officesVisible({ roles: ['ADMIN'], officesShown: true })).toBe(true)
    expect(officesVisible({ roles: [], officesShown: true })).toBe(true)
    expect(officesVisible(null)).toBe(false)
  })
  it('knows the office fields', () => {
    expect(isOfficeField({ key: 'RestrikID', lookup: 'restrik' })).toBe(true)
    expect(isOfficeField({ key: 'AccessRestrik' })).toBe(true)
    expect(isOfficeField({ key: 'ClientDEPT', lookup: 'department' })).toBe(false)
  })
})

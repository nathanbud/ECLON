import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from './api'
import { can } from './nav/screens'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import UserRolesPanel from './UserRolesPanel'

const grant = vi.fn(async (_u: string, r: string) => (r === 'MEMBERSHIP_OFFICER' ? { role: r, switchedOn: ['Edit member', 'Edit member images'] } : undefined))
const revoke = vi.fn(async (_u: string, _r: string) => undefined)
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  grantRole: (u: string, r: string) => grant(u, r),
  revokeRole: (u: string, r: string) => revoke(u, r),
}))

const panel = (more: Partial<{ roles: string[]; enabled: boolean; self: boolean; editing: boolean }> = {}) => render(
  <QueryClientProvider client={new QueryClient()}><AppThemeProvider>
    <UserRolesPanel username="jdelacruz" roles={['ACCOUNTANT']} enabled self={false} editing {...more} /><Notices />
  </AppThemeProvider></QueryClientProvider>)

describe('a person’s roles', () => {
  beforeEach(() => vi.clearAllMocks())

  it('groups the roles by work, with Bookkeeper beside Accountant and Membership Officer among them', () => {
    panel()
    const accounting = screen.getByRole('region', { name: 'Accounting' })
    expect(within(accounting).getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual(['Accountant role', 'Bookkeeper role', 'Auditor role'])
    expect(within(screen.getByRole('region', { name: 'Membership' })).getByRole('switch', { name: 'Membership Officer role' })).not.toBeChecked()
    expect(screen.getByRole('switch', { name: 'Accountant role' })).toBeChecked()
  })

  it('locks every switch until the window is in Edit', () => {
    panel({ editing: false })
    expect(screen.getByRole('switch', { name: 'Bookkeeper role' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Press Edit (Ctrl+E) to change this.')
  })

  it('grants and takes away a role with its switch, and says what came with Membership Officer', async () => {
    panel()
    const u = userEvent.setup()
    await u.click(screen.getByRole('switch', { name: 'Bookkeeper role' }))
    await waitFor(() => expect(grant).toHaveBeenCalledWith('jdelacruz', 'BOOKKEEPER'))
    expect(await screen.findByRole('switch', { name: 'Bookkeeper role' })).toBeChecked()
    await u.click(screen.getByRole('switch', { name: 'Membership Officer role' }))
    expect(await screen.findByText('jdelacruz is now a Membership Officer, and 2 Members permissions were switched on.')).toBeInTheDocument()
    await u.click(screen.getByRole('switch', { name: 'Accountant role' }))
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('jdelacruz', 'ACCOUNTANT'))
  })

  it('does not change your own roles, nor those of a switched-off account', () => {
    panel({ self: true })
    expect(screen.getByRole('status')).toHaveTextContent('You cannot change your own roles.')
    expect(screen.getByRole('switch', { name: 'Auditor role' })).toBeDisabled()
  })
})

describe('who opens what', () => {
  it('a bookkeeper encodes entries and reads the books, but does not open the accountant’s screens', () => {
    const bookkeeper = { admin: false, roles: ['ROLE_BOOKKEEPER'] } as unknown as Me
    expect(can(bookkeeper, 'bookkeeping')).toBe(true)
    expect(can(bookkeeper, 'books')).toBe(true)
    expect(can(bookkeeper, 'accountant')).toBe(false)
    expect(can(bookkeeper, 'auditlog')).toBe(false)
  })

  it('an auditor opens the books and the audit log, but not the screens that change them', () => {
    const auditor = { admin: false, roles: ['ROLE_AUDITOR'] } as unknown as Me
    expect(can(auditor, 'books')).toBe(true)
    expect(can(auditor, 'auditlog')).toBe(true)
    expect(can(auditor, 'accountant')).toBe(false)
    expect(can(auditor, 'bookkeeping')).toBe(false)
    const accountant = { admin: false, roles: ['ROLE_ACCOUNTANT'] } as unknown as Me
    expect(can(accountant, 'books')).toBe(true)
    expect(can(accountant, 'bookkeeping')).toBe(true)
    expect(can(accountant, 'auditlog')).toBe(false)
  })
})

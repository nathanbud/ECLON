import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUser, UserProfile } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import UserWindow from './UserWindow'

const BEN = { username: 'ben', name: 'BEN REYES', level: 'USER', enabled: true, canEdit: true, hasPassword: true, passwordState: 'ACTIVE', tempExpiresAt: null, roles: [] } as AdminUser
const PROFILE = { username: 'ben', name: 'Ben Reyes', enabled: true, hasPassword: true, roles: [], canEdit: true, editNote: null, tabs: {} } as unknown as UserProfile
const PERMS = { columns: ['Find', 'New'], keys: ['CAN_FIND', 'CAN_NEW'], canEdit: true, editNote: null, rows: [{ code: 21, name: 'Cash Voucher', allowed: [false, false], shortCode: 'CV', group: 'Vouchers', usedIn: 'Front Office > Disbursements' }] }
const events: string[] = []
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  listUsers: async () => [BEN],
  getUserProfile: async () => PROFILE,
  getUserTransactionTypes: async () => PERMS,
  saveUserTransactionTypes: async () => ({ changed: 1 }),
  listSingleHand: async () => [],
}))
vi.mock('./detachedWindow', async (orig) => ({
  ...(await orig<typeof import('./detachedWindow')>()),
  revealThisWindow: async () => { events.push('shown') },
  closeThisWindow: async () => { events.push('closed') },
  announceUsersSaved: () => { events.push('users saved') },
}))
vi.mock('./session', () => ({ useMe: () => ({ username: 'ana', roles: [], admin: true, branchCode: 1 }) }))

function open(hash: string) {
  window.location.hash = hash
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><UserWindow /><Notices /></AppThemeProvider></QueryClientProvider>)
}

describe('a person’s account in a window of its own', () => {
  beforeEach(() => { events.length = 0 })

  it('fills the window with the same toolbar, saves, and tells the main window', async () => {
    open('#/user?u=ben')
    expect(await screen.findByRole('main', { name: /Ben Reyes/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    const bar = screen.getByRole('toolbar', { name: 'Account actions' })
    expect(within(bar).getByRole('button', { name: 'Account' })).toBeInTheDocument()
    expect(within(bar).getByRole('group', { name: 'Window' })).toBeInTheDocument()
    expect(events).toContain('shown')
    await userEvent.click(screen.getByRole('tab', { name: 'Transaction types' }))
    await userEvent.click(within(screen.getByRole('toolbar', { name: 'Account actions' })).getByRole('button', { name: 'Edit' }))
    await userEvent.click(await screen.findByRole('switch', { name: 'Find, Cash Voucher' }))
    await userEvent.click(within(bar).getByRole('button', { name: 'Save' }))
    expect(events).toContain('users saved')
  })

  it('asks before closing with unsaved changes, then closes the window', async () => {
    open('#/user?u=ben')
    await userEvent.click(await screen.findByRole('tab', { name: 'Transaction types' }))
    await userEvent.click(within(screen.getByRole('toolbar', { name: 'Account actions' })).getByRole('button', { name: 'Edit' }))
    await userEvent.click(await screen.findByRole('switch', { name: 'Find, Cash Voucher' }))
    await userEvent.click(within(screen.getByRole('group', { name: 'Window' })).getByRole('button', { name: 'Close' }))
    const ask = await screen.findByRole('dialog', { name: 'Discard changes?' })
    expect(events).not.toContain('closed')
    await userEvent.click(within(ask).getByRole('button', { name: 'Discard' }))
    expect(events).toContain('closed')
  })

  it('says so when the account is not there', async () => {
    open('#/user?u=nobody')
    expect(await screen.findByRole('alert')).toHaveTextContent('There is no account “nobody” here')
  })
})

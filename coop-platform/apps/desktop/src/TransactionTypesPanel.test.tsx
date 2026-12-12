import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUser, TransactionPermissions, UserProfile } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import UserProfileDialog from './UserProfileDialog'
import { unsavedWork } from './leaveGuard'

const PROFILE = { username: 'ben', name: 'Ben Reyes', enabled: true, hasPassword: true, roles: [], canEdit: true, editNote: null, tabs: {} } as unknown as UserProfile
const row = (code: number, name: string, group: string, find: boolean, made: boolean, usedIn: string | null = null) =>
  ({ code, name, allowed: [find, made], shortCode: name.slice(0, 2).toUpperCase(), group, usedIn })
// 20 types, so the list has two pages
const ROWS = [
  row(21, 'Cash Voucher', 'Vouchers', false, false, 'Front Office > Disbursements'),
  row(10, 'Cash Receipt', 'Receipts', true, true, 'Front Office > Cash > Receipt'),
  ...Array.from({ length: 18 }, (_, i) => row(66 + i, `ATM Type ${String(i + 1).padStart(2, '0')}`, 'ATM', false, false)),
]
let perms: TransactionPermissions
const saved: unknown[] = []
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getUserProfile: async () => PROFILE,
  getUserTransactionTypes: async () => perms,
  saveUserTransactionTypes: async (_u: string, changes: unknown) => { saved.push(changes); return { changed: 1 } },
  listSingleHand: async () => [],
}))
vi.mock('./session', () => ({ useMe: () => ({ username: 'ana', roles: [], admin: true, branchCode: 1 }) }))

const ben = { username: 'ben', name: 'BEN REYES', level: 'USER', enabled: true, canEdit: true, hasPassword: true, passwordState: 'ACTIVE', tempExpiresAt: null, roles: [] } as AdminUser

async function open() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider>
    <UserProfileDialog user={ben} onClose={() => {}} onSetPassword={() => {}} onNotice={() => {}} /><Notices />
  </AppThemeProvider></QueryClientProvider>)
  await userEvent.click(await screen.findByRole('tab', { name: 'Transaction types' }))
  return screen.findByRole('table', { name: 'Transaction type permissions' })
}

describe('Transaction types', () => {
  beforeEach(() => {
    saved.length = 0
    perms = { columns: ['Find', 'New'], keys: ['CAN_FIND', 'CAN_NEW'], canEdit: true, editNote: null, rows: ROWS }
  })

  it('lists each type with where it is used, a page at a time', async () => {
    const table = await open()
    expect(within(table).getByText('Front Office > Disbursements')).toBeInTheDocument()
    expect(within(table).getAllByText('Not used by this app').length).toBeGreaterThan(0)
    expect(within(table).getByRole('switch', { name: 'Find, Cash Receipt' })).toBeChecked()
    expect(screen.getByText('Showing 1–15 of 20')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('Showing 16–20 of 20')).toBeInTheDocument()
  })

  it('searches and filters', async () => {
    const table = await open()
    await userEvent.type(screen.getByRole('textbox', { name: 'Search transaction types' }), 'voucher')
    expect(within(table).getAllByRole('row')).toHaveLength(2)
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search transaction types' }))
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Given Find or New' }))
    expect(within(table).getAllByRole('row').slice(1).map((r) => within(r).getByRole('switch', { name: /^Find/ }).getAttribute('aria-label'))).toEqual(['Find, Cash Receipt'])
    expect(screen.getByRole('button', { name: 'Filter · 1' })).toBeInTheDocument()
  })

  it('gives rights by switch and in bulk, and saves them together', async () => {
    const table = await open()
    await userEvent.click(within(table).getByRole('switch', { name: 'Find, Cash Voucher' }))
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Select ATM Type 01' }))
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Select ATM Type 02' }))
    await userEvent.click(screen.getByRole('button', { name: 'Bulk actions · 2' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Give Find and New' }))
    expect(within(table).getByRole('switch', { name: 'New, ATM Type 02' })).toBeChecked()
    await userEvent.click(within(screen.getByRole('toolbar', { name: 'Account actions' })).getByRole('button', { name: 'Save' }))
    expect(saved).toHaveLength(1)
    expect(saved[0]).toEqual(expect.arrayContaining([
      { code: 21, column: 'CAN_FIND', allowed: true },
      { code: 66, column: 'CAN_FIND', allowed: true }, { code: 66, column: 'CAN_NEW', allowed: true },
      { code: 67, column: 'CAN_FIND', allowed: true }, { code: 67, column: 'CAN_NEW', allowed: true },
    ]))
    expect(saved[0]).toHaveLength(5)
  })

  it('edits from the Account menu as in the member profile: Edit, then Ctrl+S saves and Esc cancels', async () => {
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Account' }))
    expect(screen.getByRole('menuitem', { name: /Save/ })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit/ }))
    expect(within(screen.getByRole('toolbar', { name: 'Account actions' })).getByRole('status')).toHaveTextContent('Editing. No changes yet.')
    await userEvent.click(screen.getByRole('switch', { name: 'New, Cash Voucher' }))
    expect(within(screen.getByRole('toolbar', { name: 'Account actions' })).getByRole('status')).toHaveTextContent('Editing. 1 change not saved.')
    await userEvent.keyboard('{Control>}s{/Control}')
    expect(saved).toEqual([[{ code: 21, column: 'CAN_NEW', allowed: true }]])
    await userEvent.click(screen.getByRole('button', { name: 'Account' }))
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit/ }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByText(/^Editing\./)).toBeNull()
    expect(screen.getByRole('dialog', { name: /Ben Reyes/ })).toBeInTheDocument()
  })

  it('has a toolbar with Edit, Save and Cancel, each only while it can run', async () => {
    await open()
    const bar = screen.getByRole('toolbar', { name: 'Account actions' })
    expect(within(bar).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(within(bar).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await userEvent.click(within(bar).getByRole('button', { name: 'Edit' }))
    expect(within(bar).getByRole('button', { name: 'Edit' })).toBeDisabled()
    await userEvent.click(screen.getByRole('switch', { name: 'Find, Cash Voucher' }))
    await userEvent.click(within(bar).getByRole('button', { name: 'Save' }))
    expect(saved).toEqual([[{ code: 21, column: 'CAN_FIND', allowed: true }]])
    expect(within(bar).getByRole('button', { name: 'Edit' })).toBeEnabled()
  })

  it('minimizes to a bar keeping its edits, and maximizes', async () => {
    await open()
    const win = screen.getByRole('group', { name: 'This window' })
    await userEvent.click(within(win).getByRole('button', { name: 'Maximize' }))
    expect(within(screen.getByRole('group', { name: 'This window' })).getByRole('button', { name: 'Restore' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: 'Find, Cash Voucher' }))
    await userEvent.click(within(screen.getByRole('group', { name: 'This window' })).getByRole('button', { name: 'Minimize' }))
    const bar = await screen.findByRole('region', { name: 'ben, minimized' })
    expect(within(bar).getByText('1 not saved')).toBeInTheDocument()
    // Home, the menu and search in the app's title bar (still in view above the window) ask first
    expect(unsavedWork()).toBe('1 change to ben not saved.')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await userEvent.click(within(bar).getByRole('button', { name: 'Restore ben' }))
    expect(await screen.findByRole('switch', { name: 'Find, Cash Voucher' })).toBeChecked()
    expect(screen.queryByRole('region', { name: 'ben, minimized' })).toBeNull()
  })

  it('offers the colour choice of the side menu from the toolbar', async () => {
    await open()
    const bar = screen.getByRole('toolbar', { name: 'Account actions' })
    await userEvent.click(within(bar).getByRole('button', { name: /^Colour, / }))
    const colours = await screen.findByRole('radiogroup', { name: 'Colour' })
    expect(within(colours).getAllByRole('radio').length).toBeGreaterThan(1)
  })

  it('takes rights away from one row through its menu', async () => {
    const table = await open()
    await userEvent.click(within(table).getByRole('button', { name: 'More for Cash Receipt' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Take away Find and New' }))
    expect(within(table).getByRole('switch', { name: 'Find, Cash Receipt' })).not.toBeChecked()
    expect(within(table).getByRole('switch', { name: 'New, Cash Receipt' })).not.toBeChecked()
  })

  it('shows why nothing can be changed when the account is not theirs to edit', async () => {
    perms = { ...perms, canEdit: false, editNote: 'Editing is switched off on this server.' }
    const table = await open()
    const sw = within(table).getByRole('switch', { name: 'Find, Cash Voucher' })
    expect(sw).toBeDisabled()
    expect(sw).toHaveAccessibleDescription('Editing is switched off on this server.')
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Bulk actions' })).toBeDisabled()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUser } from './api'
import { AppThemeProvider } from './theme'
import UsersPage from './UsersPage'
import { Notices } from './ui/notices'

const user = (username: string, more: Partial<AdminUser> = {}): AdminUser => ({
  username, name: username.toUpperCase(), level: 'USER', enabled: true, canEdit: false, hasPassword: true, passwordState: 'ACTIVE', tempExpiresAt: null, roles: [], ...more,
})
const USERS = [
  user('ana', { name: 'ANA DELA CRUZ', level: 'ADMIN' }),
  user('ben', { roles: ['MEMBERSHIP_OFFICER'] }),
  user('cora', { enabled: false }),
  user('dan', { passwordState: 'NONE', hasPassword: false, roles: ['BOOKKEEPER'] }),
]
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  listUsers: vi.fn(async () => USERS),
  listSingleHand: vi.fn(async () => [{ username: 'cora', reason: 'small office', grantedBy: 'ana', grantedAt: '2026-12-01', steps: ['VOUCHER_POST'] }]),
  listLockedUsers: vi.fn(async () => [{ username: 'ben' }]),
  setUserEnabled: (...a: unknown[]) => setEnabled(...a),
}))
const setEnabled = vi.fn(async (..._: unknown[]) => ({ changed: 1 }))
vi.mock('./session', () => ({ useMe: () => ({ username: 'ana', name: 'ANA DELA CRUZ', roles: [], canEdit: true, canApprove: false, admin: true, mustChangePassword: false, branchCode: 1 }) }))
vi.mock('./toolbarSlot', () => ({ ToolbarPortal: ({ children }: { children: React.ReactNode }) => <div data-testid="title-bar">{children}</div> }))
vi.mock('./NewUserDialog', () => ({ default: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="New user window" /> : null) }))
// a window of its own cannot open here unless a test says so; the account then opens inside the app
let ownWindow = false
const opened: string[] = []
vi.mock('./detachedWindow', async (orig) => ({ ...(await orig<typeof import('./detachedWindow')>()), openUserWindow: (u: string) => { opened.push(u); return ownWindow } }))
vi.mock('./UserProfileDialog', () => ({ default: ({ user }: { user: AdminUser | null }) => (user ? <div role="dialog" aria-label={`Account setup of ${user.username}`} /> : null) }))

function show(onAuditLog = vi.fn()) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><UsersPage onAuditLog={onAuditLog} /><Notices /></AppThemeProvider></QueryClientProvider>)
  return onAuditLog
}
const listed = () => within(screen.getByRole('table', { name: 'Users' })).queryAllByRole('row').slice(1).map((r) => r.querySelector('p')?.textContent)

describe('Users', () => {
  beforeEach(() => { vi.clearAllMocks(); ownWindow = false; opened.length = 0 })

  it('shows each name with every word capitalised', async () => {
    show()
    expect(await screen.findByText('Ana Dela Cruz')).toBeInTheDocument()
  })

  it('has a Users menu in the title bar that narrows the list, with a count for each choice', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    const menuButton = within(screen.getByTestId('title-bar')).getByRole('button', { name: /Users/ })
    expect(menuButton).toHaveAttribute('aria-keyshortcuts', 'Alt+U')
    await userEvent.click(menuButton)
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: /New user/ })).toHaveTextContent('Ctrl+N')
    for (const [label, count] of [['All users', '4'], ['Enabled', '3'], ['Disabled', '1'], ['Administrators', '1'], ['Membership Officers', '1'], ['Needs a password', '1'], ['Locked out', '1']]) {
      expect(within(menu).getByRole('menuitem', { name: new RegExp(`^${label}`) })).toHaveTextContent(count)
    }
    await userEvent.click(within(menu).getByRole('menuitem', { name: /^Disabled/ }))
    expect(listed()).toEqual(['cora'])
    expect(screen.getByText('Showing 1 of 4 users')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone' }))
    expect(listed()).toEqual(['ana', 'ben', 'cora', 'dan'])
  })

  it('narrows the list with the Show choice and the search, and counts what is shown', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    expect(screen.getByText('4 users, 3 enabled, 1 needing a password, 1 locked out')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('combobox', { name: 'Show' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Membership Officers (1)' }))
    expect(listed()).toEqual(['ben'])
    await userEvent.click(screen.getByRole('button', { name: 'Show everyone' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Search by username or name' }), 'dela')
    expect(listed()).toEqual(['ana'])
    expect(screen.getByText('Showing 1 of 4 users')).toBeInTheDocument()
  })

  it('shows each person with their initials and an Active or Disabled status', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^Open ${name}'s account setup`) })
    expect(within(row('ana')).getByText('AC')).toBeInTheDocument()
    expect(within(row('ana')).getByText('Active')).toBeInTheDocument()
    expect(within(row('cora')).queryByText('Active')).toBeNull()
  })

  it('shows who is locked out, and opens the Audit Log from the menu', async () => {
    const audit = show()
    await screen.findByText('Ana Dela Cruz')
    await userEvent.click(within(screen.getByTestId('title-bar')).getByRole('button', { name: /Users/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Locked out/ }))
    expect(listed()).toEqual(['ben'])
    await userEvent.click(within(screen.getByTestId('title-bar')).getByRole('button', { name: /Users/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Audit Log/ }))
    expect(audit).toHaveBeenCalledOnce()
  })

  it('opens the New user window with Ctrl+N', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    await userEvent.keyboard('{Control>}n{/Control}')
    expect(screen.getByRole('dialog', { name: 'New user window' })).toBeInTheDocument()
  })

  it('opens the account setup from anywhere on the row, not only the name, but not from its switches and buttons', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    const row = screen.getByRole('row', { name: "Open ben's account setup" })
    const cells = within(row).getAllByRole('cell')
    // the Level and Password cells, beside their buttons
    await userEvent.click(cells[2])
    expect(screen.getByRole('dialog', { name: 'Account setup of ben' })).toBeInTheDocument()
  })

  it('opens the account in a window of its own when it can, like a loan application', async () => {
    ownWindow = true
    show()
    await userEvent.click(await screen.findByRole('row', { name: "Open ben's account setup" }))
    expect(opened).toEqual(['ben'])
    expect(screen.queryByRole('dialog', { name: 'Account setup of ben' })).toBeNull()
  })

  it('does not open the account setup when a switch or button on the row is used', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    const row = screen.getByRole('row', { name: "Open dan's account setup" })
    await userEvent.click(within(row).getByRole('button', { name: 'Issue' }))
    expect(screen.queryByRole('dialog', { name: 'Account setup of dan', hidden: true })).not.toBeInTheDocument()
  })

  it('switches an account off after asking, and on again at once', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    await userEvent.click(screen.getByRole('switch', { name: 'Enabled, ben' }))
    const ask = await screen.findByRole('dialog', { name: 'Switch off ben?' })
    expect(ask).toHaveTextContent('will no longer be able to sign in')
    expect(setEnabled).not.toHaveBeenCalled()
    await userEvent.click(within(ask).getByRole('button', { name: 'Switch off' }))
    expect(setEnabled).toHaveBeenCalledWith('ben', false)
    // the page behind stays hidden from screen readers until the dialog's closing animation ends
    await userEvent.click(await screen.findByRole('switch', { name: 'Enabled, cora' }))
    expect(setEnabled).toHaveBeenCalledWith('cora', true)
    expect(await screen.findByText('cora can sign in again')).toBeInTheDocument()
  })

  it('does nothing when switching off is cancelled, and never offers it on your own account', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    expect(screen.getByRole('switch', { name: 'Enabled, ana' })).toBeDisabled()
    await userEvent.click(screen.getByRole('switch', { name: 'Enabled, dan' }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Switch off dan?' })).getByRole('button', { name: 'Cancel' }))
    expect(setEnabled).not.toHaveBeenCalled()
  })

  it('says the level in words, marks a switched-off account with a chip, and tells the keyboard why a switch cannot be used', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^Open ${name}'s account setup`) })
    expect(within(row('ana')).getByText('Administrator')).toBeInTheDocument()
    expect(within(row('ana')).queryByText('ADMIN')).toBeNull()
    expect(within(row('cora')).getByText('Disabled')).toBeInTheDocument()
    expect(within(row('ben')).queryByText('Disabled')).toBeNull()
    // the reason is read out with the switch, not only shown in a hover box the keyboard never reaches
    expect(screen.getByRole('switch', { name: 'Enabled, ana' })).toHaveAccessibleDescription('You cannot switch off your own account')
  })

  it('lists the roles of each person and working alone as a chip, with no switches for them on the list', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^Open ${name}'s account setup`) })
    expect(within(row('ben')).getByText('Membership Officer')).toBeInTheDocument()
    expect(within(row('dan')).getByText('Bookkeeper')).toBeInTheDocument()
    expect(within(row('cora')).getByText('Works alone')).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: /Membership Officer|Alone:/ })).toBeNull()
  })

  it('shows the reason when the server refuses as a pop-up, not inside the page (which would push the list down)', async () => {
    setEnabled.mockRejectedValueOnce(new Error("Only a super administrator can change an administrator's account or anyone's level."))
    show()
    await screen.findByText('Ana Dela Cruz')
    await userEvent.click(screen.getByRole('switch', { name: 'Enabled, cora' }))
    const popup = await screen.findByRole('alert')
    expect(popup).toHaveTextContent(/Only a super administrator can change/)
    expect(screen.getByRole('table', { name: 'Users' })).not.toHaveTextContent(/Only a super administrator/)
  })

  it('opens the menu with Alt+U', async () => {
    show()
    await screen.findByText('Ana Dela Cruz')
    await userEvent.keyboard('{Alt>}u{/Alt}')
    expect(await screen.findByRole('menu')).toBeInTheDocument()
  })
})

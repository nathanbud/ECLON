import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AdminUser, UserProfile } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import UserProfileDialog from './UserProfileDialog'

const field = (label: string, key: string, value: string | null, kind: 'bool' | 'text' = 'bool') => ({ label, key, value, kind, editable: false, raw: value })
const PROFILE = {
  username: 'ben', name: 'Ben Reyes', enabled: true, hasPassword: true, roles: ['BOOKKEEPER'], canEdit: false, editNote: 'Editing is switched off on this server.',
  tabs: {
    general: [{ title: 'Person', fields: [field('First name', 'AccessFName', 'Ben', 'text')] }],
    transactions: [{ title: 'Assignment and cash drawer', fields: [field('Head cashier', 'AccessIsHeadCashier', '0')] }],
    receivables: [{ title: 'Loan process', fields: [field('1 · Profiling', 'AccessCanAddLoanApplication', '1')] }],
    client: [{ title: 'Members', fields: [field('Edit member', 'AccessCanEditClient', '0')] }],
  },
} as unknown as UserProfile
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getUserProfile: vi.fn(async () => PROFILE),
  getUserTransactionTypes: vi.fn(async () => ({ columns: ['Find', 'New'], keys: ['CAN_FIND', 'CAN_NEW'], canEdit: false, editNote: null, rows: [] })),
  listSingleHand: vi.fn(async () => [{ username: 'ben', reason: 'one-person office', grantedBy: 'ana', grantedAt: '2026-12-01', steps: ['RELEASE_POST'] }]),
}))
vi.mock('./session', () => ({ useMe: () => ({ username: 'ana', roles: [], admin: true, branchCode: 1 }) }))

const ben = { username: 'ben', name: 'BEN REYES', level: 'USER', enabled: true, canEdit: false, hasPassword: true, passwordState: 'ACTIVE', tempExpiresAt: null, roles: ['BOOKKEEPER'] } as AdminUser

describe('a person’s window', () => {
  it('lays out everything they may do by the work it is for, with roles and working alone, step by step, inside', async () => {
    render(<QueryClientProvider client={new QueryClient()}><AppThemeProvider>
      <UserProfileDialog user={ben} onClose={() => {}} onSetPassword={() => {}} onNotice={() => {}} /><Notices />
    </AppThemeProvider></QueryClientProvider>)
    const dialog = await screen.findByRole('dialog')
    const tabs = within(dialog).getByRole('tablist', { name: 'Account setup sections' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Profile', 'Roles', 'Teller and cash', 'Loans', 'Members', 'Transaction types'])
    expect(await within(dialog).findByText('Bookkeeper')).toBeInTheDocument() // the role is named in the header
    const u = userEvent.setup()
    await u.click(within(tabs).getByRole('tab', { name: 'Roles' }))
    expect(within(dialog).getByRole('switch', { name: 'Bookkeeper role' })).toBeChecked()
    await u.click(within(tabs).getByRole('tab', { name: 'Loans' }))
    expect(within(dialog).getByText('1 · Profiling')).toBeInTheDocument()
    const alone = await within(dialog).findByRole('region', { name: 'Working alone' })
    expect(within(alone).getByText('Post a loan release').parentElement).toHaveTextContent('allowed')
    expect(within(alone).getByText('Approve a loan release voucher').parentElement).toHaveTextContent('not allowed')
    expect(within(dialog).getByText('Allowed by ana: one-person office')).toBeInTheDocument()
  })
})

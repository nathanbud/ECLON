import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Policies, Policy } from './api/policies'
import PoliciesPage from './PoliciesPage'
import { cannotChange, shown, standing, valueProblem } from './policyRules'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

const api = vi.hoisted(() => ({
  getPolicies: vi.fn(), changePolicy: vi.fn(), approvePolicyChange: vi.fn(), rejectPolicyChange: vi.fn(), withdrawPolicyChange: vi.fn(),
}))
vi.mock('./api/policies', async (orig) => ({ ...(await orig<typeof import('./api/policies')>()), ...api }))
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), getChart: () => Promise.resolve([]) }))

const row = (o: Partial<Policy>): Policy => ({
  key: 'security.max_failed_sign_ins', group: 'Sign-in', label: 'Wrong passwords before an account is locked', kind: 'NUMBER', help: 'Counted within the lock time.',
  value: '10', valueName: null, start: '10', chosen: false, min: '3', max: '100', approval: false, superAdmin: false, updatedBy: null, updatedAt: null, pending: null, ...o,
})

const data = (o: Partial<Policies> = {}): Policies => ({
  policies: [
    row({}),
    row({ key: 'gl.dividend_fund', group: 'Ledger accounts', label: 'Dividend fund', kind: 'ACCOUNT', value: null, start: null, min: null, max: null, approval: true }),
    row({
      key: 'td.certificate_fee', group: 'Fees and rates', label: 'Time deposit certificate fee', kind: 'MONEY', value: '25.00', start: '25.00', min: '0', max: '100000', approval: true,
      pending: { id: 7, value: '30.00', valueName: null, requestedBy: 'ana', requestedAt: '2026-12-06T09:00:00', reason: 'Board resolution 4' },
    }),
    row({ key: 'system.profile_edits', group: 'System', label: 'Profile edits', kind: 'SWITCH', value: 'false', start: 'false', min: null, max: null, superAdmin: true }),
  ],
  types: [], superAdmin: false, approvalsSetUp: true, user: 'boss', ...o,
})

function show(initialGroup?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><PoliciesPage initialGroup={initialGroup} /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getPolicies.mockResolvedValue(data())
})

describe('Policies', () => {
  it('reads values in words and says what is missing', () => {
    expect(shown({ kind: 'SWITCH', value: 'true', valueName: null })).toBe('On')
    expect(shown({ kind: 'ACCOUNT', value: '20126', valueName: 'Patronage refund payable' })).toBe('20126 Patronage refund payable')
    expect(shown({ kind: 'ACCOUNT', value: null, valueName: null })).toBe('Not chosen')
    expect(cannotChange(data().policies[3], data())).toContain('super administrator')
    expect(cannotChange(data().policies[3], data({ superAdmin: true }))).toBeNull()
    const n = { kind: 'NUMBER' as const, min: '3', max: '100' }
    expect(valueProblem(n, '5')).toBeNull()
    expect(valueProblem(n, '500')).toBe('Use at most 100.')
    expect(valueProblem(n, '2.5')).toBe('Use a whole number.')
    expect(valueProblem({ kind: 'MONEY', min: '0', max: null }, '12.50')).toBeNull()
    expect(valueProblem({ kind: 'TEXT', min: null, max: null }, 'abc')).toBeNull()
  })

  it('shows only the policies not chosen yet, and the approval rule once per group', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Show only these' }))
    expect(screen.queryByText('Wrong passwords before an account is locked')).not.toBeInTheDocument()
    expect(screen.getByText('Dividend fund')).toBeInTheDocument()
    expect(screen.getByText('Changes need approval')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show all policies' }))
    expect(screen.getByText('Wrong passwords before an account is locked')).toBeInTheDocument()
  })

  it('refuses a number out of range while typing', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Change Wrong passwords before an account is locked' }))
    const dialog = await screen.findByRole('dialog')
    const value = within(dialog).getByRole('textbox', { name: 'Wrong passwords before an account is locked' })
    await userEvent.clear(value)
    await userEvent.type(value, '500')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Audit finding 2026-3')
    expect(within(dialog).getByText('Use at most 100.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('opens on one group from the side menu (Loans > Loan policies opens the Loans group)', async () => {
    show('Fees and rates')
    expect(await screen.findByRole('heading', { name: 'Fees and rates' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Ledger accounts' })).toBeNull()
  })

  it('lists the policies by group, with the accounts not chosen', async () => {
    show()
    expect(await screen.findByRole('heading', { name: 'Ledger accounts' })).toBeInTheDocument()
    expect(screen.getByText('Not chosen')).toBeInTheDocument()
    expect(screen.getByText(/1 policy is not set yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change Profile edits' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Change Time deposit certificate fee' })).toBeDisabled()
  })

  it('changes a limit with a reason', async () => {
    api.changePolicy.mockResolvedValue(data())
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Change Wrong passwords before an account is locked' }))
    const dialog = await screen.findByRole('dialog')
    const value = within(dialog).getByRole('textbox', { name: 'Wrong passwords before an account is locked' })
    await userEvent.clear(value)
    await userEvent.type(value, '5')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Audit finding 2026-3')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.changePolicy).toHaveBeenCalledWith('security.max_failed_sign_ins', '5', 'Audit finding 2026-3'))
    expect(await screen.findByText(/Saved: it applies from now on/)).toBeInTheDocument()
  })

  it('lets another administrator approve a waiting change', async () => {
    api.approvePolicyChange.mockResolvedValue(data())
    show()
    expect(await screen.findByText(/ana asks to change it to/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Approve the change to Time deposit certificate fee' }))
    await waitFor(() => expect(api.approvePolicyChange).toHaveBeenCalled())
    expect(api.approvePolicyChange.mock.calls[0][0]).toBe(7)
  })

  it('offers only Withdraw on the person’s own request', async () => {
    api.getPolicies.mockResolvedValue(data({ user: 'ana' }))
    show()
    expect(await screen.findByRole('button', { name: 'Withdraw' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument()
  })

  it('says where each policy stands', () => {
    expect(standing({ value: null, chosen: false, pending: null }).label).toBe('Needed')
    expect(standing({ value: '10', chosen: false, pending: null }).label).toBe('Starting value')
    expect(standing({ value: '10', chosen: true, pending: null }).label).toBe('Set')
    expect(standing(data().policies[2]).label).toBe('Waiting for approval')
  })

  it('narrows the list to a group from the side menu, and by search', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Ledger accounts, 1 not chosen' }))
    expect(screen.getByText('Dividend fund')).toBeInTheDocument()
    expect(screen.queryByText('Wrong passwords before an account is locked')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'All policies' }))
    await userEvent.type(screen.getByPlaceholderText('Search policies'), 'certificate')
    expect(screen.getByText('Time deposit certificate fee')).toBeInTheDocument()
    expect(screen.queryByText('Dividend fund')).not.toBeInTheDocument()
    await userEvent.clear(screen.getByPlaceholderText('Search policies'))
    await userEvent.type(screen.getByPlaceholderText('Search policies'), 'zzz')
    expect(screen.getByText('No policy matches')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show all policies' }))
    expect(screen.getByText('Dividend fund')).toBeInTheDocument()
  })

  it('shows a refusal as a pop-up', async () => {
    api.approvePolicyChange.mockRejectedValue(new Error('You asked for this change, so another administrator must approve it. Nothing was changed.'))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve the change to Time deposit certificate fee' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('another administrator must approve it')
  })
})

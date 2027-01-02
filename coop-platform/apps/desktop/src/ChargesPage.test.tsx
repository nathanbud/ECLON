import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChargeSheet, Me } from './api'
import ChargesPage from './ChargesPage'
import { AppThemeProvider } from './theme'
import { Notices, noticeMutationCache } from './ui/notices'

const calls = { page: vi.fn(), one: vi.fn(), create: vi.fn(), approve: vi.fn(), close: vi.fn() }
let roles: string[] = []
vi.mock('./session', () => ({ useMe: () => ({ username: 'ana', name: 'Ana', roles, canEdit: false, canApprove: false, admin: false, mustChangePassword: false, branchCode: 1 }) as unknown as Me }))
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getChargeSheets: () => calls.page(), getChargeSheet: (...a: unknown[]) => calls.one(...a), createChargeSheet: (...a: unknown[]) => calls.create(...a),
  approveChargeSheet: (...a: unknown[]) => calls.approve(...a), closeChargeSheet: (...a: unknown[]) => calls.close(...a),
  searchMembers: async () => ({ totalElements: 1, content: [{ id: { branchCode: 1, clientId: 7 }, lastName: 'Reyes', firstName: 'Ben' }] }),
}))

const sheet = (o: Partial<ChargeSheet>): ChargeSheet => ({
  id: 4, reference: 'CHG-4', typeCode: 1, type: 'Canteen', date: '2027-01-02', description: 'Canteen week 1', creditAccount: '40101', creditTitle: 'Canteen sales', status: 'PENDING',
  createdBy: 'ben', createdAt: '2027-01-02T09:00:00', decidedBy: null, decidedAt: null, decisionNote: null, documentNo: null, members: 1, total: 350, ...o,
})
const type = { typeCode: 1, name: 'Canteen', ready: true, limit: 500, creditAccount: '40101', creditTitle: 'Canteen sales' }
const line = { lineNo: 1, clientId: 7, name: 'Reyes, Ben', amount: 350, note: null, owed: 200, overLimit: true, alsoOn: 'CHG-3' }

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } }, mutationCache: noticeMutationCache() })
  render(<QueryClientProvider client={qc}><AppThemeProvider><ChargesPage /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => {
  Object.values(calls).forEach((c) => c.mockReset()); roles = ['ROLE_ACCOUNTANT']
  calls.page.mockResolvedValue({ setUp: true, types: [type], sheets: [sheet({})] })
  calls.one.mockResolvedValue({ sheet: sheet({}), lines: [line] })
})

describe('Member charges', () => {
  it('another accountant sees the limit and the double entry warnings, and approves after confirming; a refusal is an alert', async () => {
    calls.approve.mockRejectedValue(new Error('The business day is not open. Nothing was posted.'))
    show()
    await userEvent.click(await screen.findByRole('row', { name: /Open CHG-4/ }))
    expect(await screen.findByText('Over the credit limit')).toBeInTheDocument()
    expect(screen.getByText(/also on another sheet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Approve and post…' }))
    expect(calls.approve).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Post' }))
    expect(calls.approve).toHaveBeenCalledWith(4)
    expect(await screen.findByText('The business day is not open. Nothing was posted.')).toBeInTheDocument()
  })

  it('the person who entered it can withdraw it with a reason, not approve it', async () => {
    calls.page.mockResolvedValue({ setUp: true, types: [type], sheets: [sheet({ createdBy: 'ANA' })] })
    calls.close.mockResolvedValue({})
    show()
    await userEvent.click(await screen.findByRole('row', { name: /Open CHG-4/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Withdraw…' }))
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull()
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Entered twice')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }))
    await waitFor(() => expect(calls.close).toHaveBeenCalledWith(4, 'withdraw', 'Entered twice'))
  })

  it('enters one total per member and saves it for approval', async () => {
    roles = ['ROLE_BOOKKEEPER']
    calls.create.mockResolvedValue({ sheet: sheet({}), lines: [line] })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'New charges' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'What for' }), 'Canteen week 1')
    for (let n = 0; n < 2; n++) { // the same member picked twice stays one row
      await userEvent.type(screen.getByRole('combobox', { name: 'Search member' }), 'reyes')
      await userEvent.click(await screen.findByRole('option', { name: /Reyes/i }))
    }
    const save = screen.getByRole('button', { name: 'Save for approval' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByRole('textbox', { name: /^Amount of/ }), '350')
    await userEvent.click(save)
    await waitFor(() => expect(calls.create).toHaveBeenCalledWith(expect.objectContaining({ typeCode: 1, creditAccount: '40101', description: 'Canteen week 1', lines: [{ clientId: 7, amount: 350, note: null }] })))
  })

  it('says what is missing when there is no account type yet', async () => {
    calls.page.mockResolvedValue({ setUp: true, types: [], sheets: [] })
    show()
    expect(await screen.findByText(/An administrator adds an account type/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New charges' })).toBeDisabled()
  })
})

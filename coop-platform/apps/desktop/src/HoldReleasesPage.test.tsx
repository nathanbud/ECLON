import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HoldRelease } from './api'
import HoldReleasesPage from './HoldReleasesPage'
import { AppThemeProvider } from './theme'
import { Notices, noticeMutationCache } from './ui/notices'

const calls = { list: vi.fn(), ask: vi.fn(), approve: vi.fn(), reject: vi.fn(), withdraw: vi.fn() }
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getHoldReleases: (...a: unknown[]) => calls.list(...a),
  askHoldRelease: (...a: unknown[]) => calls.ask(...a),
  approveHoldRelease: (...a: unknown[]) => calls.approve(...a),
  rejectHoldRelease: (...a: unknown[]) => calls.reject(...a),
  withdrawHoldRelease: (...a: unknown[]) => calls.withdraw(...a),
}))

const hold = (id: number, name: string, extra: Partial<HoldRelease>): HoldRelease => ({
  id, clientId: id, name, amount: 1000, accountType: 'Time Deposit', refNo: 7, borrowerId: 50, borrower: 'Cruz, Juan', loanType: 'Salary Loan', loanRefNo: 3, outstanding: 0, state: 'READY',
  requestId: null, reason: null, requestedBy: null, requestedAt: null, decidedBy: null, decidedAt: null, rejectedWhy: null, mine: false, ...extra,
})
const asked = { state: 'PENDING' as const, requestId: 9, reason: 'Loan paid', requestedBy: 'ana', requestedAt: '2027-01-02T09:00:00' }
const page = (rows: HoldRelease[], canApprove = true) => calls.list.mockResolvedValue({ setUp: true, canApprove, rows, more: false })

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } }, mutationCache: noticeMutationCache() })
  render(<QueryClientProvider client={qc}><AppThemeProvider><HoldReleasesPage /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => { Object.values(calls).forEach((c) => c.mockReset()) })

describe('Co-maker holds', () => {
  it('offers the release only for a paid loan, and asks the reason', async () => {
    page([hold(1, 'Reyes, Ana', {}), hold(2, 'Lim, Ben', { state: 'HELD', outstanding: 500 }), hold(3, 'Uy, Cara', { state: 'WRITTEN_OFF' })])
    calls.ask.mockResolvedValue(hold(1, 'Reyes, Ana', { ...asked, mine: true }))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Ask to release, Reyes, Ana' }))
    expect(screen.queryByRole('button', { name: /Lim, Ben|Uy, Cara/ })).toBeNull()
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Ask to release' })).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Loan paid')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask to release' }))
    await waitFor(() => expect(calls.ask).toHaveBeenCalledWith(1, 'Loan paid'))
    expect(await screen.findByText(/Another person with the Approval step approves it\.$/)).toBeInTheDocument()
  })

  it('another person approves after confirming; a refusal is shown as an alert', async () => {
    page([hold(1, 'Reyes, Ana', asked)])
    calls.approve.mockRejectedValue(new Error('The loan still has 500.00 of principal to pay, so the hold stays.'))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve, Reyes, Ana' }))
    expect(calls.approve).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Release' }))
    await waitFor(() => expect(calls.approve).toHaveBeenCalledWith(9))
    expect(await screen.findByRole('alert')).toHaveTextContent('so the hold stays')
  })

  it('the one who asked can only withdraw, and someone without the Approval step decides nothing', async () => {
    page([hold(1, 'Reyes, Ana', { ...asked, mine: true }), hold(2, 'Lim, Ben', asked)], false)
    show()
    expect(await screen.findByRole('button', { name: 'Withdraw, Reyes, Ana' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /^(Approve|Reject)/ })).toBeNull()
  })

  it('shows those released, and says why the list could not load', async () => {
    page([])
    show()
    expect(await screen.findByText('Nothing is on hold for a co-maker.')).toBeInTheDocument()
    page([hold(1, 'Reyes, Ana', { ...asked, state: 'RELEASED', decidedBy: 'ben', decidedAt: '2027-01-03T09:00:00' })])
    await userEvent.click(screen.getByRole('button', { name: 'Released' }))
    expect(await screen.findByText(/Approved by ben/)).toBeInTheDocument()
    expect(calls.list).toHaveBeenLastCalledWith(true, '')
    calls.list.mockRejectedValue(new Error('your account has none'))
    await userEvent.type(screen.getByLabelText('Co-maker or borrower'), 'x')
    expect(await screen.findByText(/your account has none/)).toBeInTheDocument()
  })
})

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SavingsInterestPanel, endedQuarters } from './SavingsInterestPanel'
import type { AccrualVoucher, SavingsInterestSummary } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

const preview = vi.fn<(q: string) => Promise<SavingsInterestSummary>>()
const list = vi.fn<(q: string) => Promise<AccrualVoucher[]>>()
const encode = vi.fn<(q: string) => Promise<AccrualVoucher[]>>()
const approve = vi.fn<(y: number, c: number) => Promise<AccrualVoucher>>()
const post = vi.fn<(y: number, c: number) => Promise<AccrualVoucher>>()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getSavingsInterestPreview: (q: string) => preview(q),
  getSavingsInterestVouchers: (q: string) => list(q),
  encodeSavingsInterest: (q: string) => encode(q),
  approveSavingsInterest: (y: number, c: number) => approve(y, c),
  postSavingsInterest: (y: number, c: number) => post(y, c),
}))

const summary = (over: Partial<SavingsInterestSummary> = {}): SavingsInterestSummary => ({
  quarterEnd: '2026-09-30', from: '2026-07-01', alreadyEncoded: false, accounts: 12, total: 1234.5, heldCount: 1,
  types: [{ typeCode: 1, type: 'Regular Savings', rate: 1.5, accounts: 12, total: 1234.5, expenseAccount: '5101', vouchers: 1 }],
  held: [{ clientId: 77, typeCode: 1, refNo: 3, interest: 4.2, reason: 'Dormant account' }], ...over,
})
const voucher = (over: Partial<AccrualVoucher> = {}): AccrualVoucher => ({
  year: 2026, controlNo: 501, documentNo: '00000501', typeCode: 1, lines: 13, total: 1234.5, encodedBy: 1, approvedBy: null, status: 'WAITING FOR APPROVAL', ...over,
})

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><SavingsInterestPanel /><Notices /></AppThemeProvider></QueryClientProvider>)
}

async function previewFirstQuarter() {
  await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
}

describe('Savings interest panel', () => {
  beforeEach(() => { [preview, list, encode, approve, post].forEach((f) => f.mockReset()) })

  it('offers only quarters that have ended, newest first', () => {
    expect(endedQuarters(new Date(2026, 11, 17))).toEqual(['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30', '2025-06-30', '2025-03-31', '2024-12-31'])
    // the last day of a quarter is not over yet, so that quarter is not offered
    expect(endedQuarters(new Date(2026, 2, 31))[0]).toBe('2025-12-31')
  })

  it('previews a quarter, lists held-back accounts and encodes after confirming', async () => {
    preview.mockResolvedValue(summary())
    list.mockResolvedValue([])
    encode.mockResolvedValue([voucher()])
    show()
    await previewFirstQuarter()
    expect(await screen.findByText(/Regular Savings · 1.5% a year · 12 accounts/)).toBeInTheDocument()
    const held = screen.getByRole('table', { name: 'Accounts held back' })
    expect(within(held).getByText('Dormant account')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Encode vouchers' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('cannot be run again')
    await userEvent.click(within(dialog).getByRole('button', { name: /Encode|Confirm|Yes/ }))
    await waitFor(() => expect(encode).toHaveBeenCalledWith(preview.mock.calls[0][0]))
  })

  it('does not offer to encode a quarter that already has vouchers, and approves and posts them', async () => {
    preview.mockResolvedValue(summary({ alreadyEncoded: true, heldCount: 0, held: [] }))
    list.mockResolvedValue([voucher(), voucher({ controlNo: 502, documentNo: '00000502', status: 'APPROVED', approvedBy: 2 })])
    approve.mockResolvedValue(voucher({ status: 'APPROVED' }))
    post.mockResolvedValue(voucher({ controlNo: 502, status: 'POSTED' }))
    show()
    await previewFirstQuarter()
    expect(await screen.findByText('This quarter already has vouchers')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Encode vouchers' })).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve voucher 00000501' }))
    await waitFor(() => expect(approve).toHaveBeenCalledWith(2026, 501))
    await userEvent.click(screen.getByRole('button', { name: 'Post voucher 00000502' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('cannot be edited')
    await userEvent.click(within(dialog).getByRole('button', { name: /Post|Confirm|Yes/ }))
    await waitFor(() => expect(post).toHaveBeenCalledWith(2026, 502))
  })

  it('shows a refusal as a notice, not inside the panel', async () => {
    preview.mockResolvedValue(summary({ heldCount: 0, held: [] }))
    list.mockResolvedValue([voucher()])
    approve.mockRejectedValue(new Error('You encoded this voucher, so someone else must approve it.'))
    show()
    await previewFirstQuarter()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve voucher 00000501' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('someone else must approve it')
    expect(screen.getByRole('region', { name: 'Savings interest' })).not.toContainElement(alert)
  })

  it('shows a failed preview', async () => {
    preview.mockRejectedValue(new Error('That quarter has not ended yet.'))
    list.mockResolvedValue([])
    show()
    await previewFirstQuarter()
    expect(await screen.findByText('That quarter has not ended yet.')).toBeInTheDocument()
  })
})

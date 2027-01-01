import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimeDeposit } from '../api'
import { TimeDepositsTab } from './TimeDeposits'
import { AppThemeProvider } from '../theme'

const deposits = vi.fn()
const history = vi.fn()
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getTimeDeposits: () => deposits(),
  getTimeDepositHistory: () => history(),
}))
vi.mock('./CoMakerNote', () => ({ CoMakerNote: () => null }))
vi.mock('../TimeDepositCloseDialog', () => ({ default: ({ initialMode, label }: { initialMode: string; label: string }) => <div role="dialog" aria-label="Close certificate">{initialMode} {label}</div> }))
vi.mock('../TimeDepositInterestDialog', () => ({ default: () => null }))
vi.mock('../TimeDepositPlaceDialog', () => ({ default: () => null }))

const td = (o: Partial<TimeDeposit>): TimeDeposit => ({
  typeCode: 1, type: 'Regular Time Deposit', refNo: 11, certificate: 'TD-0011', placed: '2026-10-01', maturity: '2027-01-29', termDays: 120, ratePercent: 6,
  principal: 100000, balance: 100000, accruedInterest: 1000, estimatedInterest: 2000, status: 'ACTIVE', remarks: null, kind: 'SHORT_TERM', held: 0, ...o,
})

function show(teller = false) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><TimeDepositsTab id={{ branchCode: 1, clientId: 7 }} teller={teller} /></AppThemeProvider></QueryClientProvider>)
}

describe('Member Time Deposits tab', () => {
  beforeEach(() => {
    deposits.mockReset(); history.mockReset()
    deposits.mockResolvedValue({
      deposits: [td({}), td({ typeCode: 3, type: 'Short Time Deposit', refNo: 12, certificate: 'TD-0012', placed: '2026-08-01', maturity: '2026-11-29', status: 'MATURED' })],
      totalBalance: 200000, totalAccrued: 2000, asOf: '2026-12-03',
    })
  })

  it('shows each certificate as a card with how far its term has run, and counts the matured ones', async () => {
    show()
    const list = await screen.findByRole('list', { name: 'Time deposits' })
    const running = within(list).getByRole('button', { name: 'Open Regular Time Deposit TD-0011' })
    expect(running).toHaveTextContent('57 days left')
    expect(running).toHaveTextContent('1,000.00 accrued')
    expect(within(list).getByRole('button', { name: 'Open Short Time Deposit TD-0012' })).toHaveTextContent('Matured')
    expect(screen.getByText('Matured, waiting')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pay out' })).toBeNull()
  })

  it('shows what is on hold on a certificate', async () => {
    deposits.mockResolvedValue({ deposits: [td({ held: 5000 })], totalBalance: 100000, totalAccrued: 1000, asOf: '2026-12-03' })
    show()
    expect(await screen.findByRole('button', { name: 'Open Regular Time Deposit TD-0011' })).toHaveTextContent('5,000.00 on hold')
  })

  it('gives the teller the certificate buttons under the card, outside the button that opens it', async () => {
    show(true)
    const list = await screen.findByRole('list', { name: 'Time deposits' })
    const matured = within(list).getAllByRole('listitem')[1]
    const card = within(matured).getByRole('button', { name: 'Open Short Time Deposit TD-0012' })
    const payOut = within(matured).getByRole('button', { name: 'Pay out' })
    expect(card).not.toContainElement(payOut)
    await userEvent.click(payOut)
    expect(screen.getByRole('dialog', { name: 'Close certificate' })).toHaveTextContent('PAYOUT Short Time Deposit TD-0012')
    expect(card).toHaveAttribute('aria-pressed', 'false')
    expect(within(within(list).getAllByRole('listitem')[0]).getByRole('button', { name: 'Pre-terminate' })).toBeInTheDocument()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoanItem } from './api'
import LoansTab from './LoansTab'
import { AppThemeProvider } from './theme'

const loans = vi.fn()
const detail = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoans: (b: number, c: number, paid: boolean) => loans(b, c, paid),
  getLoanDetail: () => detail(),
}))
const openWindow = vi.fn((_l: unknown) => true)
vi.mock('./detachedWindow', () => ({ openLoanWindow: (l: unknown) => openWindow(l) }))
vi.mock('./LoanProfileDialog', () => ({ default: ({ refNo }: { refNo: number }) => <div role="dialog" aria-label="Loan profile">Profile of #{refNo}</div> }))

const loan = (o: Partial<LoanItem>): LoanItem => ({
  typeCode: 21, type: 'Salary Loan with a long cooperative name', refNo: 105, status: 11, statusName: 'Current', amount: 50000, date: '2026-01-15', terms: 12,
  termUnit: 'Months', paymentMode: 'Semi-monthly', interestRate: 12, amortization: 'Diminishing', firstDue: '2026-02-15', maturity: '2027-01-15', purpose: null,
  collateral: null, collateralAmount: null, restructured: false, renewals: 0, outstanding: 20000, principalPaid: 30000, interestPaid: 2000,
  pastDuePrincipal: 0, daysPastDue: 0, nextDueDate: '2026-12-15', nextDuePrincipal: 2000, nextDueInterest: 200, lastPayment: '2026-11-30', ...o,
})

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoansTab branchCode={1} clientId={7} /></AppThemeProvider></QueryClientProvider>)
}

describe('Member Loans tab', () => {
  beforeEach(() => {
    loans.mockReset(); detail.mockReset()
    loans.mockResolvedValue({ loans: [loan({}), loan({ typeCode: 22, type: 'Emergency', refNo: 9, pastDuePrincipal: 1500, daysPastDue: 20 })], totalOutstanding: 40000, totalPastDue: 1500, asOf: '2026-12-03' })
    detail.mockResolvedValue({ loan: loan({}), remarks: null, coMakers: [], schedule: [], entries: [], entriesTruncated: false })
  })

  it('shows each loan as a card with its full name, how much is repaid, what is owed and what is late', async () => {
    show()
    const list = await screen.findByRole('list', { name: 'Loans' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    const salary = within(list).getByRole('button', { name: 'Open Salary Loan with a long cooperative name #105' })
    expect(salary).toHaveTextContent('30,000.00 of 50,000.00 repaid')
    expect(within(salary).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60')
    expect(within(list).getByRole('button', { name: 'Open Emergency #9' })).toHaveTextContent('1,500.00 past due · 20 d')
    expect(screen.getByText('Outstanding principal')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Profile' })).toBeNull()
  })

  it('opens a loan from the keyboard and its Loan profile from the detail', async () => {
    show()
    const card = await screen.findByRole('button', { name: 'Open Emergency #9' })
    card.focus()
    await userEvent.keyboard('{Enter}')
    expect(card).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(await screen.findByRole('button', { name: 'Loan profile' }))
    expect(screen.getByRole('dialog', { name: 'Loan profile' })).toHaveTextContent('Profile of #9')
  })

  it('opens the loan in a window of its own from its detail', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Open Emergency #9' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Open in new window' }))
    expect(openWindow).toHaveBeenCalledWith({ branchCode: 1, clientId: 7, typeCode: 21, refNo: 105 })
  })
})

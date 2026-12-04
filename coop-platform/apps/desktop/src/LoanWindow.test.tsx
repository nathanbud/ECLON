import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoanItem } from './api'
import LoanWindow from './LoanWindow'
import { AppThemeProvider } from './theme'

const detail = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanDetail: (b: number, c: number, t: number, r: number) => detail(b, c, t, r),
}))
vi.mock('./LoanProfileDialog', () => ({ default: ({ refNo }: { refNo: number }) => <div role="dialog" aria-label="Loan profile">Profile of #{refNo}</div>, WorksheetActions: () => null }))

const loan: LoanItem = {
  typeCode: 21, type: 'Salary Loan', refNo: 105, status: 11, statusName: 'Current', amount: 50000, date: '2026-01-15', terms: 12, termUnit: 'Months',
  paymentMode: 'Semi-monthly', interestRate: 12, amortization: 'Diminishing', firstDue: '2026-02-15', maturity: '2027-01-15', purpose: 'Tuition', collateral: null,
  collateralAmount: null, restructured: false, renewals: 0, outstanding: 20000, principalPaid: 30000, interestPaid: 2000, pastDuePrincipal: 1500, daysPastDue: 20,
  nextDueDate: '2026-12-15', nextDuePrincipal: 2000, nextDueInterest: 200, lastPayment: '2026-11-30',
}

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanWindow /></AppThemeProvider></QueryClientProvider>)
}

describe('Loan window', () => {
  beforeEach(() => {
    detail.mockReset()
    detail.mockResolvedValue({ loan, remarks: null, coMakers: [], schedule: [{ dueDate: '2026-12-15', principalDue: 2000, interestDue: 200, principalBalance: 18000, state: 'UPCOMING', principalPaid: 0 }], entries: [], entriesTruncated: false })
  })
  afterEach(() => { window.location.hash = '' })

  it('shows the loan named in its address whole: figures, facts and schedule, and opens the Loan profile', async () => {
    window.location.hash = '#/loan?b=1&c=7&t=21&r=105'
    show()
    expect(await screen.findByRole('heading', { level: 1, name: 'Salary Loan' })).toBeInTheDocument()
    expect(detail).toHaveBeenCalledWith(1, 7, 21, 105)
    expect(screen.getByRole('status')).toHaveTextContent('the oldest unpaid instalment is 20 days late')
    expect(within(screen.getByRole('region', { name: 'Purpose and security' })).getByText('Tuition')).toBeInTheDocument()
    expect(screen.getByText('Principal repaid · 60%')).toBeInTheDocument()
    const schedule = await screen.findByRole('table', { name: 'Repayment schedule' })
    expect(within(schedule).getByText('Next')).toBeInTheDocument()
    expect(within(schedule).getByRole('row', { current: 'step' })).toHaveTextContent('2,200.00')
    expect(within(schedule).getByText('Total')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Ledger (0)' }))
    expect(screen.getByRole('table', { name: 'Loan ledger' })).toHaveTextContent('Nothing has been posted to this loan yet.')
    expect(screen.queryByRole('button', { name: 'Open in new window' })).toBeNull()
    const bar = screen.getByRole('navigation', { name: 'Title bar' })
    await userEvent.click(within(bar).getByRole('button', { name: 'Loan menu (Alt+L)' }))
    expect(await screen.findByRole('menu')).toHaveTextContent('Salary Loan #105')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Loan profile' }))
    expect(screen.getByRole('dialog', { name: 'Loan profile' })).toHaveTextContent('Profile of #105')
  })

  it('says so when it was opened without a loan', () => {
    window.location.hash = '#/loan?b=1'
    show()
    expect(screen.getByRole('alert')).toHaveTextContent('opened without a loan')
    expect(detail).not.toHaveBeenCalled()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoanDetail, LoanItem, LoanLedgerEntry } from '../api'
import LoansTab from '../LoansTab'
import { AppThemeProvider } from '../theme'
import { loanToolFor } from './tools'
import { paymentsOf } from './LoanTools'
import { LoanToolsMenu } from './LoanToolsMenu'
import { useOpenLoan } from './openLoan'

const loans = vi.fn()
const detail = vi.fn()
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getLoans: (b: number, c: number, paid: boolean) => loans(b, c, paid),
  getLoanDetail: () => detail(),
  getMember: () => Promise.resolve({ id: { branchCode: 1, clientId: 7 }, firstName: 'Ana', middleName: null, lastName: 'Cruz', suffix: null, accountName: null,
    houseNo: '12', subdivision: null, street: 'Mabini St.', barangay: 'San Roque', city: 'Tarlac City', province: 'Tarlac' }),
  getBranding: () => Promise.resolve({ coopName: 'Sample Coop', tagline: null, hasLogo: false, version: '1' }),
}))
vi.mock('../session', () => ({ useMe: () => ({ username: 'ben', name: 'Ben Uy', roles: [], admin: false, branchCode: 1 }) }))
vi.mock('../LoanProfileDialog', () => ({ default: () => null, WorksheetActions: () => <p>Worksheet controls</p> }))
vi.mock('../detachedWindow', () => ({ openLoanWindow: () => true }))

const entry = (o: Partial<LoanLedgerEntry>): LoanLedgerEntry => ({ date: '2026-02-15', event: 11, eventName: 'Principal', transactionCode: 10, transaction: 'Cash Receipt', documentNo: 'OR-1', debit: 0, credit: 0, principalBalance: null, controlNo: 5, ...o })
const loan: LoanItem = {
  typeCode: 21, type: 'Salary Loan', refNo: 105, status: 11, statusName: 'Current', amount: 12000, date: '2026-01-15', terms: 6, termUnit: 'Months', paymentMode: 'Monthly',
  interestRate: 12, amortization: 'Diminishing', firstDue: '2026-02-15', maturity: '2026-07-15', purpose: null, collateral: null, collateralAmount: null, restructured: false,
  renewals: 0, outstanding: 8000, principalPaid: 4000, interestPaid: 200, pastDuePrincipal: 2000, daysPastDue: 40, nextDueDate: '2026-12-15', nextDuePrincipal: 2000,
  nextDueInterest: 80, lastPayment: '2026-03-15',
}
const row = (dueDate: string, state: 'PAID' | 'PAST_DUE' | 'UPCOMING', principalPaid = 0) => ({ dueDate, principalDue: 2000, interestDue: 100, principalBalance: 0, state, principalPaid })
const data: LoanDetail = {
  loan, remarks: null, coMakers: [{ clientId: 9, name: 'Carla Reyes', address: 'Capas, Tarlac' }],
  schedule: [row('2026-02-15', 'PAID', 2000), row('2026-03-15', 'PAID', 2000), row('2026-10-25', 'PAST_DUE'), row('2026-12-15', 'UPCOMING')],
  entries: [entry({ event: 11, eventName: 'Release', debit: 12000, transaction: 'Cash Voucher', documentNo: 'CV-1', date: '2026-01-15', principalBalance: 12000 }),
    entry({ credit: 2000, principalBalance: 10000 }), entry({ event: 23, eventName: 'Interest', credit: 120 }),
    entry({ date: '2026-03-15', documentNo: 'OR-2', controlNo: 6, credit: 2000, principalBalance: 8000 })],
  entriesTruncated: false,
}

/** The Loan menu as the profile's title bar has it: working on the loan open on the Loans tab. */
function TitleBarMenu() {
  const open = useOpenLoan()
  return open.loansTab ? <LoanToolsMenu loan={open.loan?.label ?? null} onRun={(id) => open.loan?.run(id)} /> : null
}
function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><TitleBarMenu /><LoansTab branchCode={1} clientId={7} /></AppThemeProvider></QueryClientProvider>)
}
async function openLoan() {
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Open Salary Loan #105' }))
  await screen.findByRole('tab', { name: 'Ledger' })
}
async function fromMenu(item: RegExp) {
  await userEvent.click(screen.getByRole('button', { name: 'Loan menu (Alt+L)' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: item }))
}

describe('Loan tools', () => {
  beforeEach(() => {
    loans.mockReset(); detail.mockReset()
    loans.mockResolvedValue({ loans: [loan], totalOutstanding: 8000, totalPastDue: 2000, asOf: '2026-12-04' })
    detail.mockResolvedValue(data)
  })

  it('shows the Loan menu only while the Loans tab is on screen', async () => {
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><AppThemeProvider><TitleBarMenu /></AppThemeProvider></QueryClientProvider>)
    expect(screen.queryByRole('button', { name: 'Loan menu (Alt+L)' })).toBeNull()
    unmount()
    show()
    expect(await screen.findByRole('button', { name: 'Loan menu (Alt+L)' })).toBeInTheDocument()
  })

  it('reads Alt keys by key position, keeps Shift apart, and ignores Ctrl', () => {
    const k = (code: string, o: Partial<KeyboardEvent> = {}) => loanToolFor({ code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, ...o })
    expect(k('KeyD')).toBe('daysLate')
    expect(k('KeyD', { shiftKey: true })).toBe('paymentsLate')
    expect(k('Digit3')).toBeNull()
    expect(k('KeyP', { ctrlKey: true })).toBeNull()
    expect(k('KeyQ')).toBeNull()
  })

  it('groups a loan’s credits into payments, newest first', () => {
    const p = paymentsOf(data.entries)
    expect(p).toHaveLength(2)
    expect(p[0]).toMatchObject({ documentNo: 'OR-2', principal: 2000, total: 2000 })
    expect(p[1]).toMatchObject({ documentNo: 'OR-1', principal: 2000, interest: 120, total: 2120 })
  })

  it('waits, greyed, in the title bar until a loan is open, then lists every tool with its key for that loan', async () => {
    show()
    await userEvent.keyboard('{Alt>}l{/Alt}')
    let menu = await screen.findByRole('menu')
    expect(menu).toHaveTextContent('Open a loan on Accounts > Loans to use these.')
    expect(within(menu).getAllByRole('menuitem')[0]).toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(await screen.findByRole('button', { name: 'Open Salary Loan #105' }))
    await userEvent.keyboard('{Alt>}l{/Alt}')
    menu = await screen.findByRole('menu')
    expect(menu).toHaveTextContent('Salary Loan #105')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(11)
    expect(within(menu).getByRole('menuitem', { name: /Loan payment history/ })).toHaveTextContent('Alt+Y')
    expect(screen.queryByRole('tab', { name: 'Tools' })).toBeNull()
  })

  it('runs a tool from the menu on the open loan', async () => {
    await openLoan()
    await fromMenu(/Transaction receipt/)
    expect(await screen.findByRole('dialog', { name: 'Transaction receipt' })).toHaveTextContent('OR-2')
  })

  it('shows the payment history from its key', async () => {
    await openLoan()
    await userEvent.keyboard('{Alt>}y{/Alt}')
    const dialog = await screen.findByRole('dialog', { name: 'Loan payment history' })
    expect(within(dialog).getByRole('table', { name: 'Loan payments' })).toHaveTextContent('Total (2 payments)')
    expect(within(dialog).getByRole('table', { name: 'Loan payments' })).toHaveTextContent('4,120.00')
  })

  it('counts the days and payments delayed', async () => {
    await openLoan()
    await userEvent.keyboard('{Alt>}{Shift>}d{/Shift}{/Alt}')
    const dialog = await screen.findByRole('dialog', { name: 'Number of payments delayed' })
    expect(within(dialog).getByRole('group', { name: 'Payments delayed' })).toHaveTextContent('1of 4 instalments · 2,000.00 principal unpaid')
    expect(within(dialog).getByRole('group', { name: 'Days delayed' })).toHaveTextContent('40')
  })

  it('drafts a past-due notice to the member, says the wording needs approval, and can print it', async () => {
    await openLoan()
    await fromMenu(/Notices and letters/)
    const dialog = await screen.findByRole('dialog', { name: 'Notices and letters' })
    expect(within(dialog).getByRole('status')).toHaveTextContent('Draft wording')
    const letter = within(dialog).getByRole('document', { name: 'Letter' })
    expect(await within(letter).findByText('Ana Cruz')).toBeInTheDocument()
    expect(letter).toHaveTextContent('2,000.00 in principal past due')
    expect(within(dialog).getByRole('button', { name: 'Print' })).toBeEnabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Notice to co-maker' }))
    expect(letter).toHaveTextContent('Carla Reyes')
  })

  it('will not print a past-due letter for a loan with nothing past due', async () => {
    detail.mockResolvedValue({ ...data, loan: { ...loan, pastDuePrincipal: 0, daysPastDue: 0 } })
    await openLoan()
    await userEvent.keyboard('{Alt>}n{/Alt}')
    const dialog = await screen.findByRole('dialog', { name: 'Notices and letters' })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('nothing past due')
    expect(within(dialog).getByRole('button', { name: 'Print' })).toBeDisabled()
  })

  it('reports this loan’s transactions between two dates with totals', async () => {
    await openLoan()
    await userEvent.keyboard('{Alt>}t{/Alt}')
    const dialog = await screen.findByRole('dialog', { name: 'Transaction report' })
    const sheet = within(dialog).getByRole('document', { name: 'Transaction report' })
    expect(sheet).toHaveTextContent('Total (4 entries)')
    expect(sheet).toHaveTextContent('12,000.00')
  })

  it('Alt+2 shows the ledger and Alt+1 the schedule', async () => {
    await openLoan()
    await userEvent.keyboard('{Alt>}2{/Alt}')
    expect(screen.getByRole('table', { name: 'Loan ledger' })).toBeInTheDocument()
    await userEvent.keyboard('{Alt>}1{/Alt}')
    expect(screen.getByRole('table', { name: 'Repayment schedule' })).toBeInTheDocument()
  })
})

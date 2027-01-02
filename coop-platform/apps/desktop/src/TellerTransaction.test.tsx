import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AppThemeProvider } from './theme'
import TellerTransaction, { type TellerOnly } from './TellerTransaction'

let rights: Record<number, boolean> | null = null
let extra: object = {}
let owes = 0
const payReceivable = vi.fn()
let check: () => Promise<unknown> = async () => ({ pastDuePrincipal: 1000, daysPastDue: 12, interestDue: 152.4, suggestedPenalty: 25, payoff: 18652.4 })
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getFoSetup: async () => rights === null ? Promise.reject(new Error('not loaded')) : ({
    ...{ user: 'teller', canAccess: true, defaultDept: 1 }, ...extra, tabs: [{ key: 'receipt', label: 'Receipt', types: [10, 21, 23].map((id) => ({ id, desc: id === 10 ? 'Cash Receipt' : id === 21 ? 'Cash Voucher' : 'Withdrawal', canFind: true, canNew: !!rights![id] })) }],
  }),
  getSavings: async () => ({ totalBalance: 3000, accounts: [
    { typeCode: 1, refNo: 10, refNoText: '0010736-300.00', type: 'SD - Regular', status: 15, statusName: 'Active', balance: 2520.23, available: 2520.23, held: 0, uncleared: 0 },
    { typeCode: 4, refNo: 11, refNoText: '0010736-301.00', type: 'SD - Kaya', status: 15, statusName: 'Active', balance: 500, available: 500, held: 0, uncleared: 0 },
  ] }),
  getShares: async () => ({ totalBalance: 20257.31, accounts: [{ typeCode: 1, refNo: 5, refNoText: null, type: 'Paid up Share Cap', status: 15, balance: 20257.31 }] }),
  getLoans: async () => ({ loans: [{ typeCode: 2, refNo: 77, type: 'Regular Loan', status: 15, outstanding: 18500, pastDuePrincipal: 1000, daysPastDue: 12, nextDueDate: '2026-12-15', nextDuePrincipal: 1000, nextDueInterest: 185 }] }),
  checkLoanPayment: async () => check(),
  getReceivables: async () => ({ totalOwed: owes, accounts: owes ? [{ typeCode: 1, type: 'Canteen', refNo: 3, opened: '2026-12-01', status: 11, balance: owes, limit: null, oldestUnpaid: '2026-12-01', lastActivity: '2026-12-01' }] : [] }),
  postReceivablePayment: (...a: unknown[]) => payReceivable(...a),
}))

function show(only: TellerOnly, onShowAll = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><TellerTransaction id={{ branchCode: 1, clientId: 9735 }} preset={null} only={only} onShowAll={onShowAll} /></AppThemeProvider></QueryClientProvider>)
  return onShowAll
}

const offered = async () => {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Account' }))
  const names = within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent ?? '')
  await userEvent.keyboard('{Escape}')
  return names
}

describe('teller transaction accounts', () => {
  it('offers every kind of account when nothing is chosen', async () => {
    show(null)
    const names = await offered()
    expect(names).toHaveLength(4)
    expect(names.some((n) => n.startsWith('Regular Loan'))).toBe(true)
  })

  it('offers only savings accounts once Savings is chosen, and says so', async () => {
    const showAll = show('savings')
    const names = await offered()
    expect(names.map((n) => n.split(' ').slice(0, 3).join(' '))).toEqual(['SD - Regular', 'SD - Kaya'])
    expect(screen.getByText('Savings accounts')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }))
    expect(showAll).toHaveBeenCalled()
  })

  it('takes a payment on the canteen, and not more than is owed', async () => {
    owes = 850
    payReceivable.mockRejectedValue(new Error('Not posted.'))
    try {
      show('receivable')
      expect(await offered()).toEqual([expect.stringMatching(/^Canteen.*850\.00/)])
      const amount = screen.getByLabelText(/Amount/)
      await userEvent.type(amount, '900')
      expect(screen.getByText('More than the ₱850.00 owed.')).toBeInTheDocument()
      await userEvent.clear(amount)
      await userEvent.type(amount, '350')
      await userEvent.click(screen.getByRole('button', { name: /^Post payment of/ }))
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Post payment' }))
      expect(payReceivable).toHaveBeenCalledWith(expect.objectContaining({ clientId: 9735, typeCode: 1, refNo: 3, amount: 350, confirmDuplicate: false }), expect.any(String))
    } finally { owes = 0 }
  })

  it('offers only loans once Loan is chosen, with payment as the only action', async () => {
    show('loan')
    const names = await offered()
    expect(names).toHaveLength(1)
    expect(names[0]).toMatch(/^Regular Loan #77/)
    expect(screen.getByRole('button', { name: 'Payment' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Withdraw' })).not.toBeInTheDocument()
  })

  it('points to the Time Deposits section instead of a form for time deposits', async () => {
    show('td')
    expect(await screen.findByText(/in the Time Deposits section below/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Account' })).not.toBeInTheDocument()
  })
})

describe('a posting the teller may not create', () => {
  it('holds back Post when the account has no cash drawer or no department, pointing to the notice at the top', async () => {
    rights = { 10: true, 21: true, 23: true }
    extra = { drawerProblem: 'Your account has no cash drawer: it has no teller or cashier number.' }
    show('savings')
    await userEvent.type(await screen.findByRole('textbox', { name: 'Amount' }), '500')
    expect(screen.getByRole('button', { name: /Post deposit/ })).toHaveAccessibleDescription('Your account has no cash drawer. See the notice at the top of the window to request it.')
    expect(screen.getByRole('button', { name: /Post deposit/ })).toBeDisabled()
    extra = {}
    rights = null
  })

  it('holds back Post with the reason, leaving the warning to the notice at the top of the window', async () => {
    rights = { 21: true, 23: true }
    show('loan')
    await userEvent.click(await screen.findByRole('button', { name: 'Due today, ₱1,000.00' })) // a loan offers what is due (no check without the right: the loan list's figures)
    const post = screen.getByRole('button', { name: /Post payment/ })
    expect(post).toBeDisabled()
    expect(post).toHaveAccessibleDescription('You may not create a Cash Receipt (transaction type 10). See the notice at the top of the window to request it.')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument() // said once, at the top
    rights = null
  })
})

describe('the remark example', () => {
  it('follows the account and what is done with it', async () => {
    show('savings')
    const remarks = await screen.findByRole('textbox', { name: 'Remarks (optional)' })
    expect(remarks).toHaveAttribute('placeholder', 'e.g. monthly savings deposit')
    await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
    expect(remarks).toHaveAttribute('placeholder', 'e.g. withdrawal for tuition fees')
  })

  it('suggests an amortization for a loan payment', async () => {
    show('loan')
    expect(await screen.findByRole('textbox', { name: 'Remarks (optional)' })).toHaveAttribute('placeholder', 'e.g. amortization for this month')
  })
})

describe('a loan payment', () => {
  it('shows what is due beside the amount and offers it, the next installment and the pay-off', async () => {
    rights = { 10: true, 21: true, 23: true }
    show('loan')
    expect(await screen.findByText('₱1,177.40')).toBeInTheDocument() // 1,000 past due + 152.40 interest + 25 penalty
    expect(screen.getByText(/Past due ₱1,000.00 \(12 days\) · Interest to today ₱152.40 · Penalty ₱25.00 · Pay-off ₱18,677.40/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Due today, ₱1,177.40' }))
    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('1,177.40')
    expect(screen.getByRole('button', { name: 'Next installment, ₱1,185.00' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay off, ₱18,677.40' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '₱500' })).not.toBeInTheDocument()
  })

  it('says when the amount leaves part of what is due unpaid', async () => {
    rights = { 10: true, 21: true, 23: true }
    show('loan')
    await screen.findByText('₱1,177.40')
    await userEvent.type(screen.getByRole('textbox', { name: 'Amount' }), '500')
    expect(screen.getByText('₱677.40 less than what is due today; the rest stays past due.')).toBeInTheDocument()
  })

  it('falls back to the loan list when the check cannot be asked, and says the interest comes later', async () => {
    rights = { 10: true, 21: true, 23: true }
    check = async () => { throw new Error('refused') }
    show('loan')
    expect(await screen.findByText(/interest to today and any penalty are worked out when posting/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Due today, ₱1,000.00' })).toBeInTheDocument()
  })
})


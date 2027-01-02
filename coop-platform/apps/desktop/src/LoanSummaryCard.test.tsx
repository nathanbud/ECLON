import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanApplicationDialog from './LoanApplicationDialog'
import { AppThemeProvider } from './theme'

const schedule = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanAppPermissions: () => Promise.resolve({ canAdd: true, canVerify: false, canApprove: false, canDeduct: true }),
  getLoanTypes: () => Promise.resolve([]),
  getFormInterest: (_b: number, _c: number, body: { amount: number; terms: number }) => schedule(body),
  getLoanAppTemplate: () => Promise.resolve({
    typeCode: 21, typeName: 'Salary loan', terms: 12, termUnit: 4, paymentMode: 1, interestRate: 12, hasVouchersPayable: true, nextRefNo: 1, deductions: [], purposes: [], collateralTypes: [], payoffs: [],
    setup: { termUnit: 'Months', principalPayment: 'Monthly', interestPayment: 'Monthly', basedOn: null, diminish: null, penaltyRate: null, yearDays: 360, collateralRequired: false, unsupported: null },
  }),
}))

async function start() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><LoanApplicationDialog embedded part="profile" branchCode={1} clientId={5} typeCode={21} onClose={() => {}} onNext={() => {}} /></AppThemeProvider></QueryClientProvider>)
  return within(await screen.findByRole('region', { name: 'Loan summary' }))
}

describe('Loan summary beside the application form', () => {
  beforeEach(() => { schedule.mockReset() }) // in braces: a returned mock would be run as the clean-up

  it('asks for the principal first, then shows the schedule the server worked out, asked once typing pauses', async () => {
    schedule.mockResolvedValue({ totalInterest: 650, totalToPay: 10650, firstPayment: 933.33, payments: 12, firstDue: '2027-02-02', maturity: '2028-01-02' })
    const card = await start()
    expect(card.getByText('Type the principal and the term to see the payments.')).toBeInTheDocument()
    expect(schedule).not.toHaveBeenCalled()
    await userEvent.type(screen.getByRole('textbox', { name: /Principal/ }), '10000')
    expect(await card.findByText('933.33')).toBeInTheDocument()
    expect(card.getByText('10,650.00')).toBeInTheDocument()
    expect(card.getByText('2028-01-02')).toBeInTheDocument()
    expect(schedule).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 10000, terms: 12 }))
  })

  it('says why when the server cannot work it out, and shows no figures for a term that is too long', async () => {
    schedule.mockRejectedValue(new Error('The term is too long.'))
    const card = await start()
    await userEvent.type(screen.getByRole('textbox', { name: /Principal/ }), '10000')
    expect(await card.findByText('The term is too long.')).toBeInTheDocument()
    const term = screen.getByRole('spinbutton', { name: /Term/ })
    await userEvent.clear(term)
    await userEvent.type(term, '13')
    await waitFor(() => expect(card.getByText('Type the principal and the term to see the payments.')).toBeInTheDocument())
  })
})

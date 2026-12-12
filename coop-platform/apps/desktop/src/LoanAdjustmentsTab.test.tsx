import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoanAdjustment, Me } from './api'
import LoanAdjustmentsTab from './LoanAdjustmentsTab'
import { AppThemeProvider } from './theme'
import { Notices, noticeMutationCache } from './ui/notices'

const me = vi.hoisted(() => ({ username: 'ana' }))
vi.mock('./session', () => ({ useMe: () => ({ username: me.username, name: me.username, roles: ['ROLE_ACCOUNTANT'], admin: false, branchCode: 1 }) as unknown as Me }))

const adjustment = (o: Partial<LoanAdjustment> = {}): LoanAdjustment => ({
  id: 7, branchCode: 1, reference: 'LA-2026-0007', kind: 'REALLOCATE', kindWords: 'Correct a payment’s split', clientId: 94790, clientName: 'Reyes, Ana',
  typeCode: 49, loanType: 'Salary Loan', refNo: 510, amount: 100, reason: 'OR 10234 split as interest; it was principal', authority: null, status: 'FOR_REVIEW',
  createdBy: 'ben', createdAt: '2026-12-06T09:00:00', approvedBy: null, postedBy: null, documentNo: null, reverses: null, reversed: false, ...o,
})
const lines = [
  { lineNo: 1, account: '41148', accountTitle: 'Interest income', clientId: 94790, clientName: 'Reyes, Ana', typeCode: 49, loanType: 'Salary Loan', refNo: 510, part: 'Interest', debit: 100, credit: 0 },
  { lineNo: 2, account: '10110152', accountTitle: 'Salary loan - current', clientId: 94790, clientName: 'Reyes, Ana', typeCode: 49, loanType: 'Salary Loan', refNo: 510, part: 'Principal (current)', debit: 0, credit: 100 },
]

const api = vi.hoisted(() => ({
  listLoanAdjustments: vi.fn(), getLoanAdjustment: vi.fn(), getAdjustableLoans: vi.fn(), previewLoanAdjustment: vi.fn(), createLoanAdjustment: vi.fn(),
  loanAdjustmentStep: vi.fn(), cancelLoanAdjustment: vi.fn(), reverseLoanAdjustment: vi.fn(),
}))
vi.mock('./DocumentsPanel', () => ({ default: ({ entityType, entityId }: { entityType: string; entityId: string }) => <p>Documents of {entityType} {entityId}</p> }))
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), ...api }))

function show() {
  const qc = new QueryClient({ mutationCache: noticeMutationCache(), defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><LoanAdjustmentsTab branchCode={1} /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  me.username = 'ana'
  api.listLoanAdjustments.mockResolvedValue([adjustment()])
  api.getLoanAdjustment.mockResolvedValue({ summary: adjustment(), lines, problems: [], cancelReason: null })
  api.getAdjustableLoans.mockResolvedValue({ clientId: 94790, clientName: 'Reyes, Ana', loans: [
    { typeCode: 49, type: 'Salary Loan', refNo: 510, status: 11, statusWords: 'current', released: 50000, outstanding: 20000, interestPaid: 3000, penaltyPaid: 0 },
  ] })
  api.previewLoanAdjustment.mockResolvedValue({ lines, problems: [], ready: true })
  api.createLoanAdjustment.mockResolvedValue(adjustment({ status: 'DRAFT', createdBy: 'ana' }))
  api.loanAdjustmentStep.mockResolvedValue(adjustment({ status: 'APPROVED', approvedBy: 'ana' }))
})

describe('Loan adjustments', () => {
  it('builds the lines from what the person chooses and saves a draft', async () => {
    show()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText(/Loan: member number/), '94790')
    await user.click(await screen.findByRole('combobox', { name: /Loan: loan/ }))
    await user.click(await screen.findByRole('option', { name: /Salary Loan #510/ }))
    await user.type(screen.getByLabelText('Amount'), '100')
    await user.type(screen.getByLabelText('Why'), 'OR 10234 split as interest; it was principal')
    const table = await screen.findByRole('table', { name: 'Ledger lines' })
    expect(await within(table).findByText('Interest income')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Save loan adjustment' })
    await waitFor(() => expect(save).toBeEnabled())
    await user.click(save)
    await waitFor(() => expect(api.createLoanAdjustment).toHaveBeenCalled())
    expect(api.createLoanAdjustment.mock.calls[0][0]).toMatchObject({ kind: 'REALLOCATE', clientId: 94790, typeCode: 49, refNo: 510, fromPart: 'INTEREST', toPart: 'PRINCIPAL', amount: 100 })
  }, 40_000) // types many fields: slow when the whole suite runs at once

  it('shows what stops it, and Save waits', async () => {
    api.previewLoanAdjustment.mockResolvedValue({ lines: [], problems: ['Loan 49/510 of member 94790 had 3000 interest paid; the adjustment undoes more than that.'], ready: false })
    show()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText(/Loan: member number/), '94790')
    await user.click(await screen.findByRole('combobox', { name: /Loan: loan/ }))
    await user.click(await screen.findByRole('option', { name: /Salary Loan #510/ }))
    expect(await screen.findByText(/undoes more than that/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save loan adjustment' })).toBeDisabled()
  })

  it('lets another person approve, but not the maker', async () => {
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('row', { name: 'Open LA-2026-0007' }))
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(api.loanAdjustmentStep).toHaveBeenCalledWith(7, 'approve'))
  })

  it('offers no Approve to the person who made it', async () => {
    me.username = 'ben'
    show()
    await userEvent.click(await screen.findByRole('row', { name: 'Open LA-2026-0007' }))
    expect(await screen.findByText('Salary loan - current')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })

  it('keeps the supporting documents with the adjustment', async () => {
    show()
    await userEvent.click(await screen.findByRole('row', { name: 'Open LA-2026-0007' }))
    expect(await screen.findByText('Documents of LOAN_ADJUSTMENT LA-2026-0007')).toBeInTheDocument()
  })

  it('shows a refusal as a pop-up', async () => {
    api.loanAdjustmentStep.mockRejectedValue(new Error('The person who approves a loan adjustment cannot be the person who made it. Nothing was changed.'))
    show()
    await userEvent.click(await screen.findByRole('row', { name: 'Open LA-2026-0007' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('cannot be the person who made it')
  })
})

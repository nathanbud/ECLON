import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanApplicationWindow from './LoanApplicationWindow'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

const detail = vi.fn()
const disclosure = vi.fn()
const approve = vi.fn()
const printPdf = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanApplication: () => detail(),
  getLoanRelease: () => Promise.reject(new Error('no voucher right')),
  getDisclosurePdf: (id: number) => disclosure(id),
  approveLoanApplication: (id: number, r?: string) => approve(id, r),
  getLoanAppPermissions: () => Promise.resolve({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true, canRelease: false }),
}))
vi.mock('./ui/printPdf', () => ({ printPdf: (f: Blob, n: string) => printPdf(f, n) }))
vi.mock('./detachedWindow', async (orig) => ({ ...(await orig<typeof import('./detachedWindow')>()), resizeThisWindow: vi.fn(), closeThisWindow: vi.fn(), announceLoanApplicationSaved: vi.fn() }))
vi.mock('./LoanApplicantCard', () => ({ default: () => null }))

const app = (waitingForDeductions: boolean, status = 1, board = false, problems: string[] = []) => ({
  item: { id: 7, documentNo: 'D7', clientId: 5, clientName: 'Member 5', typeCode: 21, typeName: 'Salary loan', refNo: 9, amount: 5000, terms: 12, status, statusName: 'New',
    encodedByName: 'Ana', date: '2026-11-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions, approvedOn: null, releaseStatus: null, releasedOn: null },
  lines: [], totalDeductions: 300, netProceeds: 4700, problems, coMakerHolds: [], boardApproval: board, dosri: board ? 'Directors' : null, reviews: [], reviewsAvailable: true, securities: [], lienNeeded: false, securitiesAvailable: true,
})

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanApplicationWindow /><Notices /></AppThemeProvider></QueryClientProvider>)
}

describe('Loan window, approval within the CDA limits', () => {
  beforeEach(() => {
    window.location.hash = '#/loan-app?a=7&b=1&c=5'
    detail.mockReset(); approve.mockReset()
  })

  it("asks for the board resolution before a director's loan is approved", async () => {
    detail.mockResolvedValue(app(false, 2, true))
    approve.mockResolvedValue({ applicationId: 7, year: 2026, voucherControlNo: 1, voucherDocumentNo: 'V1' })
    show()
    const button = await screen.findByRole('button', { name: 'Approve' })
    expect(button).toBeDisabled()
    expect(screen.getByRole('textbox', { name: /Board resolution approving it/ })).toHaveAccessibleDescription(/tagged Directors/)
    await userEvent.type(screen.getByRole('textbox', { name: /Board resolution approving it/ }), 'BR 2026-14')
    await userEvent.click(button)
    expect(approve).toHaveBeenCalledWith(7, 'BR 2026-14')
  })

  it('asks for no resolution for other members', async () => {
    detail.mockResolvedValue(app(false, 2))
    show()
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeEnabled()
    expect(screen.queryByRole('textbox', { name: /Board resolution/ })).toBeNull()
  })

  it('shows a limit the loan passes and does not let it be approved', async () => {
    detail.mockResolvedValue(app(false, 2, false, ['The effective rate of this loan, interest and charges together, is 3.4% a month, above the 3% a month the cooperative allows.']))
    show()
    expect(await screen.findByText(/above the 3% a month/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
  })
})

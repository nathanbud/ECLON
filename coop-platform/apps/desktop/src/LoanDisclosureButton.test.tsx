import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanApplicationWindow from './LoanApplicationWindow'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

const detail = vi.fn()
const disclosure = vi.fn()
const printPdf = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanApplication: () => detail(),
  getLoanRelease: () => Promise.reject(new Error('no voucher right')),
  getDisclosurePdf: (id: number) => disclosure(id),
  getLoanAppPermissions: () => Promise.resolve({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true, canRelease: false }),
}))
vi.mock('./ui/printPdf', () => ({ printPdf: (f: Blob, n: string) => printPdf(f, n) }))
vi.mock('./detachedWindow', async (orig) => ({ ...(await orig<typeof import('./detachedWindow')>()), resizeThisWindow: vi.fn(), closeThisWindow: vi.fn(), announceLoanApplicationSaved: vi.fn() }))
vi.mock('./LoanApplicantCard', () => ({ default: () => null }))

const app = (waitingForDeductions: boolean, status = 1) => ({
  item: { id: 7, documentNo: 'D7', clientId: 5, clientName: 'Member 5', typeCode: 21, typeName: 'Salary loan', refNo: 9, amount: 5000, terms: 12, status, statusName: 'New',
    encodedByName: 'Ana', date: '2026-11-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions, approvedOn: null, releaseStatus: null, releasedOn: null },
  lines: [], totalDeductions: 300, netProceeds: 4700, problems: [], coMakerHolds: [], boardApproval: false, dosri: null, reviews: [], reviewsAvailable: true, securities: [], lienNeeded: false, securitiesAvailable: true,
})

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanApplicationWindow /><Notices /></AppThemeProvider></QueryClientProvider>)
}

describe('Loan window, disclosure statement', () => {
  beforeEach(() => {
    window.location.hash = '#/loan-app?a=7&b=1&c=5'
    detail.mockReset(); disclosure.mockReset(); printPdf.mockReset()
  })

  it('prints the Truth in Lending statement once the deductions are in', async () => {
    detail.mockResolvedValue(app(false))
    disclosure.mockResolvedValue(new Blob(['%PDF']))
    printPdf.mockResolvedValue('printing')
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Disclosure statement' }))
    expect(disclosure).toHaveBeenCalledWith(7)
    expect(printPdf).toHaveBeenCalledWith(expect.any(Blob), 'disclosure-statement-7.pdf')
  })

  it('is not offered while the deductions are still to be filled in', async () => {
    detail.mockResolvedValue(app(true))
    show()
    expect(await screen.findByText('Waiting for deductions')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Disclosure statement' })).toBeNull()
  })

  it('shows the server refusal as a notice', async () => {
    detail.mockResolvedValue(app(false))
    disclosure.mockRejectedValue(new Error('The deductions of this application are not filled in yet, so its charges and net proceeds are not known.'))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Disclosure statement' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('charges and net proceeds are not known')
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanFoundWindow from './LoanFoundWindow'
import { AppThemeProvider } from './theme'

const search = vi.fn()
const gl = vi.fn()
const openApp = vi.fn((_s: unknown) => true)
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), searchLoanApplications: (s: unknown) => search(s), getLoanGlTransactions: (id: number) => gl(id) }))
vi.mock('./detachedWindow', async (orig) => ({ ...(await orig<typeof import('./detachedWindow')>()), openLoanApplicationWindow: (s: unknown) => openApp(s) }))

const row = { id: 9, documentNo: 'D9', clientId: 4, clientName: 'Member 4', typeCode: 21, typeName: 'Salary loan', refNo: 9, amount: 7000, terms: 12, status: 5,
  statusName: 'Cancelled', encodedByName: 'Ana', date: '2026-12-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: false }

describe('Loan applications found window', () => {
  beforeEach(() => { search.mockReset(); gl.mockReset(); openApp.mockClear() })

  it('runs the search in its address, says what was asked, refreshes, and shows a picked loan\'s GL transactions', async () => {
    window.location.hash = '#/loan-find?status=cancelled&name=member+4&from=2026-12-01&to=2026-12-18'
    search.mockResolvedValue({ items: [row], more: false })
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanFoundWindow /></AppThemeProvider></QueryClientProvider>)
    expect(await screen.findByRole('row', { name: /loan application D9/ })).toBeInTheDocument()
    expect(search).toHaveBeenCalledWith({ status: 'cancelled', number: '', name: 'member 4', from: '2026-12-01', to: '2026-12-18' })
    expect(screen.getByText(/Cancelled · name member 4 · 2026-12-01 to 2026-12-18 · 1 application/)).toBeInTheDocument()
    expect(document.title).toBe('Loan applications found: Cancelled · name member 4 · 2026-12-01 to 2026-12-18')
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(search).toHaveBeenCalledTimes(2)
    gl.mockResolvedValue({ more: false, transactions: [
      { date: '2026-12-02', code: 21, codeName: 'Cash Voucher', controlNo: 44, documentNo: '00000044', explanation: 'per Approved Salary loan', posted: false,
        lines: [{ account: '1-21-1', title: 'Loans receivable', debit: 7000, credit: null }, { account: '2-29-1', title: 'Vouchers payable', debit: null, credit: 7000 }] }] })
    await userEvent.click(screen.getByRole('row', { name: /GL transactions of loan application D9/ }))
    expect(gl).toHaveBeenCalledWith(9)
    const panel = await screen.findByRole('region', { name: 'GL transactions' })
    const lines = await within(panel).findByRole('table', { name: /GL lines of Cash Voucher 00000044/ })
    expect(lines).toHaveTextContent('Loans receivable')
    expect(lines).toHaveTextContent('7,000.00')
    expect(within(panel).getByText('Not posted yet')).toBeInTheDocument()
    expect(openApp).not.toHaveBeenCalled() // picking only shows; Open application opens it
    await userEvent.click(within(panel).getByRole('button', { name: 'Open application' }))
    expect(openApp).toHaveBeenCalledWith({ applicationId: 9 })
  })

  it('says when a picked loan has no GL transactions yet', async () => {
    window.location.hash = '#/loan-find?status=new'
    search.mockResolvedValue({ items: [{ ...row, status: 1, statusName: 'New' }], more: false })
    gl.mockResolvedValue({ transactions: [], more: false })
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanFoundWindow /></AppThemeProvider></QueryClientProvider>)
    await userEvent.click(await screen.findByRole('row', { name: /loan application D9/ }))
    expect(await screen.findByText(/No GL transactions yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByRole('region', { name: 'GL transactions' })).toBeNull()
  })
})

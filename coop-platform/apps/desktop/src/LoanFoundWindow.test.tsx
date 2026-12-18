import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanFoundWindow from './LoanFoundWindow'
import { AppThemeProvider } from './theme'

const search = vi.fn()
const openApp = vi.fn((_s: unknown) => true)
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), searchLoanApplications: (s: unknown) => search(s) }))
vi.mock('./detachedWindow', async (orig) => ({ ...(await orig<typeof import('./detachedWindow')>()), openLoanApplicationWindow: (s: unknown) => openApp(s) }))

const row = { id: 9, documentNo: 'D9', clientId: 4, clientName: 'Member 4', typeCode: 21, typeName: 'Salary loan', refNo: 9, amount: 7000, terms: 12, status: 5,
  statusName: 'Cancelled', encodedByName: 'Ana', date: '2026-12-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: false }

describe('Loan applications found window', () => {
  beforeEach(() => { search.mockReset(); openApp.mockClear() })

  it('runs the search in its address, says what was asked, refreshes, and opens a row', async () => {
    window.location.hash = '#/loan-find?status=cancelled&name=member+4&from=2026-12-01&to=2026-12-18'
    search.mockResolvedValue({ items: [row], more: false })
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanFoundWindow /></AppThemeProvider></QueryClientProvider>)
    expect(await screen.findByRole('row', { name: /Open loan application D9/ })).toBeInTheDocument()
    expect(search).toHaveBeenCalledWith({ status: 'cancelled', number: '', name: 'member 4', from: '2026-12-01', to: '2026-12-18' })
    expect(screen.getByText(/Cancelled · name member 4 · 2026-12-01 to 2026-12-18 · 1 application/)).toBeInTheDocument()
    expect(document.title).toBe('Loan applications found: Cancelled · name member 4 · 2026-12-01 to 2026-12-18')
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(search).toHaveBeenCalledTimes(2)
    await userEvent.click(screen.getByRole('row', { name: /Open loan application D9/ }))
    expect(openApp).toHaveBeenCalledWith({ applicationId: 9 })
  })
})

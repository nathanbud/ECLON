import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PortfolioAtRisk as Result } from '../api/par'
import { AppThemeProvider } from '../theme'
import ParWindow from './ParWindow'

const fetchIt = vi.fn<(b: number, d: string) => Promise<Result>>()
vi.mock('../api/par', () => ({ getPortfolioAtRisk: (b: number, d: string) => fetchIt(b, d) }))
vi.mock('../api/privacy', () => ({ logExport: vi.fn(async () => undefined) }))

const ratio = { loans: 1, outstanding: 5000, pastDueLoans: 1, par1: 5000, par1Ratio: 100, par30: 5000, par30Ratio: 100 }
const loan = { clientId: 7, name: 'CRUZ, ANA', typeCode: 3, typeName: 'Salary Loan', refNo: 107, outstanding: 5000, pastDuePrincipal: 1200, daysPastDue: 75, pastDueSince: '2026-09-01', bucket: '61-90', dosri: 'Officers' }
const result: Result = {
  asOf: '2026-12-10', branchCode: 1, ranAt: '2026-12-10T09:00:00', ranBy: 'acct', booked: { account: null, name: null, balance: null, difference: null },
  result: { total: ratio, pastDuePrincipal: 1200, allowanceRequired: 0, ratesChosen: false, types: [{ typeCode: 3, name: 'Salary Loan', ratio }],
    buckets: [{ bucket: 'CURRENT', label: 'Current', loans: 0, outstanding: 0, share: 0, rate: null, allowance: null }, { bucket: '61-90', label: '61 to 90 days', loans: 1, outstanding: 5000, share: 100, rate: 0, allowance: 0 }],
    dosri: { ratio, over60: [loan] }, pastDue: [loan] },
}

function open(hash: string) {
  window.location.hash = hash
  render(<QueryClientProvider client={new QueryClient()}><AppThemeProvider><ParWindow /></AppThemeProvider></QueryClientProvider>)
}

describe('Portfolio at Risk window', () => {
  afterEach(() => { window.location.hash = '' })

  it('runs the report for its branch and date and shows only its part', async () => {
    fetchIt.mockResolvedValue(result)
    open('#/par?v=types&b=1&d=2026-12-10')
    expect(screen.getByRole('heading', { name: 'Portfolio at Risk: By loan type' })).toBeInTheDocument()
    expect(await screen.findByRole('table', { name: 'Portfolio at risk by loan type' })).toBeInTheDocument()
    expect(fetchIt).toHaveBeenCalledWith(1, '2026-12-10')
    expect(screen.queryByRole('table', { name: 'Portfolio by age' })).toBeNull()
    expect(screen.queryByRole('table', { name: 'Past-due loans' })).toBeNull()
  })

  it('shows the DOSRI part with its over-60-days list', async () => {
    fetchIt.mockResolvedValue(result)
    open('#/par?v=dosri&b=1&d=2026-12-10')
    expect(await screen.findByText('1 DOSRI loan is more than 60 days late')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'DOSRI loans more than 60 days late' })).toBeInTheDocument()
  })

  it('says what is wrong when opened without its part, branch or date', () => {
    open('#/par?v=nothing&b=1')
    expect(screen.getByText(/opened without a part of the report/)).toBeInTheDocument()
  })

  it('shows the server\'s refusal in the window', async () => {
    fetchIt.mockImplementation(() => Promise.reject(new Error('Only administrators, accountants and auditors can run the portfolio at risk report.')))
    open('#/par?v=age&b=1&d=2026-12-10')
    expect(await screen.findByText(/Only administrators, accountants and auditors/)).toBeInTheDocument()
  })
})

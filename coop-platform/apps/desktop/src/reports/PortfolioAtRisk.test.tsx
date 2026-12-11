import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { PortfolioAtRisk as Result, ParLoan } from '../api/par'
import { AppThemeProvider } from '../theme'
import { Notices } from '../ui/notices'
import PortfolioAtRisk from './PortfolioAtRisk'
import { parCsv } from './par'

const fetchIt = vi.fn<(b: number, d: string) => Promise<Result>>()
vi.mock('../api/par', () => ({ getPortfolioAtRisk: (b: number, d: string) => fetchIt(b, d) }))
const openWindow = vi.fn((..._a: unknown[]) => true)
vi.mock('../detachedWindow', () => ({ openParWindow: (...a: unknown[]) => openWindow(...a) }))
vi.mock('../api/privacy', () => ({ logExport: vi.fn(async () => undefined) }))
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), listBranches: async () => [{ code: 1, name: 'Main Office' }] }))
vi.mock('../session', () => ({ useMe: () => ({ username: 'acct', name: 'Accountant', roles: ['ACCOUNTANT'], canEdit: false, canApprove: false, admin: false, mustChangePassword: false, branchCode: 1 }) }))

const late = (id: number, name: string, days: number, bucket: string, dosri: string | null = null): ParLoan => ({
  clientId: id, name, typeCode: 3, typeName: 'Salary Loan', refNo: 100 + id, outstanding: 5000, pastDuePrincipal: 1200, daysPastDue: days, pastDueSince: '2026-09-01', bucket, dosri,
})
const ratio = { loans: 3, outstanding: 20000, pastDueLoans: 2, par1: 10000, par1Ratio: 50, par30: 5000, par30Ratio: 25 }
const buckets = [
  { bucket: 'CURRENT', label: 'Current', loans: 1, outstanding: 10000, share: 50, rate: null, allowance: null },
  { bucket: '1-30', label: '1 to 30 days', loans: 1, outstanding: 5000, share: 25, rate: 0, allowance: 0 },
  { bucket: '31-60', label: '31 to 60 days', loans: 0, outstanding: 0, share: 0, rate: 0, allowance: 0 },
  { bucket: '61-90', label: '61 to 90 days', loans: 1, outstanding: 5000, share: 25, rate: 0, allowance: 0 },
  { bucket: '91-180', label: '91 to 180 days', loans: 0, outstanding: 0, share: 0, rate: 0, allowance: 0 },
  { bucket: '181-365', label: '181 to 365 days', loans: 0, outstanding: 0, share: 0, rate: 0, allowance: 0 },
  { bucket: 'OVER-365', label: 'Over 365 days', loans: 0, outstanding: 0, share: 0, rate: 0, allowance: 0 },
]
const result: Result = {
  asOf: '2026-12-10', branchCode: 1, ranAt: '2026-12-10T09:00:00', ranBy: 'acct',
  booked: { account: null, name: null, balance: null, difference: null },
  result: {
    total: ratio, pastDuePrincipal: 2400, buckets, allowanceRequired: 0, ratesChosen: false,
    types: [{ typeCode: 3, name: 'Salary Loan', ratio }],
    dosri: { ratio: { ...ratio, loans: 1, pastDueLoans: 1, par1: 5000, par1Ratio: 100 }, over60: [late(7, 'CRUZ, ANA', 75, '61-90', 'Officers')] },
    pastDue: [late(7, 'CRUZ, ANA', 75, '61-90', 'Officers'), late(8, 'SANTOS, BEN', 12, '1-30')],
  },
}

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><Notices /><PortfolioAtRisk /></AppThemeProvider></QueryClientProvider>)
}

describe('Portfolio at Risk', () => {
  it('runs for the branch and date and shows PAR, the ages, the types, DOSRI and the past-due loans', async () => {
    fetchIt.mockResolvedValue(result)
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(fetchIt).toHaveBeenCalledWith(1, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))
    expect(await screen.findByText('Portfolio at risk (PAR)')).toBeInTheDocument()
    expect(screen.getByText('50.00%', { selector: 'p' })).toBeInTheDocument()
    // the breakdowns are tabs, one shown at a time; the DOSRI tab says how many are over 60 days
    expect(screen.getByRole('tab', { name: 'By age' })).toHaveAttribute('aria-selected', 'true')
    expect(within(screen.getByRole('table', { name: 'Portfolio by age' })).getByText('61 to 90 days')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Portfolio at risk by loan type' })).toBeNull()
    await userEvent.click(screen.getByRole('tab', { name: 'By loan type' }))
    expect(within(screen.getByRole('table', { name: 'Portfolio at risk by loan type' })).getByText('Salary Loan')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Portfolio by age' })).toBeNull()
    await userEvent.click(screen.getByRole('tab', { name: /DOSRI loans.*1 over 60 days/ }))
    expect(screen.getByText('1 DOSRI loan is more than 60 days late')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'DOSRI loans more than 60 days late' })).getByText(/Cruz, Ana/)).toBeInTheDocument()
    const pastDue = screen.getByRole('table', { name: 'Past-due loans' })
    expect(within(pastDue).getAllByRole('row')).toHaveLength(4) // header, two loans, totals
    expect(within(pastDue).getByText(/Santos, Ben/)).toBeInTheDocument()
    // the list scrolls in its own box, reachable by keyboard, with the header kept in view
    expect(screen.getByRole('region', { name: 'Past-due loans, scrollable' })).toHaveAttribute('tabindex', '0')
  })

  it('opens each part in a window of its own, for the branch and date of the run', async () => {
    fetchIt.mockResolvedValue(result)
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Run' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Open By age in a new window' }))
    expect(openWindow).toHaveBeenLastCalledWith('age', 1, '2026-12-10')
    await userEvent.click(screen.getByRole('tab', { name: 'By loan type' }))
    await userEvent.click(screen.getByRole('button', { name: 'Open By loan type in a new window' }))
    expect(openWindow).toHaveBeenLastCalledWith('types', 1, '2026-12-10')
    await userEvent.click(screen.getByRole('button', { name: 'Open the past-due loans in a new window' }))
    expect(openWindow).toHaveBeenLastCalledWith('pastdue', 1, '2026-12-10')
  })

  it('says the allowance rates and account are not chosen yet, and where to choose them', async () => {
    fetchIt.mockResolvedValue(result)
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByText(/allowance rates for each age are all 0%/)).toBeInTheDocument()
    expect(screen.getByText(/No allowance account is chosen/)).toBeInTheDocument()
  })

  it('compares the allowance needed with the one booked once both are there', async () => {
    fetchIt.mockResolvedValue({ ...result, booked: { account: '1040201', name: 'Allowance for probable losses', balance: 1000, difference: -1500 },
      result: { ...result.result, ratesChosen: true, allowanceRequired: 2500 } })
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByText('Short by 1,500.00')).toBeInTheDocument()
    expect(screen.queryByText(/allowance rates for each age are all 0%/)).toBeNull()
  })

  it('shows the server\'s refusal as a pop-up', async () => {
    fetchIt.mockImplementation(() => Promise.reject(new Error('Only administrators, accountants and auditors can run the portfolio at risk report.')))
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only administrators, accountants and auditors')
  })

  it('writes the CSV with the totals, ages, types and loans', () => {
    const csv = parCsv(result)
    expect(csv).toContain('Portfolio at Risk as of,2026-12-10')
    expect(csv).toContain('61 to 90 days,1,5000.00,25.00,0,0.00')
    expect(csv).toContain('7,"CRUZ, ANA",Salary Loan,107,5000.00,1200.00,75,2026-09-01,61-90,Officers')
  })
})

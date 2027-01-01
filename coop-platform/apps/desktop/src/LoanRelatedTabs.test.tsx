import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanRelatedTabs from './LoanRelatedTabs'
import { AppThemeProvider } from './theme'

const shares = vi.fn()
const savings = vi.fn()
const deposits = vi.fn()
const off = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getShares: () => shares(),
  getSavings: () => savings(),
  getTimeDeposits: () => deposits(),
}))
vi.mock('./ui/features', async (orig) => ({ ...(await orig<typeof import('./ui/features')>()), useFeaturesOff: () => off() }))

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider>
  <LoanRelatedTabs branchCode={1} clientId={7} coMakers={null} collateral={null} tab={2} />
</AppThemeProvider></QueryClientProvider>)

describe('Loan profile, On hold tab', () => {
  beforeEach(() => {
    off.mockReturnValue([])
    shares.mockResolvedValue({ accounts: [{ typeCode: 1, type: 'Paid up Share Cap', refNo: 3, refNoText: null, statusName: 'Active', balance: 10000, held: 4000 }], totalBalance: 10000 })
    savings.mockResolvedValue({ accounts: [{ typeCode: 1, type: 'Regular Savings', refNo: 4, refNoText: null, statusName: 'Active', balance: 3000, held: 500, available: 2000 }], totalBalance: 3000, totalHeld: 500 })
    deposits.mockResolvedValue({ deposits: [
      { typeCode: 1, type: 'Short Term', refNo: 5, certificate: 'TD-5', status: 'ACTIVE', balance: 50000, held: 20000 },
      { typeCode: 1, type: 'Short Term', refNo: 6, certificate: 'TD-6', status: 'NO_LEDGER', balance: 0, held: 0 },
    ], totalBalance: 50000, totalAccrued: 0, asOf: '2027-01-01' })
  })

  it('lists share capital, savings and time deposits with what is held and free, and totals all three', async () => {
    show()
    const table = await screen.findByRole('table', { name: 'Accounts and what is on hold' })
    expect(within(table).getByRole('row', { name: /Paid up Share Cap · 3 10,000\.00 4,000\.00 6,000\.00/ })).toBeInTheDocument()
    expect(within(table).getByRole('row', { name: /Regular Savings · 4 3,000\.00 500\.00 2,000\.00/ })).toBeInTheDocument()
    expect(within(table).getByRole('row', { name: /Short Term · TD-5 50,000\.00 20,000\.00 30,000\.00/ })).toBeInTheDocument()
    expect(within(table).queryByText(/TD-6/)).toBeNull()
    expect(screen.getByText('24,500.00')).toBeInTheDocument()
  })

  it('does not ask for time deposits when the cooperative has them switched off', async () => {
    off.mockReturnValue(['timedeposits'])
    deposits.mockClear()
    show()
    expect(await screen.findByText(/Paid up Share Cap/)).toBeInTheDocument()
    expect(deposits).not.toHaveBeenCalled()
  })

  it('shows no total when one of the three cannot be read', async () => {
    deposits.mockRejectedValue(new Error('Time deposits could not be read.'))
    show()
    expect(await screen.findByText('Time deposits could not be read.')).toBeInTheDocument()
    expect(screen.queryByText(/Total on hold/)).toBeNull()
  })
})

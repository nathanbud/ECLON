import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavingsAccount } from '../api'
import { SavingsTab } from './Savings'
import { AppThemeProvider } from '../theme'

const savings = vi.fn()
const history = vi.fn()
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getSavings: () => savings(),
  getSavingsHistory: () => history(),
}))
vi.mock('./CoMakerNote', () => ({ CoMakerNote: () => null }))

const acct = (o: Partial<SavingsAccount>): SavingsAccount => ({
  typeCode: 22, type: 'Regular Savings', refNo: 1, refNoText: '22-0001', opened: '2024-03-01', status: 15, statusName: 'Active', interestRate: 1.5,
  minimumBalance: 100, balance: 12000, held: 0, available: 11900, lastActivity: '2026-11-28', uncleared: 0, ...o,
})

function show(teller = false) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><SavingsTab id={{ branchCode: 1, clientId: 7 }} teller={teller} /></AppThemeProvider></QueryClientProvider>)
}

describe('Member Savings tab', () => {
  beforeEach(() => {
    savings.mockReset(); history.mockReset()
    savings.mockResolvedValue({
      accounts: [acct({}), acct({ typeCode: 23, type: 'Christmas Savings', refNo: 2, refNoText: '23-0002', balance: 5000, held: 1000, uncleared: 500, available: 3500 }),
        acct({ typeCode: 24, type: 'Old Savings', refNo: 3, refNoText: '24-0003', status: 16, statusName: 'Dormant', balance: 0, available: 0 })],
      totalBalance: 17000, totalHeld: 1000,
    })
    history.mockResolvedValue({ account: acct({}), holds: [], entries: [], page: 0, size: 50, totalEntries: 0 })
  })

  it('shows each open account as a card with its balance, what is held and what is available, and hides dormant ones until asked', async () => {
    show()
    const list = await screen.findByRole('list', { name: 'Savings accounts' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getByRole('button', { name: 'Open Christmas Savings 23-0002' })).toHaveTextContent('1,000.00 on hold · 500.00 uncleared')
    expect(within(list).getByRole('button', { name: 'Open Regular Savings 22-0001' })).toHaveTextContent('Nothing held')
    expect(screen.getByText('Total savings')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: /Show closed and dormant accounts \(1\)/ }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
  })

  it('opens an account from the keyboard', async () => {
    show()
    const card = await screen.findByRole('button', { name: 'Open Regular Savings 22-0001' })
    card.focus()
    await userEvent.keyboard('{Enter}')
    expect(card).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows only the name and what is available at the teller window', async () => {
    show(true)
    const card = await screen.findByRole('button', { name: 'Open Regular Savings 22-0001' })
    expect(card).toHaveTextContent('Available')
    expect(card).not.toHaveTextContent('Balance')
    expect(screen.queryByText('Total savings')).toBeNull()
  })
})

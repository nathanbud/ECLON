import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShareAccount } from '../api'
import { ShareCapitalTab } from './ShareCapital'
import { AppThemeProvider } from '../theme'

const shares = vi.fn()
const history = vi.fn()
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getShares: () => shares(),
  getShareHistory: () => history(),
}))
vi.mock('./CoMakerNote', () => ({ CoMakerNote: () => null }))

const acct = (o: Partial<ShareAccount>): ShareAccount => ({
  typeCode: 31, type: 'Paid-up Share Capital', refNo: 1, refNoText: '31-0001', opened: '2024-03-01', status: 15, statusName: 'Active',
  minimumBalance: 10000, balance: 12000, lastActivity: '2026-11-28', held: 0, ...o,
})

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><ShareCapitalTab id={{ branchCode: 1, clientId: 7 }} /></AppThemeProvider></QueryClientProvider>)
}

describe('Member Share Capital tab', () => {
  beforeEach(() => {
    shares.mockReset(); history.mockReset()
    shares.mockResolvedValue({
      accounts: [acct({}), acct({ typeCode: 32, type: 'Subscribed Share Capital', refNo: 2, refNoText: '32-0002', balance: 4000, held: 500 }),
        acct({ typeCode: 33, type: 'Old Shares', refNo: 3, refNoText: '33-0003', status: 17, statusName: 'Closed', balance: 0 })],
      totalBalance: 16000,
    })
    history.mockResolvedValue({ account: acct({}), entries: [], page: 0, size: 50, totalEntries: 0 })
  })

  it('shows each open account as a card with how far it is towards the minimum and what is held, and hides closed ones until asked', async () => {
    show()
    const list = await screen.findByRole('list', { name: 'Share capital accounts' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getByRole('button', { name: 'Open Paid-up Share Capital 31-0001' })).toHaveTextContent('Minimum of 10,000.00 reached')
    const short = within(list).getByRole('button', { name: 'Open Subscribed Share Capital 32-0002' })
    expect(short).toHaveTextContent('6,000.00 short of the 10,000.00 minimum')
    expect(short).toHaveTextContent('500.00 on hold')
    expect(within(short).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
    expect(screen.getByText('Total share capital')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: /Show closed and dormant accounts \(1\)/ }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
  })

  it('opens an account from the keyboard', async () => {
    show()
    const card = await screen.findByRole('button', { name: 'Open Paid-up Share Capital 31-0001' })
    card.focus()
    await userEvent.keyboard('{Enter}')
    expect(card).toHaveAttribute('aria-pressed', 'true')
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReceivableAccount } from '../api'
import { AppThemeProvider } from '../theme'
import { OwesChip, ReceivablesTab } from './Receivables'

const list = vi.fn()
const history = vi.fn()
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), getReceivables: () => list(), getReceivableHistory: () => history() }))

const acct = (o: Partial<ReceivableAccount>): ReceivableAccount => ({ typeCode: 1, type: 'Canteen', refNo: 1, opened: '2026-12-01', status: 11, balance: 850, limit: 1000, oldestUnpaid: '2026-12-08', lastActivity: '2026-12-20', ...o })
const id = { branchCode: 1, clientId: 7 }
const show = (node: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider>{node}</AppThemeProvider></QueryClientProvider>)

beforeEach(() => { list.mockReset(); history.mockReset() })

describe('Member Receivables tab', () => {
  it('shows what is owed per account, points out one over its limit, and hides paid ones until asked', async () => {
    list.mockResolvedValue({ totalOwed: 2050, accounts: [acct({}), acct({ typeCode: 2, type: 'Grocery', balance: 1200 }), acct({ typeCode: 3, type: 'Uniform', balance: 0, oldestUnpaid: null })] })
    show(<ReceivablesTab id={id} />)
    const cards = await screen.findByRole('list', { name: 'Receivable accounts' })
    expect(within(cards).getAllByRole('listitem')).toHaveLength(2)
    expect(within(cards).getByText(/Over the limit/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: /Show paid accounts/ }))
    expect(within(cards).getByText('Fully paid')).toBeInTheDocument()
  })

  it('opens the charges and payments, and has no button that posts', async () => {
    list.mockResolvedValue({ totalOwed: 850, accounts: [acct({})] })
    history.mockResolvedValue({ account: acct({}), page: 0, size: 25, totalEntries: 2, entries: [
      { date: '2026-12-20', glDate: null, transactionCode: 10, transaction: 'Cash Receipt', documentNo: '12', amount: -150, balanceAfter: 850, controlNo: 12 },
      { date: '2026-12-08', glDate: null, transactionCode: 2, transaction: 'Debit/Credit Memo', documentNo: '5', amount: 1000, balanceAfter: 1000, controlNo: 5 }] })
    show(<ReceivablesTab id={id} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Open Canteen' }))
    const rows = within(await screen.findByRole('table', { name: 'Canteen entries' })).getAllByRole('row')
    expect(within(rows[1]).getAllByRole('cell')[4]).toHaveTextContent('150.00')
    expect(within(rows[2]).getAllByRole('cell')[3]).toHaveTextContent('1,000.00')
    expect(screen.queryByRole('button', { name: /pay|post/i })).toBeNull()
  })

  it('says so when it cannot be read, instead of showing nothing owed', async () => {
    list.mockRejectedValue(new Error('The server could not be reached.'))
    show(<ReceivablesTab id={id} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The server could not be reached.')
  })
})

describe('the tag at the top of the profile', () => {
  it('says what is owed and opens the tab', async () => {
    const open = vi.fn()
    list.mockResolvedValue({ totalOwed: 850, accounts: [acct({})] })
    show(<OwesChip id={id} onOpen={open} />)
    await userEvent.click(await screen.findByRole('button', { name: /Owes .*850\.00 · Canteen/ }))
    expect(open).toHaveBeenCalled()
  })

  it('is not there once everything is paid', async () => {
    list.mockResolvedValue({ totalOwed: 0, accounts: [acct({ balance: 0 })] })
    show(<OwesChip id={id} />)
    await vi.waitFor(() => expect(list).toHaveBeenCalled())
    expect(screen.queryByText(/Owes/)).toBeNull()
  })
})

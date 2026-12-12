import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CashDifferences from './CashDifferences'
import type { CashDifference, CashDifferences as Listing } from './api'
import { AppThemeProvider } from './theme'

const list = vi.fn<() => Promise<Listing>>()
const post = vi.fn<(id: number, note: string | null, key: string) => Promise<CashDifference>>()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getCashDifferences: () => list(),
  postCashDifference: (id: number, note: string | null, key: string) => post(id, note, key),
}))

const item = (over: Partial<CashDifference> = {}): CashDifference => ({
  closeId: 7, drawer: 'Teller 3', event: 53, number: 3, countedBy: 'Ana Cruz', countedAt: '17:05', expected: 1000, counted: 950, variance: -50,
  reason: 'short count', latest: true, account: '1301', postedBy: null, postedAt: null, documentNo: null, ...over,
})
const listing = (over: Partial<Listing> = {}): Listing => ({ date: '2026-11-30', available: true, headCashier: true, shortageAccount: '1301', overageAccount: '2401', items: [item()], ...over })

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><CashDifferences /></AppThemeProvider></QueryClientProvider>)
}

describe('Cash shortages and overages on Handover', () => {
  beforeEach(() => { list.mockReset(); post.mockReset() })

  it('lets a head cashier post a shortage after confirming, with one request key', async () => {
    list.mockResolvedValue(listing())
    post.mockResolvedValue(item({ postedBy: 'head', postedAt: '17:20', documentNo: '0000123' }))
    show()
    const table = await screen.findByRole('table', { name: 'Cash shortages and overages' })
    expect(within(table).getByText('Short 50.00')).toBeInTheDocument()
    expect(screen.getByText(/End Day waits until it is posted/)).toBeInTheDocument()
    await userEvent.click(within(table).getByRole('button', { name: 'Post shortage' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('against account 1301')
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'teller pays back')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(post).toHaveBeenCalledWith(7, 'teller pays back', expect.stringMatching(/^[A-Za-z0-9-]{8,64}$/)))
  })

  it('shows a teller that their difference waits for the head cashier, with no button', async () => {
    list.mockResolvedValue(listing({ headCashier: false }))
    show()
    expect(await screen.findByText('Waiting for the head cashier')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Post/ })).toBeNull()
  })

  it('marks a count replaced by a recount and a posted one, and asks for nothing then', async () => {
    list.mockResolvedValue(listing({ items: [item({ closeId: 1, latest: false }), item({ closeId: 2, variance: 20, postedBy: 'head', postedAt: '17:20', documentNo: '0000124' })] }))
    show()
    expect(await screen.findByText('Replaced by a recount')).toBeInTheDocument()
    expect(screen.getByText('Posted 17:20 · 0000124')).toBeInTheDocument()
    expect(screen.queryByText(/End Day waits/)).toBeNull()
  })

  it('says where the accounts are chosen when none is set', async () => {
    list.mockResolvedValue(listing({ shortageAccount: null, items: [item({ account: null })] }))
    show()
    expect(await screen.findByText(/No shortage account is chosen yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Post shortage' })).toBeDisabled()
  })

  it('shows nothing when no drawer was counted with a difference', async () => {
    list.mockResolvedValue(listing({ items: [] }))
    show()
    await waitFor(() => expect(list).toHaveBeenCalled())
    expect(screen.queryByRole('table')).toBeNull()
  })
})

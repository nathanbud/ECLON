import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccessRequest } from '../api'
import { AppThemeProvider } from '../theme'
import { Notices } from './notices'
import { RequestAccess } from './RequestAccess'

const ask = vi.fn()
let mine: Partial<AccessRequest>[] = []
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getMyAccessRequests: async () => mine,
  askAccess: (...a: unknown[]) => ask(...a),
}))

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><RequestAccess kind="TRANSACTION" trCode={10} what="New on Cash Receipt (transaction type 10)" /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => { ask.mockReset(); mine = [] })

describe('requesting access', () => {
  it('sends the exact right with a reason', async () => {
    ask.mockResolvedValue({ id: 1, status: 'PENDING' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Request access: New on Cash Receipt (transaction type 10)' }))
    const dialog = screen.getByRole('dialog', { name: 'Request access' })
    expect(within(dialog).getByRole('button', { name: 'About the reason' })).toBeInTheDocument()
    expect(within(dialog).getByText(/An administrator other than you approves or rejects it/)).toBeInTheDocument()
    const reason = within(dialog).getByLabelText(/Reason/)
    expect(reason.tagName).toBe('TEXTAREA') // room for a few lines
    await userEvent.type(reason, 'I take loan payments')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(ask).toHaveBeenCalledWith('TRANSACTION', 10, 'I take loan payments', null))
  })

  it('says it is waiting instead of offering a second request', async () => {
    mine = [{ id: 1, kind: 'TRANSACTION', trCode: 10, status: 'PENDING', requestedAt: '2026-12-04T09:05:00' }]
    show()
    expect(await screen.findByText('Requested 12/04/2026 09:05, waiting for an administrator.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Request access/ })).not.toBeInTheDocument()
  })

  it('shows who rejected it and why, and lets the person ask again', async () => {
    mine = [{ id: 1, kind: 'TRANSACTION', trCode: 10, status: 'REJECTED', decidedBy: 'boss', note: 'Not a teller' }]
    show()
    expect(await screen.findByText('Rejected by boss: Not a teller. You can ask again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Request access/ })).toHaveTextContent('Ask again')
  })
})

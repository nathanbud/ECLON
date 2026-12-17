import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import LoansAloneCard from './LoansAloneCard'
import { AppThemeProvider } from './theme'

const grant = vi.fn(async (..._a: unknown[]) => ({}))
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  listSingleHand: async () => [{ username: 'ben', reason: 'two of us this week', grantedBy: 'ana', grantedAt: '2026-12-17', steps: ['RELEASE_POST'] }],
  grantSingleHand: (...a: unknown[]) => grant(...a),
}))

const card = (editing = true) => render(<QueryClientProvider client={new QueryClient()}><AppThemeProvider>
  <LoansAloneCard username="ben" enabled self={false} editing={editing} /></AppThemeProvider></QueryClientProvider>)

describe('working alone, step by step', () => {
  it('adds one step with a reason, keeping the others', async () => {
    card()
    await userEvent.click(await screen.findByRole('switch', { name: 'Alone: Approve a loan release voucher' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'only two tellers today')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Allow' }))
    await waitFor(() => expect(grant).toHaveBeenCalledWith('ben', 'only two tellers today', ['RELEASE_POST', 'RELEASE_APPROVE']))
  })

  it('takes one step away without a reason', async () => {
    grant.mockClear()
    card()
    await userEvent.click(await screen.findByRole('switch', { name: 'Alone: Post a loan release' }))
    await waitFor(() => expect(grant).toHaveBeenCalledWith('ben', null, []))
  })

  it('changes nothing before Edit', async () => {
    card(false)
    expect(await screen.findByRole('switch', { name: 'Alone: Post a loan release' })).toBeDisabled()
  })
})

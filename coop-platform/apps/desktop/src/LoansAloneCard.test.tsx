import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AdminUser, UserProfile } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import UserProfileDialog from './UserProfileDialog'

const PROFILE = { username: 'ben', name: 'Ben Reyes', enabled: true, hasPassword: true, roles: [], canEdit: true, editNote: null, tabs: {} } as unknown as UserProfile
const grant = vi.fn(async (..._a: unknown[]) => ({}))
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getUserProfile: async () => PROFILE,
  listSingleHand: async () => [{ username: 'ben', reason: 'two of us this week', grantedBy: 'ana', grantedAt: '2026-12-17', steps: ['RELEASE_POST'] }],
  grantSingleHand: (...a: unknown[]) => grant(...a),
}))
vi.mock('./session', () => ({ useMe: () => ({ username: 'ana', roles: [], admin: true, branchCode: 1 }) }))
const ben = { username: 'ben', name: 'BEN REYES', level: 'USER', enabled: true, canEdit: true, hasPassword: true, passwordState: 'ACTIVE', tempExpiresAt: null, roles: [] } as AdminUser

async function loans() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider>
    <UserProfileDialog user={ben} onClose={() => {}} onSetPassword={() => {}} onNotice={() => {}} /><Notices />
  </AppThemeProvider></QueryClientProvider>)
  await userEvent.click(await screen.findByRole('tab', { name: 'Loans' }))
  return screen.findByRole('region', { name: 'Working alone' })
}
const bar = () => within(screen.getByRole('toolbar', { name: 'Account actions' }))

describe('working alone, step by step', () => {
  it('shows the steps given, ticks only after Edit, and saves with Save once a reason is written', async () => {
    const card = await loans()
    expect(within(card).getByText('Post a loan release')).toBeInTheDocument()
    expect(within(card).queryByRole('checkbox')).toBeNull()
    await userEvent.click(bar().getByRole('button', { name: 'Edit' }))
    expect(within(card).getByRole('checkbox', { name: 'Alone: Post a loan release' })).toBeChecked()
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Alone: Approve a loan release voucher' }))
    await userEvent.click(bar().getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Write why this person may work alone')
    expect(grant).not.toHaveBeenCalled()
    await userEvent.type(within(card).getByLabelText(/Reason for working alone/), 'only two tellers today')
    await userEvent.click(bar().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(grant).toHaveBeenCalledWith('ben', 'only two tellers today', ['RELEASE_APPROVE', 'RELEASE_POST']))
  })

  it('takes a step away with Save and no reason', async () => {
    grant.mockClear()
    const card = await loans()
    await userEvent.click(bar().getByRole('button', { name: 'Edit' }))
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Alone: Post a loan release' }))
    expect(within(card).queryByLabelText(/Reason for working alone/)).toBeNull()
    await userEvent.click(bar().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(grant).toHaveBeenCalledWith('ben', null, []))
  })
})

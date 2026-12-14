import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoSetup } from './api'
import MemberAccountsPanel, { TellerRightsNotice } from './SavingsTellerPanel'
import { RESUME_MS, resumedMember, setLastTeller } from './tellerResume'
import { AppThemeProvider } from './theme'

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLookups: () => Promise.resolve({}),
  searchMembers: () => Promise.resolve({ content: [], totalElements: 0 }),
  getMyAccessRequests: () => Promise.resolve([]),
}))

const member = { branchCode: 1, clientId: 42 }
const type = (id: number, desc: string, canNew: boolean) => ({ id, desc, canFind: true, canNew })
const setupWith = (canNew: Record<number, boolean>, canAccess = true) => ({
  user: 'teller', canAccess, defaultDept: 1, tabs: [{ key: 'receipt', label: 'Receipt', types: [type(10, 'Cash Receipt', !!canNew[10]), type(21, 'Cash Voucher', !!canNew[21]), type(23, 'Withdrawal', !!canNew[23]), type(24, 'Voucher Payment', !!canNew[24])] }],
}) as unknown as FoSetup
const show = (setup: FoSetup) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><MemberAccountsPanel setup={setup} /></AppThemeProvider></QueryClientProvider>)
}

const notice = (setup: FoSetup) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><TellerRightsNotice setup={setup} /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => { setLastTeller(null); sessionStorage.clear() })

describe('opening the teller window', () => {
  it('starts with the search alone in the middle, ready to type into', () => {
    show(setupWith({ 10: true, 21: true, 23: true, 24: true }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Who is at the window?' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Search member' })).toHaveFocus()
    expect(screen.queryByText('Go to account')).not.toBeInTheDocument()
  })

  it('keeps the last member when the window is opened again soon, and starts at the search after a long while', () => {
    expect(resumedMember(1_000)).toBeNull()
    setLastTeller({ id: member, at: 1_000 })
    expect(resumedMember(1_000 + RESUME_MS - 1)).toEqual(member)
    expect(resumedMember(1_000 + RESUME_MS)).toBeNull()
    setLastTeller({ id: null, at: 1_000 })
    expect(resumedMember(2_000)).toBeNull()
  })
})

describe('what the teller may not post, said when the window opens', () => {
  it('one missing thing is shown as it is, with its own Request access', async () => {
    notice(setupWith({ 10: true, 21: true, 24: true }))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('New on Withdrawal (type 23) is not ticked')
    expect(within(alert).queryByRole('button', { name: /details/ })).not.toBeInTheDocument()
    expect(await within(alert).findByRole('button', { name: 'Request access: New on Withdrawal (transaction type 23)' })).toBeInTheDocument()
    expect(alert).toHaveTextContent('Settings > Users > teller')
  })

  it('several are one summary line, with the list behind Show details', async () => {
    notice({ ...setupWith({ 21: true, 24: true }), drawerProblem: 'Your account has no cash drawer: its current assignment (Clerk) is not Teller or Cashier.' })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Your account is missing 3 things for this window.')
    expect(alert).not.toHaveTextContent('New on Cash Receipt')
    const toggle = within(alert).getByRole('button', { name: 'Show details' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    // the list opens over the page, not inside the notice, so nothing below it moves
    const details = await screen.findByRole('dialog', { name: 'What your account is missing' })
    expect(alert).not.toContainElement(details)
    expect(details).toHaveTextContent('You cannot take deposits and payments')
    expect(details).toHaveTextContent('New on Cash Receipt (type 10) is not ticked')
    expect(details).toHaveTextContent('current assignment (Clerk) is not Teller or Cashier')
    expect(details).not.toHaveTextContent('Cash Voucher')
    expect(await within(details).findAllByRole('button', { name: /^Request access/ })).toHaveLength(3)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'What your account is missing' })).not.toBeInTheDocument())
  })

  it('names a missing department, which blocks every posting', async () => {
    notice({ ...setupWith({ 10: true, 21: true, 23: true, 24: true }), defaultDept: null })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Your account has no department')
    expect(await within(alert).findByRole('button', { name: 'Request access: a department on your account' })).toBeInTheDocument()
  })

  it('says so plainly when the account may not use the front office at all, and offers to request it', async () => {
    notice(setupWith({}, false))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Your account may not use the front office')
    expect(await within(alert).findByRole('button', { name: 'Request access: front office access' })).toBeInTheDocument()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoSetup } from './api'
import MemberAccountsPanel from './SavingsTellerPanel'
import { RESUME_MS, resumedMember, setLastTeller } from './tellerResume'
import { AppThemeProvider } from './theme'

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLookups: () => Promise.resolve({}),
  searchMembers: () => Promise.resolve({ content: [], totalElements: 0 }),
}))

const member = { branchCode: 1, clientId: 42 }
const type = (id: number, desc: string, canNew: boolean) => ({ id, desc, canFind: true, canNew })
const setupWith = (canNew: Record<number, boolean>, canAccess = true) => ({
  user: 'teller', canAccess, tabs: [{ key: 'receipt', label: 'Receipt', types: [type(10, 'Cash Receipt', !!canNew[10]), type(21, 'Cash Voucher', !!canNew[21]), type(23, 'Withdrawal', !!canNew[23]), type(24, 'Voucher Payment', !!canNew[24])] }],
}) as unknown as FoSetup
const show = (setup: FoSetup) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><MemberAccountsPanel setup={setup} /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => setLastTeller(null))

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
  it('lists each missing right with its type and where an administrator gives it', () => {
    show(setupWith({ 21: true, 24: true }))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('You cannot take deposits and payments')
    expect(alert).toHaveTextContent('New on Cash Receipt (type 10) is not ticked')
    expect(alert).toHaveTextContent('New on Withdrawal (type 23) is not ticked')
    expect(alert).not.toHaveTextContent('Cash Voucher')
    expect(alert).toHaveTextContent('Settings > Users > teller > Transaction Types')
  })

  it('says when the account has no cash drawer, and which setting is missing', () => {
    show({ ...setupWith({ 10: true, 21: true, 23: true, 24: true }), drawerProblem: 'Your account has no cash drawer: its current assignment (Clerk) is not Teller or Cashier, and it is not a head cashier. Ask an administrator to set this in Settings > Users > your account > General > Assignment.' })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('current assignment (Clerk) is not Teller or Cashier')
    expect(alert).toHaveTextContent('no cash can be taken in or paid out here')
  })

  it('says so plainly when the account may not use the front office at all', () => {
    show(setupWith({}, false))
    expect(screen.getByRole('alert')).toHaveTextContent('Your account may not use the front office')
  })
})

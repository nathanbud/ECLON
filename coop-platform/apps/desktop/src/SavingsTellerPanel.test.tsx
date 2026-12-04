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

beforeEach(() => setLastTeller(null))

describe('opening the teller window', () => {
  it('starts with the search alone in the middle, ready to type into', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={qc}><AppThemeProvider><MemberAccountsPanel setup={{} as FoSetup} /></AppThemeProvider></QueryClientProvider>)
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

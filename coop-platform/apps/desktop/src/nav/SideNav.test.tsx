import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../api'
import { AppThemeProvider } from '../theme'
import SideNav from './SideNav'

let roles: string[] = []
vi.mock('../session', () => ({ useMe: () => ({ username: 'jdcruz', name: 'JUAN DELA CRUZ', roles, canEdit: false, canApprove: false, admin: false, mustChangePassword: false }) as Me }))
const signOut = vi.fn()
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), getInboxCount: vi.fn(async () => ({ count: 3 })), signOut: () => signOut(), getBranding: vi.fn(async () => ({ coopName: 'Sample Coop', hasLogo: false, version: '1' })) }))

function renderNav(view: Parameters<typeof SideNav>[0]['view'] = 'home', tab?: string, open = true) {
  const go = vi.fn()
  const close = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><SideNav view={view} tab={tab} onNavigate={go} open={open} onClose={close} /></AppThemeProvider></QueryClientProvider>)
  return Object.assign(go, { close })
}

describe('the side menu', () => {
  beforeEach(() => { roles = []; try { localStorage.clear() } catch { /* none */ } })

  it('is a navigation landmark of links grouped by what a person is doing', () => {
    renderNav()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Home' })).toBeInTheDocument()
    expect(within(nav).getByRole('region', { name: 'Members' })).toBeInTheDocument()
    expect(within(nav).getByRole('region', { name: 'Teller and cash' })).toBeInTheDocument()
    expect(within(nav).getByRole('link', { name: 'Member Profile' })).toBeInTheDocument()
    expect(within(nav).queryByRole('button', { name: 'Member Profile' })).not.toBeInTheDocument()
  })

  it('says who is signed in, the name with each word capitalised', () => {
    renderNav()
    const who = screen.getByRole('group', { name: 'Signed in as' })
    expect(who).toHaveTextContent('Juan Dela Cruz')
    expect(who).toHaveTextContent('jdcruz')
  })

  it('names the cooperative and signs out', async () => {
    renderNav()
    expect(await screen.findByText('Sample Coop')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('leaves the theme to the account menu', () => {
    renderNav()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  })

  it('shows only what the roles allow', () => {
    renderNav()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).queryByRole('link', { name: 'Debit/credit memos' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Users' })).not.toBeInTheDocument()
  })

  it('shows an accountant the memos, on their own tab of Back Office', async () => {
    roles = ['ROLE_ACCOUNTANT']
    const go = renderNav()
    const user = userEvent.setup()
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Debit/credit memos' }))
    expect(go).toHaveBeenCalledWith('backoffice', 'Debit/credit memos')
  })

  it('marks where you are, using the tab when there is one', () => {
    roles = ['ROLE_ACCOUNTANT']
    renderNav('backoffice', 'Debit/credit memos')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Debit/credit memos' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'General journal' })).not.toHaveAttribute('aria-current')
  })

  it('says how many things are waiting, in its label', async () => {
    renderNav()
    expect(await screen.findByRole('link', { name: 'Waiting for you, 3 waiting' })).toBeInTheDocument()
  })

  it('is not on the screen until it is opened', () => {
    renderNav('home', undefined, false)
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it('goes to the screen chosen and closes itself', async () => {
    roles = ['ROLE_ACCOUNTANT']
    const go = renderNav()
    await userEvent.setup().click(screen.getByRole('link', { name: 'General journal' }))
    expect(go).toHaveBeenCalled()
    expect(go.close).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape', async () => {
    const go = renderNav()
    await userEvent.setup().keyboard('{Escape}')
    expect(go.close).toHaveBeenCalled()
  })

  it('opens Home from the top entry', async () => {
    const go = renderNav('members')
    await userEvent.setup().click(screen.getByRole('link', { name: 'Home' }))
    expect(go).toHaveBeenCalledWith('home')
    expect(go.close).toHaveBeenCalled()
  })
})

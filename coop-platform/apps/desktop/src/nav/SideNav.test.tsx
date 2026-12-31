import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../api'
import { AppThemeProvider } from '../theme'
import SideNav from './SideNav'

let roles: string[] = []
let admin = false
vi.mock('../session', () => ({ useMe: () => ({ username: 'jdcruz', name: 'JUAN DELA CRUZ', roles, canEdit: false, canApprove: false, admin, mustChangePassword: false }) as Me }))
const signOut = vi.fn()
const setDefault = vi.fn(async (theme: string) => ({ defaultTheme: theme }))
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), getInboxCount: vi.fn(async () => ({ count: 3 })), setDefaultTheme: (t: string) => setDefault(t), signOut: () => signOut(), getBranding: vi.fn(async () => ({ coopName: 'Sample Coop', hasLogo: false, version: '1' })) }))

function renderNav(view: Parameters<typeof SideNav>[0]['view'] = 'home', tab?: string, open = true) {
  const go = vi.fn()
  const close = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><SideNav view={view} tab={tab} onNavigate={go} open={open} onClose={close} /></AppThemeProvider></QueryClientProvider>)
  return Object.assign(go, { close })
}

describe('the side menu', () => {
  beforeEach(() => { roles = []; admin = false; try { localStorage.clear() } catch { /* none */ } })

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

  it('chooses the theme at the foot of the menu', async () => {
    renderNav()
    const themes = screen.getByRole('radiogroup', { name: 'Theme' })
    await userEvent.setup().click(within(themes).getByRole('radio', { name: /Dark/ }))
    expect(within(themes).getByRole('radio', { name: /Dark/ })).toBeChecked()
    expect(within(themes).getByRole('radio', { name: /Light/ })).not.toBeChecked()
  })

  it('chooses Classic or Minimal; Classic unless changed, kept on this computer', async () => {
    localStorage.removeItem('coop.look')
    renderNav()
    const looks = screen.getByRole('radiogroup', { name: 'Look' })
    expect(within(looks).getByRole('radio', { name: 'Classic' })).toBeChecked()
    await userEvent.setup().click(within(looks).getByRole('radio', { name: 'Minimal' }))
    expect(within(looks).getByRole('radio', { name: 'Minimal' })).toBeChecked()
    expect(localStorage.getItem('coop.look')).toBe('minimal')
    await userEvent.setup().click(within(looks).getByRole('radio', { name: 'Modern' }))
    expect(localStorage.getItem('coop.look')).toBe('modern')
    localStorage.removeItem('coop.look')
  })

  it("picks a colour; only an administrator can make it everyone's default", async () => {
    renderNav()
    const user = userEvent.setup()
    const colours = screen.getByRole('radiogroup', { name: 'Colour' })
    expect(within(colours).getByRole('radio', { name: 'Green (default)' })).toBeChecked()
    await user.click(within(colours).getByRole('radio', { name: 'Blue' }))
    expect(within(colours).getByRole('radio', { name: 'Blue' })).toBeChecked()
    expect(screen.queryByRole('button', { name: /everyone's default/ })).not.toBeInTheDocument()
  })

  it("lets an administrator make the colour in use everyone's default", async () => {
    admin = true
    renderNav()
    const user = userEvent.setup()
    await user.click(within(screen.getByRole('radiogroup', { name: 'Colour' })).getByRole('radio', { name: 'Teal' }))
    await user.click(screen.getByRole('button', { name: "Make Teal everyone's default" }))
    expect(setDefault).toHaveBeenCalledWith('teal')
    expect(await within(screen.getByRole('radiogroup', { name: 'Colour' })).findByRole('radio', { name: 'Teal (default)' })).toBeChecked()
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

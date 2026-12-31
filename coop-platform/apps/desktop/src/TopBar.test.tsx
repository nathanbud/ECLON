import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { signOut, type Me } from './api'
import { AppThemeProvider } from './theme'
import TopBar, { WindowButtons } from './TopBar'

vi.mock('./session', () => ({ useMe: () => ({ username: 'u', name: 'Una', roles: ['ROLE_ACCOUNTANT'], canEdit: false, canApprove: false, admin: false, mustChangePassword: false }) as Me }))
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), getInboxCount: vi.fn(async () => ({ count: 2 })), signOut: vi.fn(), getBranding: async () => ({ coopName: 'Sample Coop', tagline: null, hasLogo: false, version: '1' }) }))
vi.mock('./GlobalSearch', () => ({ default: () => <div /> }))

function show(menuOpen = false, onHome?: () => void) {
  const onMenu = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><TopBar title="Reports" onHome={onHome} onNavigate={() => {}} onOpenClient={() => {}} onMenu={onMenu} menuOpen={menuOpen} /></AppThemeProvider></QueryClientProvider>)
  return onMenu
}

describe('the logo in the title bar', () => {
  it('is the button that opens the menu, and says how many things wait', async () => {
    const onMenu = show()
    const button = await screen.findByRole('button', { name: 'Menu, 2 waiting for you' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await userEvent.setup().click(button)
    expect(onMenu).toHaveBeenCalledTimes(1)
  })

  it('shows that the menu is open', async () => {
    show(true)
    expect(await screen.findByRole('button', { name: /^Menu/ })).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('the rest of the title bar', () => {
  it('names the cooperative on the home page, and the screen with the way home elsewhere', async () => {
    show()
    expect(await screen.findByText('Sample Coop')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Home' })).not.toBeInTheDocument()
    cleanup()
    show(false, () => {})
    expect(screen.getByRole('button', { name: 'Home' })).toBeInTheDocument()
    expect(screen.getByText('Reports')).toBeInTheDocument()
    expect(screen.queryByText('Sample Coop')).not.toBeInTheDocument()
  })

  it('opens the account menu with the roles, and signs out only from there', async () => {
    show()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Account, Una' }))
    expect(screen.getByText('Accountant')).toBeInTheDocument()
    expect(signOut).not.toHaveBeenCalled()
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(signOut).toHaveBeenCalledOnce()
  })

  it('gives each window button its action and its name', async () => {
    const act = { onMinimize: vi.fn(), onMaximize: vi.fn(), onClose: vi.fn() }
    render(<AppThemeProvider><WindowButtons maximized {...act} /></AppThemeProvider>)
    const user = userEvent.setup()
    for (const [name, fn] of [['Minimize', act.onMinimize], ['Restore', act.onMaximize], ['Close', act.onClose]] as const) {
      await user.click(screen.getByRole('button', { name }))
      expect(fn).toHaveBeenCalledOnce()
    }
  })
})

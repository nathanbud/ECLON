import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signOut, type Me } from './api'
import { AppThemeProvider } from './theme'
import TopBar, { WindowButtons } from './TopBar'

let admin = false
const setDefault = vi.fn(async (theme: string) => ({ defaultTheme: theme }))
vi.mock('./session', () => ({ useMe: () => ({ username: 'u', name: 'Una', roles: ['ROLE_ACCOUNTANT'], canEdit: false, canApprove: false, admin, mustChangePassword: false }) as Me }))
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), getInboxCount: vi.fn(async () => ({ count: 2 })), signOut: vi.fn(), setDefaultTheme: (t: string) => setDefault(t), getBranding: async () => ({ coopName: 'Sample Coop', tagline: null, hasLogo: false, version: '1' }) }))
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
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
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

describe('Appearance in the account menu', () => {
  beforeEach(() => { admin = false; localStorage.clear() })
  const open = async () => {
    show()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Account, Una' }))
    const group = (name: string) => within(within(screen.getByRole('dialog', { name: 'Account' })).getByRole('radiogroup', { name }))
    return { user, group }
  }

  it('changes theme and look at once and stays open; Classic unless changed', async () => {
    const { user, group } = await open()
    await user.click(group('Theme').getByRole('radio', { name: 'Dark' }))
    expect(group('Theme').getByRole('radio', { name: 'Dark' })).toBeChecked()
    expect(group('Theme').getByRole('radio', { name: 'Light' })).not.toBeChecked()
    expect(group('Look').getByRole('radio', { name: 'Classic' })).toBeChecked()
    await user.click(group('Look').getByRole('radio', { name: 'Minimal' }))
    expect(localStorage.getItem('coop.look')).toBe('minimal')
  })

  it('opens the choice of Quick Access and closes itself', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Choose the screens on Quick Access' }))
    expect(await screen.findByRole('dialog', { name: 'Choose Quick Access' })).toBeInTheDocument()
  })

  it('moves through the choices with the arrow keys', async () => {
    const { user, group } = await open()
    await user.click(group('Look').getByRole('radio', { name: 'Classic' }))
    await user.keyboard('{ArrowRight}')
    expect(group('Look').getByRole('radio', { name: 'Minimal' })).toHaveFocus()
    expect(group('Look').getByRole('radio', { name: 'Minimal' })).toBeChecked()
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(group('Look').getByRole('radio', { name: 'Modern' })).toBeChecked()
  })

  it("picks a colour; only an administrator can make it everyone's default", async () => {
    const { user, group } = await open()
    expect(group('Colour').getByRole('radio', { name: 'Green (default)' })).toBeChecked()
    await user.click(group('Colour').getByRole('radio', { name: 'Blue' }))
    expect(group('Colour').getByRole('radio', { name: 'Blue' })).toBeChecked()
    expect(screen.queryByRole('button', { name: /everyone's default/ })).not.toBeInTheDocument()
  })

  it("lets an administrator make the colour in use everyone's default", async () => {
    admin = true
    const { user, group } = await open()
    await user.click(group('Colour').getByRole('radio', { name: 'Teal' }))
    await user.click(screen.getByRole('button', { name: "Make Teal everyone's default" }))
    expect(setDefault).toHaveBeenCalledWith('teal')
    expect(await group('Colour').findByRole('radio', { name: 'Teal (default)' })).toBeChecked()
  })
})

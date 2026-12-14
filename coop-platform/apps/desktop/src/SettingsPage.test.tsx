import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsPage from './SettingsPage'
import { AppThemeProvider } from './theme'

const me = vi.hoisted(() => ({ value: { username: 'boss', name: 'ANA DELA CRUZ', roles: ['ROLE_ADMIN'], admin: true, canEdit: true, canApprove: true, mustChangePassword: false, branchCode: 1 } as Record<string, unknown> }))
vi.mock('./session', () => ({ useMe: () => me.value }))
vi.mock('./SchemaStatusNotice', () => ({ SchemaStatusNotice: () => null }))

function show() {
  const onOpen = vi.fn()
  render(<AppThemeProvider><SettingsPage onOpen={onOpen} /></AppThemeProvider>)
  return onOpen
}

describe('SettingsPage', () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear() })

  it('shows the person, the categories and the first category with a trail and its settings as rows', () => {
    show()
    expect(screen.getByText('Ana Dela Cruz')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Organization' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Where you are' })).getByText('Organization')).toHaveAttribute('aria-current', 'page')
  })

  it('opens a category from the side menu and a setting from its row', async () => {
    const onOpen = show()
    await userEvent.click(within(screen.getByRole('list', { name: 'Categories' })).getByRole('button', { name: 'Compliance and Audit' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Compliance and Audit' })).toBeInTheDocument()
    const rows = within(screen.getByRole('region', { name: 'Compliance and Audit' }))
    expect(rows.getByRole('button', { name: 'CIC settings' })).toBeInTheDocument()
    expect(rows.queryByRole('button', { name: /CIC submission/ })).toBeNull()
    await userEvent.click(rows.getByRole('button', { name: 'Audit Log' }))
    expect(onOpen).toHaveBeenCalledWith('audit', undefined)
  })

  it('searches every category, says where each match is, and says when nothing matches', async () => {
    show()
    await userEvent.type(screen.getByPlaceholderText('Search settings'), 'backup')
    expect(screen.getByRole('heading', { level: 1, name: 'Search' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Backup' })).toHaveTextContent('In System')
    await userEvent.clear(screen.getByPlaceholderText('Search settings'))
    await userEvent.type(screen.getByPlaceholderText('Search settings'), 'zzzz')
    expect(screen.getByText('Nothing matches')).toBeInTheDocument()
  })

  it('says who may open a setting the person may not', async () => {
    me.value = { ...me.value, roles: ['ROLE_ADMIN'] }
    show()
    expect(screen.getByRole('button', { name: /Sign-in screen and branding \(not allowed for your role\)/ })).toBeDisabled()
  })
})

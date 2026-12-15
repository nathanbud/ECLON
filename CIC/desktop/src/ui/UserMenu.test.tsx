import { ThemeProvider } from '@mui/material'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { theme } from '../theme'
import { initials, UserMenu } from './UserMenu'

const me = { username: 'jdc', fullName: 'Juana Santos Dela Cruz', role: 'CIC_OFFICER' as const, admin: false, mustChangePassword: false }

test('initials take the first and last word', () => {
  expect(initials('Juana Santos Dela Cruz')).toBe('JC')
  expect(initials('admin')).toBe('A')
  expect(initials('  ')).toBe('?')
})

test('the account button opens the menu; its items call back and close it', async () => {
  const onPassword = vi.fn(), onSignOut = vi.fn()
  render(<ThemeProvider theme={theme}><UserMenu me={me} onPassword={onPassword} onSignOut={onSignOut} /></ThemeProvider>)
  const button = screen.getByRole('button', { name: /Account: Juana Santos Dela Cruz, CIC officer/ })
  expect(screen.queryByRole('menu')).toBeNull()
  await userEvent.click(button)
  expect(screen.getByRole('menu')).toBeInTheDocument()
  expect(screen.getByText(/jdc · CIC officer/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('menuitem', { name: /Change password/ }))
  expect(onPassword).toHaveBeenCalledOnce()
  await userEvent.click(button)
  await userEvent.click(screen.getByRole('menuitem', { name: /Sign out/ }))
  expect(onSignOut).toHaveBeenCalledOnce()
})

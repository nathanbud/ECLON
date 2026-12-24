import { getContrastRatio, type Palette } from '@mui/material/styles'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { AppTheme } from './colorway'
import { COLORWAYS, makeTheme, type Colorway } from './theme'
import { UserMenu } from './ui/UserMenu'

it.each(Object.keys(COLORWAYS) as Colorway[])('%s can be read on its surfaces, light and dark', (c) => {
  for (const mode of ['light', 'dark'] as const) {
    const p = (makeTheme(c) as unknown as { colorSchemes: Record<string, { palette: Palette }> }).colorSchemes[mode].palette
    for (const ground of [p.background.default, p.background.paper, p.primary.contrastText]) expect(getContrastRatio(p.primary.main, ground)).toBeGreaterThanOrEqual(4.5)
    expect(getContrastRatio(mode === 'light' ? '#212121' : p.text.primary, p.mint)).toBeGreaterThanOrEqual(7)
  }
})

it('the main colour is chosen in the user menu and kept; an unknown kept colour is green', async () => {
  localStorage.setItem('cic.color', 'toString')
  const me = { username: 'jdc', fullName: 'Juana Cruz', role: 'CIC_OFFICER' as const, admin: false, mustChangePassword: false }
  render(<AppTheme><UserMenu me={me} onPassword={vi.fn()} onSignOut={vi.fn()} /></AppTheme>)
  await userEvent.click(screen.getByRole('button', { name: /Account/ }))
  expect(screen.getByRole('menuitemradio', { name: 'Green' })).toBeChecked()
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'Blue' }))
  expect(screen.getByRole('menuitemradio', { name: 'Blue' })).toBeChecked()
  expect(localStorage.getItem('cic.color')).toBe('blue')
  localStorage.clear()
})

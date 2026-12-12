import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ACCENTS } from './accents'
import { AppThemeProvider, useThemeMode } from './theme'

function Shown() {
  const { mode, look, accent, setAccentUser } = useThemeMode()
  return <><p>{`${mode} ${look} ${accent}`}</p><button onClick={() => setAccentUser('ana')}>sign in</button></>
}

/** Another window saves a choice: the browser tells this one with a storage event. */
const fromOtherWindow = (key: string, value: string) => act(() => {
  localStorage.setItem(key, value)
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: value, storageArea: localStorage }))
})

describe('the theme of an open window', () => {
  afterEach(() => localStorage.clear())

  it('follows the colour, light or dark, and look chosen in another window', () => {
    render(<AppThemeProvider><Shown /></AppThemeProvider>)
    act(() => screen.getByRole('button', { name: 'sign in' }).click())
    const other = ACCENTS.find((a) => a.id !== 'green')!.id
    fromOtherWindow('coop.themeMode', 'dark')
    fromOtherWindow('coop.look', 'minimal')
    fromOtherWindow('coop.accent.user.ana', other)
    expect(screen.getByText(`dark minimal ${other}`)).toBeInTheDocument()
  })
})

import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AppThemeProvider } from './theme'

/** The CSS the theme put on the page for the html element, joined, so a rule can be looked for. */
const pageCss = () => Array.from(document.querySelectorAll('style')).map((s) => s.textContent ?? '').join('\n')

describe('the colour scheme the browser draws its own controls in', () => {
  afterEach(() => { localStorage.clear(); document.head.querySelectorAll('style').forEach((s) => s.remove()) })

  it('is dark in dark mode, so a date field’s calendar icon is white', () => {
    localStorage.setItem('coop.themeMode', 'dark')
    render(<AppThemeProvider><input type="date" aria-label="Date" /></AppThemeProvider>)
    expect(pageCss()).toMatch(/html\s*\{[^}]*color-scheme:\s*dark/)
  })

  it('is light in light mode', () => {
    localStorage.setItem('coop.themeMode', 'light')
    render(<AppThemeProvider><input type="date" aria-label="Date" /></AppThemeProvider>)
    expect(pageCss()).toMatch(/html\s*\{[^}]*color-scheme:\s*light/)
  })
})

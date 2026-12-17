import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppThemeProvider } from './theme'

describe('printing', () => {
  it('leaves out what is marked no-print, in the main window and every window of its own (both render the theme)', () => {
    render(<AppThemeProvider><p>report</p></AppThemeProvider>)
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n')
    expect(css).toMatch(/@media print\s*\{[^}]*\.no-print[^{]*\{\s*display:\s*none\s*!important/)
  })
})

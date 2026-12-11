import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import DocumentationPage from './DocumentationPage'
import { AppThemeProvider } from './theme'

const show = () => render(<AppThemeProvider><DocumentationPage /></AppThemeProvider>)

describe('DocumentationPage', () => {
  beforeEach(() => localStorage.clear())

  it('opens on the keyboard shortcuts, grouped by screen, with keys drawn as keys', () => {
    show()
    expect(screen.getByRole('heading', { level: 1, name: 'Documentation' })).toBeInTheDocument()
    const everywhere = screen.getByRole('region', { name: 'Everywhere shortcuts' })
    expect(within(everywhere).getByText('Esc').tagName).toBe('KBD')
    expect(screen.queryByRole('heading', { name: 'Rules the system follows' })).toBeNull()
  })

  it('shows a section picked in the side menu', async () => {
    show()
    await userEvent.click(within(screen.getByRole('list', { name: 'Sections' })).getByRole('button', { name: 'Where to do things' }))
    expect(screen.getByRole('heading', { name: 'Where to do things' })).toBeInTheDocument()
    expect(screen.getByText('CIC submission')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Keyboard shortcuts' })).toBeNull()
  })

  it('searches every section, every word must match, and says when nothing does', async () => {
    show()
    await userEvent.type(screen.getByPlaceholderText('Search the documentation'), 'cic key')
    expect(screen.getByText(/entr(y matches|ies match) “cic key”/)).toBeInTheDocument()
    expect(screen.getByText('CIC submission')).toBeInTheDocument()
    await userEvent.clear(screen.getByPlaceholderText('Search the documentation'))
    await userEvent.type(screen.getByPlaceholderText('Search the documentation'), 'zzqx')
    expect(screen.getByText('Nothing matches')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear the search' }))
    expect(screen.getByRole('region', { name: 'Everywhere shortcuts' })).toBeInTheDocument()
  })
})

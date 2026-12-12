import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AppThemeProvider } from '../theme'
import { Alert } from './Alert'
import { notifyError, Notices } from './notices'
import { messageForAdmin } from './copyText'

const sources = Object.entries(import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }))

function clipboard() {
  const writeText = vi.fn(async (_text: string) => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return writeText
}

describe('copying an error or warning to send to an administrator', () => {
  it('every screen uses the app Alert, so every error and warning can be copied', () => {
    const direct = sources.filter(([path, text]) => !/(^|\/)Alert\.tsx$/.test(path) && /import \{[^}]*\bAlert\b[^}]*\} from '@mui\/material'/.test(text)).map(([p]) => p)
    expect(direct).toEqual([])
  })

  it('copies the words of a warning, with when and which build', async () => {
    const writeText = clipboard()
    render(<AppThemeProvider><Alert severity="warning">Your account has no cash drawer.</Alert></AppThemeProvider>)
    await userEvent.click(screen.getByRole('button', { name: 'Copy message' }))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(writeText.mock.calls[0][0]).toMatch(/^Your account has no cash drawer\.\n\n\(.+, Version .+\)$/)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('keeps the close button beside Copy, and adds nothing to a success or info message', async () => {
    const close = vi.fn()
    render(<AppThemeProvider><Alert severity="error" onClose={close}>Failed.</Alert><Alert severity="success">Saved.</Alert></AppThemeProvider>)
    expect(screen.getAllByRole('button', { name: 'Copy message' })).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(close).toHaveBeenCalled()
  })

  it('copies a refusal pop-up with its heading', async () => {
    const writeText = clipboard()
    render(<AppThemeProvider><Notices /></AppThemeProvider>)
    notifyError('You may not create a Cash Receipt (transaction type 10), so nothing was posted.')
    const button = await screen.findByRole('button', { name: 'Copy message' })
    await userEvent.click(button)
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(writeText.mock.calls[0][0]).toMatch(/^This could not be done\nYou may not create a Cash Receipt \(transaction type 10\), so nothing was posted\./)
  })

  it('writes the message, then when and the build', () => {
    expect(messageForAdmin('A\n\n\n\nB', 'Heading', new Date(2026, 11, 4, 9, 5))).toMatch(/^Heading\nA\n\nB\n\n\(Dec 4, 2026.*Version /)
  })
})

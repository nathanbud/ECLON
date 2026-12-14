import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useLeaveGuard } from '../leaveGuard'
import { AppThemeProvider } from '../theme'
import WindowFrame from './WindowFrame'

const closed: number[] = []
vi.mock('../detachedWindow', async (orig) => ({ ...(await orig<typeof import('../detachedWindow')>()), closeThisWindow: async () => { closed.push(1) } }))

function Work({ unsaved }: { unsaved: boolean }) {
  useLeaveGuard(unsaved ? 'The application is not saved.' : null)
  return <p>the window’s page</p>
}
const show = (unsaved = false, tools?: React.ReactNode) =>
  render(<AppThemeProvider><WindowFrame title="KYC: Ana Reyes" tools={tools}><Work unsaved={unsaved} /></WindowFrame></AppThemeProvider>)

describe('a window of its own', () => {
  beforeEach(() => { closed.length = 0 })

  it('has the title bar toolbar: its name, its own menus, and the window buttons', () => {
    show(false, <button>Loan</button>)
    const bar = screen.getByRole('navigation', { name: 'Title bar' })
    expect(within(bar).getByText('KYC: Ana Reyes')).toBeInTheDocument()
    expect(within(bar).getByRole('button', { name: 'Loan' })).toBeInTheDocument()
    const win = within(bar).getByRole('group', { name: 'Window' })
    for (const b of ['Minimize', 'Maximize', 'Close']) expect(within(win).getByRole('button', { name: b })).toBeInTheDocument()
    expect(screen.getByText('the window’s page')).toBeInTheDocument()
  })

  it('closes at once with nothing unsaved', async () => {
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(closed).toHaveLength(1)
  })

  it('asks first while work is not saved', async () => {
    show(true)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    const ask = await screen.findByRole('dialog', { name: 'Close this window?' })
    expect(ask).toHaveTextContent('The application is not saved.')
    expect(closed).toHaveLength(0)
    await userEvent.click(within(ask).getByRole('button', { name: 'Close window' }))
    expect(closed).toHaveLength(1)
  })
})

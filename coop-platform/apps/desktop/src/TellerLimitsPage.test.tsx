import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from './api'
import TellerLimitsPage from './TellerLimitsPage'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

let admin = true
vi.mock('./session', () => ({ useMe: () => ({ username: 'boss', name: 'Boss', roles: [], admin, branchCode: 1 }) as unknown as Me }))
const save = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getTellerLimits: () => Promise.resolve({ teller: 20000, headCashier: 100000, manager: 500000, headCashierAllows: 100000, managerAllows: null }),
  setTellerLimits: (p: unknown, reason: string) => save(p, reason),
}))

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><TellerLimitsPage /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => { vi.clearAllMocks(); admin = true })

describe('Teller limits', () => {
  it('shows the limits, an empty manager ceiling meaning none', async () => {
    show()
    expect(await screen.findByLabelText('Teller')).toHaveValue('20,000.00')
    expect(screen.getByLabelText('A manager may allow up to')).toHaveValue('')
  })

  it('saves a change with a reason', async () => {
    save.mockResolvedValue({ teller: 30000, headCashier: 100000, manager: 500000, headCashierAllows: 100000, managerAllows: null })
    show()
    const teller = await screen.findByLabelText('Teller')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.clear(teller)
    await userEvent.type(teller, '30000')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox'), 'board resolution 12')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ teller: 30000, managerAllows: null }), 'board resolution 12'))
  })

  it('cannot be changed by someone who is not an administrator', async () => {
    admin = false
    show()
    expect(await screen.findByLabelText('Teller')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })
})

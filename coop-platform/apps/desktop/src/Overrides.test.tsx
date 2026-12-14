import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FoOverride } from './api'
import { OverridePopup, SupervisorAsk, type OverrideNeed } from './Overrides'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

const ask = vi.fn()
const here = vi.fn()
const pending = vi.fn()
const decide = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  askFoOverride: (b: unknown) => ask(b),
  approveFoOverrideHere: (id: number, u: string, p: string) => here(id, u, p),
  getOverrideApprovers: () => Promise.resolve([
    { username: 'ana', name: 'Ana Cruz', kind: 'Head cashier', allows: 100000 },
    { username: 'gm', name: 'Gina Manager', kind: 'Manager', allows: null },
  ]),
  getFoOverridesPending: () => pending(),
  decideFoOverride: (id: number, approve: boolean, note: string) => decide(id, approve, note),
}))

function show(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider>{ui}<Notices /></AppThemeProvider></QueryClientProvider>)
}

const need: OverrideNeed = { kind: 'SAV_DISB_LIMIT', title: 'over the limit', description: 'Savings withdrawal of 50000.00', amount: 50000, limit: 20000, status: 'NONE' }
const made = (id: number): FoOverride => ({ id, draftId: null, kind: need.kind, description: need.description, amount: 50000, limitAmount: 20000, requestedBy: 'tel', requestedAt: 'Dec 4 10:00', status: 'PENDING', decidedBy: null, note: null })

beforeEach(() => { vi.clearAllMocks() })

describe('asking a supervisor at the teller window', () => {
  it('sends the request to the supervisor picked from those who may allow it', async () => {
    ask.mockResolvedValue(made(7))
    const changed = vi.fn()
    show(<SupervisorAsk needs={[need]} onChanged={changed} />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Send to' }))
    await userEvent.click(await screen.findByRole('option', { name: /Gina Manager \(gm\) · Manager/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.objectContaining({ askedOf: 'gm', amount: 50000, description: need.description })))
    expect(changed).toHaveBeenCalled()
  })

  it('lets a supervisor at the window allow it with their own sign-in', async () => {
    ask.mockResolvedValue(made(8))
    here.mockResolvedValue({ ...made(8), status: 'APPROVED' })
    show(<SupervisorAsk needs={[need]} onChanged={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Supervisor is here' }))
    const dialog = await screen.findByRole('dialog', { name: 'Allow at this window' })
    await userEvent.type(within(dialog).getByLabelText("Supervisor's username"), 'ana')
    await userEvent.type(within(dialog).getByLabelText("Supervisor's password"), 'secret')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Allow' }))
    await waitFor(() => expect(here).toHaveBeenCalledWith(8, 'ana', 'secret'))
  })

  it('shows a refusal as a notice, not in the dialog', async () => {
    ask.mockResolvedValue(made(9))
    here.mockRejectedValue(new Error("The supervisor's username or password is not right. Nothing was allowed."))
    show(<SupervisorAsk needs={[need]} onChanged={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Supervisor is here' }))
    const dialog = await screen.findByRole('dialog', { name: 'Allow at this window' })
    await userEvent.type(within(dialog).getByLabelText("Supervisor's username"), 'ana')
    await userEvent.type(within(dialog).getByLabelText("Supervisor's password"), 'wrong')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Allow' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('not right')
  })

  it('shows nothing once everything is allowed', () => {
    show(<SupervisorAsk needs={[{ ...need, status: 'APPROVED' }]} onChanged={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Send request' })).not.toBeInTheDocument()
  })
})

describe('the request popping up on the named supervisor’s screen', () => {
  it('pops up only what was sent to this person, and allows it', async () => {
    pending.mockResolvedValue([{ ...made(11), askedOf: 'gm' }, { ...made(12), description: 'for anyone', askedOf: null }])
    decide.mockResolvedValue({ ...made(11), status: 'APPROVED' })
    show(<OverridePopup username="GM" />)
    const dialog = await screen.findByRole('dialog', { name: 'tel asks you to allow' })
    expect(within(dialog).getByText(need.description)).toBeInTheDocument()
    expect(within(dialog).queryByText('for anyone')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Allow' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(11, true, ''))
  })

  it('asks for a reason before rejecting', async () => {
    pending.mockResolvedValue([{ ...made(13), askedOf: 'gm' }])
    decide.mockResolvedValue({ ...made(13), status: 'REJECTED' })
    show(<OverridePopup username="gm" />)
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject…' }))
    const reject = within(dialog).getByRole('button', { name: 'Reject' })
    expect(reject).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason for rejecting'), 'no ID shown')
    await userEvent.click(reject)
    await waitFor(() => expect(decide).toHaveBeenCalledWith(13, false, 'no ID shown'))
  })

  it('shows nothing for requests sent to someone else', async () => {
    pending.mockResolvedValue([{ ...made(14), askedOf: 'ana' }])
    show(<OverridePopup username="gm" />)
    await waitFor(() => expect(pending).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

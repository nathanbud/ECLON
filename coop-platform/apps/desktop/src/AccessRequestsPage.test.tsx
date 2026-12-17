import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccessRequest, Me } from './api'
import AccessRequestsPage from './AccessRequestsPage'
import { AppThemeProvider } from './theme'
import { Notices, noticeMutationCache } from './ui/notices'

vi.mock('./session', () => ({ useMe: () => ({ username: 'boss', name: 'Boss', roles: [], admin: true, branchCode: 1 }) as unknown as Me }))
const decide = vi.fn()
const req = (id: number, extra: Partial<AccessRequest>): AccessRequest => ({
  id, username: 'teller', name: 'Ana Reyes', level: 'USER', kind: 'TRANSACTION', trCode: 10, what: 'New on Cash Receipt (transaction type 10)', reason: 'I take loan payments',
  status: 'PENDING', requestedAt: '2026-12-04T09:05:00', decidedBy: null, decidedAt: null, note: null, applied: null, assignment: 'Clerk', tellerNumber: 0, suggestedNumber: 4, ...extra,
})
let rows: AccessRequest[] = []
vi.mock('./api/departments', () => ({ getDepartments: async () => ({ departments: [{ id: 2, name: 'Main office', disabled: false }, { id: 5, name: 'Closed branch', disabled: true }] }) }))
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getAccessRequests: async () => rows,
  decideAccessRequest: (...a: unknown[]) => decide(...a),
}))

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } }, mutationCache: noticeMutationCache() })
  render(<QueryClientProvider client={qc}><AppThemeProvider><AccessRequestsPage /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => { decide.mockReset(); rows = [] })

describe('Access requests', () => {
  it('approves a transaction right, saying what it changes', async () => {
    rows = [req(1, {})]
    decide.mockResolvedValue({ ...rows[0], status: 'APPROVED', applied: 'New on Cash Receipt (type 10) given' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/gets New on this transaction type, and nothing else/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(1, true, null, null, null, null))
    expect(await screen.findByText(/Approved: New on Cash Receipt \(type 10\) given/)).toBeInTheDocument()
  })

  it('asks for a teller number when approving a cash drawer, suggesting the next free one', async () => {
    rows = [req(2, { kind: 'DRAWER', trCode: null, what: 'A cash drawer (Teller assignment and a teller number)' })]
    decide.mockResolvedValue({ ...rows[0], status: 'APPROVED', applied: 'Cash drawer: teller number 4, assignment Clerk,Teller' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText(/Teller number/)).toHaveValue('4')
    expect(within(dialog).getByText(/teller number 4 and Teller added to the current assignment \(now Clerk\)/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(2, true, null, 4, null, null))
  })

  it('gives a drawer number in place of a teller number that is not one of the cash drawers', async () => {
    rows = [req(4, { kind: 'DRAWER', trCode: null, what: 'A cash drawer', assignment: 'Teller', tellerNumber: 1, suggestedNumber: 32 })]
    decide.mockResolvedValue({ ...rows[0], status: 'APPROVED', applied: 'Cash drawer: teller number 32' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText(/Teller number/)).toHaveValue('32')
    expect(within(dialog).getByText(/teller number 32 \(their 1 is not a cash drawer\)/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(4, true, null, 32, null, null))
  })

  it('rejects only with a reason', async () => {
    rows = [req(3, {})]
    decide.mockResolvedValue({ ...rows[0], status: 'REJECTED' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Reject…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Reject' })).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Not a teller')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(3, false, 'Not a teller', null, null, null))
  })

  it('does not offer to decide one’s own request', async () => {
    rows = [req(4, { username: 'boss' })]
    show()
    expect(await screen.findByText(/another administrator decides it/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve…' })).not.toBeInTheDocument()
  })

  it('gives a department only once one is chosen, from those switched on', async () => {
    rows = [req(5, { kind: 'DEPARTMENT', trCode: null, what: 'A department on the account' })]
    decide.mockResolvedValue({ ...rows[0], status: 'APPROVED', applied: 'Department 2 (Main office) set' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Department/ }))
    expect(screen.queryByRole('option', { name: /Closed branch/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('option', { name: '2 · Main office' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(5, true, null, null, 2, null))
  })

  it('gives a role only once one of those asked for is chosen', async () => {
    rows = [req(6, { kind: 'ROLE', trCode: null, what: 'The Accountant or Bookkeeper role', roles: ['ACCOUNTANT', 'BOOKKEEPER'] })]
    decide.mockResolvedValue({ ...rows[0], status: 'APPROVED', applied: 'Role Bookkeeper given' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Role/ }))
    await userEvent.click(screen.getByRole('option', { name: 'Bookkeeper' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decide).toHaveBeenCalledWith(6, true, null, null, null, 'BOOKKEEPER'))
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobRole } from './api'
import JobRolesPage from './JobRolesPage'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

let roles: JobRole[] = []
const save = vi.fn(async (..._a: unknown[]) => ({}))
const usual = vi.fn(async () => [])
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  listJobRoles: async () => roles,
  getJobRoleChoices: async () => ({
    switches: [{ column: 'AccessCanAccessFrontOffice', label: 'Front office', section: 'Front office and limits' }, { column: 'AccessIsHeadCashier', label: 'Head cashier', section: 'Assignment and cash drawer' }],
    types: [{ code: 10, name: 'Cash Receipt' }, { code: 21, name: 'Cash Voucher' }],
  }),
  saveJobRole: (...a: unknown[]) => save(...a),
  addUsualJobRoles: () => usual(),
}))

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><JobRolesPage /><Notices /></AppThemeProvider></QueryClientProvider>)

describe('Settings > Roles', () => {
  beforeEach(() => { roles = []; save.mockClear(); usual.mockClear() })

  it('offers the usual roles when there are none', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Add the usual roles' }))
    expect(usual).toHaveBeenCalled()
  })

  it('adds a role from its settings and transaction types', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'New role' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Teller')
    expect(within(dialog).getByRole('button', { name: 'Add' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Front office' }))
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'New: Cash Receipt' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith('TELLER', { name: 'Teller', note: null, switches: ['AccessCanAccessFrontOffice'], rights: [{ code: 10, column: 'CAN_NEW' }], conflicts: [], reason: null }))
  })

  it('asks why before a role is changed, and says what each one gives', async () => {
    roles = [
      { code: 'TELLER', name: 'Teller', note: null, switches: ['AccessCanAccessFrontOffice'], rights: [], conflicts: [], holders: ['ben', 'cy'], changedBy: 'ana', changedAt: '2026-12-17' },
      { code: 'HEAD_CASHIER', name: 'Head cashier', note: null, switches: ['AccessIsHeadCashier'], rights: [], conflicts: [], holders: [], changedBy: 'ana', changedAt: '2026-12-17' },
    ]
    show()
    expect(await screen.findByText('Front office')).toBeInTheDocument()
    expect(screen.getAllByText('No transaction types yet')).toHaveLength(2)
    expect(screen.getByText('Held by 2')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit Teller' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Head cashier' }))
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Not with: Head cashier' }))
    expect(within(dialog).getByText(/reaches the 2 people who hold it/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText(/Reason for the change/), 'they count the drawers too')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith('TELLER', expect.objectContaining({ switches: ['AccessCanAccessFrontOffice', 'AccessIsHeadCashier'], conflicts: ['HEAD_CASHIER'], reason: 'they count the drawers too' })))
  })
})

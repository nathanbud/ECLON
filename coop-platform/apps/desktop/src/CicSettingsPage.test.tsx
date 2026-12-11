import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CicKey } from './api/cic'
import type { Policies, Policy } from './api/policies'
import CicSettingsPage from './CicSettingsPage'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

const api = vi.hoisted(() => ({ getCicKey: vi.fn(), setCicKey: vi.fn(), getPolicies: vi.fn(), changePolicy: vi.fn() }))
vi.mock('./api/cic', async (orig) => ({ ...(await orig<typeof import('./api/cic')>()), getCicKey: api.getCicKey, setCicKey: api.setCicKey }))
vi.mock('./api/policies', async (orig) => ({ ...(await orig<typeof import('./api/policies')>()), getPolicies: api.getPolicies, changePolicy: api.changePolicy }))

const KEY: CicKey = { setUp: true, ready: true, fingerprint: '1239 76DD DBCB 1CA4 7755 049C 0029 B497 9C4F F906', userIds: 'CIC <cic@example.invalid>', created: '2026-01-01', expires: null, expired: false, addedBy: 'boss', addedAt: '2026-12-11T10:00:00' }
const code = (value: string | null): Policy => ({
  key: 'cic.provider_code', group: 'CIC', label: 'Provider code the CIC assigned', kind: 'TEXT', help: 'From the CIC.', value, valueName: null, start: null, chosen: value != null,
  min: null, max: null, approval: false, superAdmin: false, updatedBy: value ? 'boss' : null, updatedAt: value ? '2026-12-11T10:00:00' : null, pending: null,
})
const policies = (value: string | null): Policies => ({ policies: [code(value)], types: [], superAdmin: false, approvalsSetUp: true, user: 'boss' })

function show(value: string | null = null, key: CicKey = { setUp: true, ready: false }) {
  api.getPolicies.mockResolvedValue(policies(value))
  api.getCicKey.mockResolvedValue(key)
  const onOpen = vi.fn()
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><CicSettingsPage onOpen={onOpen} /><Notices /></AppThemeProvider></QueryClientProvider>)
  return onOpen
}

describe('CicSettingsPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('says what is not set yet', async () => {
    show()
    expect(await screen.findByText('Not set: a CIC batch cannot be made')).toBeInTheDocument()
    expect(await screen.findByText('Not set: the file cannot be encrypted for sending')).toBeInTheDocument()
  })

  it('sets the provider code in capitals, with a reason, and refuses one that is not as the CIC gives it', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Set the provider code' }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByRole('textbox', { name: 'Provider code' })
    await userEvent.type(field, 'co-88')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Letter from the CIC')
    expect(within(dialog).getByText(/3 to 20 capital letters and digits/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.clear(field)
    await userEvent.type(field, 'co008840')
    expect(field).toHaveValue('CO008840')
    api.changePolicy.mockResolvedValue(policies('CO008840'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(api.changePolicy).toHaveBeenCalledWith('cic.provider_code', 'CO008840', 'Letter from the CIC')
    expect(await screen.findByText(/Provider code saved: CO008840/)).toBeInTheDocument()
  })

  it('shows the key in use and replaces it with a pasted one', async () => {
    show('CO008840', KEY)
    expect(await screen.findByText(KEY.fingerprint as string)).toBeInTheDocument()
    expect(screen.getByText('CO008840')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Save key' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByRole('textbox', { name: 'CIC public key' }), 'KEY TEXT')
    api.setCicKey.mockResolvedValue(KEY)
    await userEvent.click(save)
    expect(api.setCicKey).toHaveBeenCalledWith('KEY TEXT')
    expect(await screen.findByText(/CIC key saved/)).toBeInTheDocument()
  })

  it('opens CIC submission', async () => {
    const onOpen = show('CO008840', KEY)
    await userEvent.click(await screen.findByRole('button', { name: 'Open CIC submission' }))
    expect(onOpen).toHaveBeenCalledWith('cic')
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUser, UserProfile } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import UserProfileDialog from './UserProfileDialog'

const bool = (label: string, key: string, raw: string) => ({ label, key, raw, value: raw === '1' ? 'Yes' : 'No', kind: 'bool', editable: true })
const PROFILE = {
  username: 'ben', name: 'Ben Reyes', enabled: true, hasPassword: true, roles: [], canEdit: true, editNote: null,
  tabs: { transactions: [{ title: 'Front office and limits', fields: [bool('Front office', 'AccessCanAccessFrontOffice', '0'), bool('Head cashier', 'AccessIsHeadCashier', '1')] }] },
} as unknown as UserProfile
const saveProfile = vi.fn(async (..._a: unknown[]) => ({ changed: 1 }))
const saveTypes = vi.fn(async (..._a: unknown[]) => ({ changed: 1 }))
const saveHeld = vi.fn(async (..._a: unknown[]) => [])
let tellerNotWith: string[] = []
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getUserProfile: async () => PROFILE,
  getUserTransactionTypes: async () => ({ columns: ['Find', 'New'], keys: ['CAN_FIND', 'CAN_NEW'], canEdit: true, editNote: null,
    rows: [{ code: 10, name: 'Cash Receipt', allowed: [false, false], shortCode: 'CR', group: 'Receipts', usedIn: null }] }),
  saveUserProfile: (...a: unknown[]) => saveProfile(...a),
  saveUserTransactionTypes: (...a: unknown[]) => saveTypes(...a),
  saveHeldJobRoles: (...a: unknown[]) => saveHeld(...a),
  listSingleHand: async () => [],
  listJobRoles: async () => [
    { code: 'TELLER', name: 'Teller', note: 'At the window', switches: ['AccessCanAccessFrontOffice'], rights: [{ code: 10, column: 'CAN_NEW' }], conflicts: tellerNotWith, holders: [], changedBy: 'ana', changedAt: '2026-12-17' },
    { code: 'HEAD_CASHIER', name: 'Head cashier', note: null, switches: ['AccessCanAccessFrontOffice', 'AccessIsHeadCashier'], rights: [], conflicts: [], holders: [], changedBy: 'ana', changedAt: '2026-12-17' },
  ],
}))
vi.mock('./session', () => ({ useMe: () => ({ username: 'ana', roles: [], admin: true, branchCode: 1 }) }))
const ben = { username: 'ben', name: 'BEN REYES', level: 'USER', enabled: true, canEdit: true, hasPassword: true, passwordState: 'ACTIVE', tempExpiresAt: null, roles: [] } as AdminUser

async function rolesTab() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider>
    <UserProfileDialog user={ben} onClose={() => {}} onSetPassword={() => {}} onNotice={() => {}} /><Notices />
  </AppThemeProvider></QueryClientProvider>)
  await userEvent.click(await screen.findByRole('tab', { name: 'Roles' }))
  return screen.findByRole('region', { name: 'Job roles' })
}
const bar = () => within(screen.getByRole('toolbar', { name: 'Account actions' }))

describe('job roles in a person’s Roles tab', () => {
  beforeEach(() => { saveProfile.mockClear(); saveTypes.mockClear(); saveHeld.mockClear(); tellerNotWith = [] })

  it('ticks a role to give its settings and transaction types, saved with Save', async () => {
    const card = await rolesTab()
    expect(await within(card).findByText('Teller')).toBeInTheDocument()
    await userEvent.click(bar().getByRole('button', { name: 'Edit' }))
    const teller = await within(card).findByRole('checkbox', { name: 'Job role: Teller' })
    expect(teller).not.toBeChecked()
    await userEvent.click(teller)
    expect(teller).toBeChecked()
    expect(within(card).getByRole('checkbox', { name: 'Job role: Head cashier' })).toBeChecked()
    await userEvent.click(bar().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveProfile).toHaveBeenCalledWith('ben', { AccessCanAccessFrontOffice: { from: '0', to: '1' } }))
    expect(saveTypes).toHaveBeenCalledWith('ben', [{ code: 10, column: 'CAN_NEW', allowed: true }])
    expect(saveHeld).toHaveBeenCalledWith('ben', ['TELLER'], null)
  })

  it('asks why before one person holds two roles that should be different people', async () => {
    tellerNotWith = ['HEAD_CASHIER']
    const card = await rolesTab()
    await userEvent.click(bar().getByRole('button', { name: 'Edit' }))
    await userEvent.click(await within(card).findByRole('checkbox', { name: 'Job role: Head cashier' }))
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Job role: Teller' }))
    expect(await within(card).findByText(/Teller and Head cashier should be different people/)).toBeInTheDocument()
    await userEvent.click(bar().getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Write why ben may hold Teller and Head cashier/)).toBeInTheDocument()
    expect(saveProfile).not.toHaveBeenCalled()
    await userEvent.type(within(card).getByLabelText(/Reason for holding both/), 'two staff only')
    await userEvent.click(bar().getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveHeld).toHaveBeenCalledWith('ben', ['TELLER', 'HEAD_CASHIER'], 'two staff only'))
  })

  it('unticking undoes the tick, keeping only what a role the person had or that was ticked still needs', async () => {
    const card = await rolesTab()
    await userEvent.click(bar().getByRole('button', { name: 'Edit' }))
    await userEvent.click(await within(card).findByRole('checkbox', { name: 'Job role: Teller' }))
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Job role: Teller' }))
    // Head cashier only looked ticked because Teller added Front office, so unticking Teller takes it away again: nothing left to save
    expect(within(card).getByRole('checkbox', { name: 'Job role: Head cashier' })).not.toBeChecked()
    expect(bar().getByRole('button', { name: 'Save' })).toBeDisabled()
    // ticked on purpose, Head cashier keeps Front office when Teller goes
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Job role: Head cashier' }))
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Job role: Teller' }))
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Job role: Teller' }))
    expect(within(card).getByRole('checkbox', { name: 'Job role: Head cashier' })).toBeChecked()
  })
})

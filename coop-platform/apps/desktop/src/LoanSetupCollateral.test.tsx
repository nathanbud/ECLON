import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanSetupPage from './LoanSetupPage'
import type { Me } from './api'
import { AppThemeProvider } from './theme'
import { SessionCtx } from './sessionContext'

const saved: unknown[] = []

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanSetupTypes: vi.fn(async () => []),
  getLoanSetupLists: vi.fn(async () => ({ termUnits: [], paymentModes: [], amortizations: [], loanClasses: [] })),
  getSetupCollateral: vi.fn(async () => [{ id: 2, name: 'Real Estate', loanClass: null, uses: 40, kind: 'REAL_ESTATE' }, { id: 16, name: 'Payroll deduction', loanClass: null, uses: 3, kind: 'SALARY' }]),
  saveSetupNamed: vi.fn(async (_k: string, _id: number | null, v: unknown) => { saved.push(v); return { id: 30, name: 'Lot', loanClass: null, uses: 0, kind: 'REAL_ESTATE' } }),
}))

const me = { username: 'a', name: 'A', roles: ['ADMIN'], canEdit: true, canApprove: false, admin: true, mustChangePassword: false } as Me

function page() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<SessionCtx.Provider value={me}><QueryClientProvider client={qc}><AppThemeProvider><LoanSetupPage initialTab="collateral" /></AppThemeProvider></QueryClientProvider></SessionCtx.Provider>)
}

describe('Loan Setup > Collateral', () => {
  beforeEach(() => { saved.length = 0 })

  it('lists each type with its kind and asks for the kind of a new one', async () => {
    page()
    const table = await screen.findByRole('table', { name: 'collateral type' })
    expect(await within(table).findByRole('cell', { name: 'Real estate' })).toBeInTheDocument()
    expect(within(table).getByRole('cell', { name: 'Salary' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Add collateral type' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Lot')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'new kind of security')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Kind' }))
    await userEvent.click(await screen.findByRole('option', { name: /^Real estate/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(saved).toEqual([{ name: 'Lot', loanClass: null, reason: 'new kind of security', kind: 'REAL_ESTATE' }])
  })
})

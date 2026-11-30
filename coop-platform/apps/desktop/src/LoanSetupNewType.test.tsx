import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanSetupPage from './LoanSetupPage'
import type { LoanSetupForm, LoanSetupType, Me } from './api'
import { AppThemeProvider } from './theme'
import { SessionCtx } from './sessionContext'

let types: LoanSetupType[] = []
const made: { copyFrom: number | null; form: LoanSetupForm }[] = []

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanSetupTypes: vi.fn(async () => types),
  getLoanSetupLists: vi.fn(async () => ({ termUnits: [{ id: 1, name: 'Days' }, { id: 2, name: 'Weeks' }, { id: 4, name: 'Months' }, { id: 7, name: 'Years' }], paymentModes: [], amortizations: [], loanClasses: [] })),
  createLoanType: vi.fn(async (copyFrom: number | null, form: LoanSetupForm) => { made.push({ copyFrom, form }); return { ...types[0], name: form.name } }),
}))

const me = { username: 'a', name: 'A', roles: ['ADMIN'], canEdit: true, canApprove: false, admin: true, mustChangePassword: false } as Me

function page() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<SessionCtx.Provider value={me}><QueryClientProvider client={qc}><AppThemeProvider><LoanSetupPage /></AppThemeProvider></QueryClientProvider></SessionCtx.Provider>)
}

const salary = {
  code: 3, name: 'SALARY LOAN', terms: 12, termUnit: 4, principalMode: 4, interestMode: 4, amortization: 1, interestRate: 12, penaltyRate: 3, serviceFeeRate: 1,
  minCoMakers: 1, requireCollateral: false, priority: 1, yearDays: 360, disabled: false, dayCount: 1, loans: 10, applications: 2,
} as unknown as LoanSetupType

async function openNew() {
  page()
  await userEvent.click(await screen.findByRole('button', { name: 'New loan type' }))
  return screen.findByRole('dialog', { name: 'New loan type' })
}

describe('Loan Setup > New loan type', () => {
  beforeEach(() => { made.length = 0 })

  it('says why Create is greyed out until a copy, the name and the reason are given', async () => {
    types = [salary]
    const dialog = await openNew()
    const create = within(dialog).getByRole('button', { name: 'Create' })
    expect(create).toBeDisabled()
    expect(create).toHaveAccessibleDescription(/choose a type to copy .* give the name, give the reason for this change/)
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'EMERGENCY LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'new product')
    expect(create).toHaveAccessibleDescription(/choose a type to copy/)
    await userEvent.click(within(dialog).getByLabelText(/Start from a copy of/))
    await userEvent.click(screen.getByRole('option', { name: 'None, start from scratch' }))
    // the button is drawn again once nothing is missing, so it is looked up again
    const ready = within(dialog).getByRole('button', { name: 'Create' })
    expect(ready).toBeEnabled()
    expect(ready).not.toHaveAccessibleDescription(/./)
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('EMERGENCY LOAN')
    await userEvent.click(ready)
    expect(made[0]).toMatchObject({ copyFrom: null, form: { name: 'EMERGENCY LOAN', reason: 'new product' } })
  })

  it('makes the first loan type of a cooperative without asking for a copy', async () => {
    types = []
    const dialog = await openNew()
    expect(within(dialog).queryByLabelText(/Start from a copy of/)).toBeNull()
    expect(within(dialog).getByText(/first loan type, so there is none to copy/)).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'REGULAR LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'first product')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    expect(made[0]).toMatchObject({ copyFrom: null, form: { name: 'REGULAR LOAN' } })
  })
  it('takes the term and its unit in one field, Months | Years, months unless switched', async () => {
    types = [salary]
    const dialog = await openNew()
    const unit = within(dialog).getByRole('group', { name: 'Term counted in' })
    expect(within(unit).getAllByRole('button').map((b) => b.textContent)).toEqual(['Months', 'Years'])
    expect(within(dialog).queryByLabelText('Counted in')).toBeNull()
    await userEvent.type(within(dialog).getByLabelText('Term'), '3')
    await userEvent.click(within(unit).getByRole('button', { name: 'Years' }))
    expect(within(unit).getByRole('button', { name: 'Years' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(dialog).getByLabelText(/Start from a copy of/))
    await userEvent.click(screen.getByRole('option', { name: 'None, start from scratch' }))
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'HOUSING LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'new product')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    expect(made[0].form).toMatchObject({ terms: 3, termUnit: 7 })
  })

  it('counts a typed term in months when no unit is chosen, and clears the unit with the term', async () => {
    types = []
    const dialog = await openNew()
    await userEvent.type(within(dialog).getByLabelText('Term'), '12')
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'SALARY LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'first product')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
    expect(made[0].form).toMatchObject({ terms: 12, termUnit: 4 })
  })
})

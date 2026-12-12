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
const netAdded: number[] = []

const typeOf = (over: Partial<LoanSetupType>): LoanSetupType => ({
  code: 3, name: 'SALARY LOAN', fullName: 'SALARY LOAN', terms: 12, termUnit: 4, principalMode: 4, interestMode: 4, amortization: 1, interestRate: 12, penaltyRate: 3,
  serviceFeeRate: 1, minCoMakers: 1, requireCollateral: false, priority: 1, yearDays: 360, disabled: false, loans: 10, applications: 2, unavailable: null, dayCount: 1,
  missingLinks: [], netProceeds: true, ...over,
})
const salary = typeOf({})

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanSetupTypes: vi.fn(async () => types),
  getLoanSetupLists: vi.fn(async () => ({ termUnits: [{ id: 1, name: 'Days' }, { id: 2, name: 'Weeks' }, { id: 4, name: 'Months' }, { id: 7, name: 'Years' }], paymentModes: [], amortizations: [], loanClasses: [] })),
  getLoanTypeAccounts: vi.fn(async () => []),
  getLoanDeductions: vi.fn(async () => []),
  getLoanDeductionOptions: vi.fn(async () => ({ memberTypes: [], charges: [] })),
  createLoanType: vi.fn(async (copyFrom: number | null, form: LoanSetupForm) => {
    made.push({ copyFrom, form })
    // a type made from scratch: no ledger links yet, and (here) no net proceeds line either
    const t = typeOf({ code: 40, name: form.name, missingLinks: copyFrom == null ? ['Principal · Current', 'Interest paid', 'Service fee', 'Penalty'] : [], netProceeds: copyFrom != null, loans: 0, applications: 0 })
    types = [...types, t]
    return t
  }),
  addNetProceedsLine: vi.fn(async (code: number) => {
    netAdded.push(code)
    types = types.map((t) => (t.code === code ? { ...t, netProceeds: true } : t))
    return types.find((t) => t.code === code)!
  }),
}))

const me = { username: 'a', name: 'A', roles: ['ADMIN'], canEdit: true, canApprove: false, admin: true, mustChangePassword: false } as Me

function page() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<SessionCtx.Provider value={me}><QueryClientProvider client={qc}><AppThemeProvider><LoanSetupPage /></AppThemeProvider></QueryClientProvider></SessionCtx.Provider>)
}

async function openNew() {
  page()
  await userEvent.click(await screen.findByRole('button', { name: 'New loan type' }))
  return screen.findByRole('dialog', { name: 'New loan type' })
}

const step = (dialog: HTMLElement, n: number) => within(within(dialog).getByRole('list', { name: 'Loan type setup' })).getByRole('button', { name: new RegExp(`^Step ${n},`) })

describe('Loan Setup > New loan type', () => {
  beforeEach(() => { made.length = 0; netAdded.length = 0 })

  it('says why Create is greyed out until a copy, the name and the reason are given', async () => {
    types = [salary]
    const dialog = await openNew()
    const create = within(dialog).getByRole('button', { name: 'Create and continue' })
    expect(create).toBeDisabled()
    expect(create).toHaveAccessibleDescription(/choose a type to copy .* give the name, give the reason for this change/)
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'EMERGENCY LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'new product')
    expect(create).toHaveAccessibleDescription(/choose a type to copy/)
    await userEvent.click(within(dialog).getByLabelText(/Start from a copy of/))
    await userEvent.click(screen.getByRole('option', { name: 'None, start from scratch' }))
    // the button is drawn again once nothing is missing, so it is looked up again
    const ready = within(dialog).getByRole('button', { name: 'Create and continue' })
    expect(ready).toBeEnabled()
    expect(ready).not.toHaveAccessibleDescription(/./)
    await userEvent.click(ready)
    expect(made[0]).toMatchObject({ copyFrom: null, form: { name: 'EMERGENCY LOAN', reason: 'new product' } })
  })

  it('shows the three steps, with ledger accounts and deductions waiting until the type exists', async () => {
    types = [salary]
    const dialog = await openNew()
    expect(step(dialog, 1)).toHaveAttribute('aria-current', 'step')
    expect(step(dialog, 2)).toBeDisabled()
    expect(step(dialog, 2)).toHaveAccessibleName(/Ledger accounts: After it is created/)
    expect(step(dialog, 3)).toBeDisabled()
  })

  it('moves a type made from scratch on to its ledger accounts, then deductions, and says what it still needs', async () => {
    types = []
    const dialog = await openNew()
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'REGULAR LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'first product')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create and continue' }))
    expect(made[0]).toMatchObject({ copyFrom: null, form: { name: 'REGULAR LOAN' } })

    const open = await screen.findByRole('dialog', { name: 'REGULAR LOAN' })
    expect(step(open, 1)).toHaveAccessibleName(/Setup/)
    expect(step(open, 2)).toHaveAttribute('aria-current', 'step')
    expect(step(open, 2)).toHaveAccessibleName(/4 of 4 still needed/)
    expect(within(open).getByText(/Still needed: Principal · Current, Interest paid, Service fee, Penalty/)).toBeInTheDocument()
    expect(within(open).getByText(/Needs ledger accounts for .* and the net proceeds line/)).toBeInTheDocument()

    await userEvent.click(within(open).getByRole('button', { name: 'Continue' }))
    expect(step(open, 3)).toHaveAttribute('aria-current', 'step')
    expect(within(open).queryByRole('button', { name: 'Done' })).toBeNull()
    expect(within(open).getByRole('button', { name: 'Finish later' })).toBeInTheDocument()
    await userEvent.click(within(open).getByRole('button', { name: 'Add the net proceeds line' }))
    expect(netAdded).toEqual([40])
    expect(await within(open).findByText(/Ends with net proceeds/)).toBeInTheDocument()
    await userEvent.click(within(open).getByRole('button', { name: 'Back' }))
    expect(step(open, 2)).toHaveAttribute('aria-current', 'step')
  })

  it('marks a type that is not complete Needs setup, and opens it on the step it needs', async () => {
    types = [salary, typeOf({ code: 9, name: 'CAR LOAN', missingLinks: ['Penalty'] })]
    page()
    const row = await screen.findByRole('row', { name: 'Edit CAR LOAN' })
    expect(within(row).getByText('Needs setup')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: 'Edit SALARY LOAN' })).queryByText('Needs setup')).toBeNull()
    await userEvent.click(row)
    const open = await screen.findByRole('dialog', { name: 'CAR LOAN' })
    expect(step(open, 2)).toHaveAttribute('aria-current', 'step')
    expect(step(open, 2)).toHaveAccessibleName(/1 of 4 still needed/)
    expect(step(open, 3)).toHaveAccessibleName(/Ends with net proceeds/)
  })

  it('takes the term and its unit in one field, Months | Years, months unless switched', async () => {
    types = [salary]
    const dialog = await openNew()
    const unit = within(dialog).getByRole('group', { name: 'Term counted in' })
    expect(within(unit).getAllByRole('button').map((b) => b.textContent)).toEqual(['Months', 'Years'])
    await userEvent.type(within(dialog).getByLabelText('Term'), '3')
    await userEvent.click(within(unit).getByRole('button', { name: 'Years' }))
    await userEvent.click(within(dialog).getByLabelText(/Start from a copy of/))
    await userEvent.click(screen.getByRole('option', { name: 'None, start from scratch' }))
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'HOUSING LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'new product')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create and continue' }))
    expect(made[0].form).toMatchObject({ terms: 3, termUnit: 7 })
  })

  it('counts a typed term in months when no unit is chosen', async () => {
    types = []
    const dialog = await openNew()
    await userEvent.type(within(dialog).getByLabelText('Term'), '12')
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'SALARY LOAN')
    await userEvent.type(within(dialog).getByLabelText(/Reason for this change/), 'first product')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create and continue' }))
    expect(made[0].form).toMatchObject({ terms: 12, termUnit: 4 })
  })
})

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanSetupPage, { NewLoanTypePage } from './LoanSetupPage'
import { openNewLoanTypeWindow } from './detachedWindow'
import { unsavedWork } from './leaveGuard'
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
  changeLoanTypeLink: vi.fn(async () => []),
  addLoanTypeLink: vi.fn(async () => []),
  addLoanDeduction: vi.fn(async () => []),
  getLoanTypeAccountPlan: vi.fn(async () => []),
  getChart: vi.fn(async () => [
    { code: '1011001', name: 'Salary loan - current', type: 1, summary: false, disabled: false },
    { code: '1011002', name: 'Car loan - current', type: 1, summary: false, disabled: false },
    { code: '1010000', name: 'Loans receivable', type: 1, summary: true, disabled: false },
    { code: '4010101', name: 'Interest income', type: 4, summary: false, disabled: false },
  ]),
  getLoanDeductionOptions: vi.fn(async () => ({ memberTypes: [{ classId: 31, typeCode: 1, name: 'Paid up Share Cap' }], charges: [] })),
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

const closeWindow = vi.fn()
const announced = vi.fn()
// false: no window could be opened, so New loan type shows as a pop-up over the list (most tests here); the window itself is tested below
vi.mock('./detachedWindow', async (orig) => ({ ...(await orig<typeof import('./detachedWindow')>()), openNewLoanTypeWindow: vi.fn(() => false), closeThisWindow: () => closeWindow(), announceLoanTypesSaved: () => announced() }))

const me = { username: 'a', name: 'A', roles: ['ADMIN'], canEdit: true, canApprove: false, admin: true, mustChangePassword: false } as Me

function page(what = <LoanSetupPage />) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<SessionCtx.Provider value={me}><QueryClientProvider client={qc}><AppThemeProvider>{what}</AppThemeProvider></QueryClientProvider></SessionCtx.Provider>)
}

async function openNew() {
  page()
  await userEvent.click(await screen.findByRole('button', { name: 'New loan type' }))
  return screen.findByRole('dialog', { name: 'New loan type' })
}

const step = (dialog: HTMLElement, n: number) => within(within(dialog).getByRole('list', { name: 'Loan type setup' })).getByRole('button', { name: new RegExp(`^Step ${n},`) })

describe('Loan Setup > New loan type', () => {
  beforeEach(() => { made.length = 0; netAdded.length = 0 })

  it('asks first how it starts, Copy an existing loan type or Start blank, and shows the fields only after Continue', async () => {
    types = [salary]
    const dialog = await openNew()
    const how = within(dialog).getByRole('radiogroup', { name: 'How it starts' })
    expect(within(how).getByRole('radio', { name: 'Copy an existing loan type' })).toBeChecked()
    expect(within(how).getByLabelText('Copy from')).toHaveTextContent('SALARY LOAN')
    expect(within(dialog).queryByLabelText(/^Name/)).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Create and continue' })).toBeNull()
    await userEvent.click(within(how).getByRole('radio', { name: 'Start blank' }))
    expect(within(how).queryByLabelText('Copy from')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(within(dialog).getByText('Started blank')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Interest \(a year\)/)).toHaveValue(null)

    const create = within(dialog).getByRole('button', { name: 'Create and continue' })
    expect(create).toBeDisabled()
    expect(create).toHaveAccessibleDescription(/To create it, give the name\.$/)
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'EMERGENCY LOAN')
    expect(within(dialog).queryByLabelText(/Reason for this change/)).toBeNull() // adding asks no reason
    const ready = within(dialog).getByRole('button', { name: 'Create and continue' })
    expect(ready).toBeEnabled()
    await userEvent.click(ready)
    expect(made[0]).toMatchObject({ copyFrom: null, form: { name: 'EMERGENCY LOAN', reason: '', interestRate: null } })
  })

  it('a copy starts with that type\'s values, and Change how it starts goes back without losing the name', async () => {
    types = [salary]
    const dialog = await openNew()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(within(dialog).getByText('Copy of SALARY LOAN')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Interest \(a year\)/)).toHaveValue(12)
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'SALARY LOAN 2')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change how it starts' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('SALARY LOAN 2')
    expect(within(dialog).queryByLabelText(/Reason for this change/)).toBeNull() // adding asks no reason
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create and continue' }))
    expect(made[0]).toMatchObject({ copyFrom: 3, form: { name: 'SALARY LOAN 2', interestRate: 12 } })
  })

  it('guides the person: the chosen start has the cursor, then Name, and the next field to fill says so', async () => {
    types = [salary]
    const dialog = await openNew()
    const how = within(dialog).getByRole('radiogroup', { name: 'How it starts' })
    const radios = within(how).getAllByRole('radio')
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(['Start blank', 'Copy an existing loan type'])
    expect(within(how).getByRole('radio', { name: 'Copy an existing loan type' })).toHaveFocus()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    const name = within(dialog).getByLabelText(/^Name/)
    expect(name).toHaveFocus()
    expect(name).toHaveAccessibleDescription(/Next: type the name/)
    expect(within(dialog).queryByLabelText(/Reason for this change/)).toBeNull() // adding asks no reason
    await userEvent.type(name, 'SALARY LOAN 2')
    expect(name).not.toHaveAccessibleDescription(/Next/)
    expect(within(dialog).getByRole('button', { name: 'Create and continue' })).toBeEnabled()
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
    expect(within(dialog).queryByLabelText(/Reason for this change/)).toBeNull() // adding asks no reason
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
    await userEvent.click(step(open, 1))
    expect(within(open).getByLabelText(/Reason for this change/)).toBeInTheDocument() // a saved type does ask
    await userEvent.click(step(open, 2))
    expect(step(open, 2)).toHaveAccessibleName(/1 of 4 still needed/)
    expect(step(open, 3)).toHaveAccessibleName(/Ends with net proceeds/)
  })

  it('marks the ledger accounts a copy brought that only the type copied posts to, Check in amber with words', async () => {
    const { getLoanTypeAccounts } = await import('./api')
    vi.mocked(getLoanTypeAccounts).mockResolvedValue([
      { event: 11, what: 'Principal', status: 11, statusName: 'Current', account: '1011001', accountName: 'Salary loan - current', accountActive: true, remarks: null, removable: false, sharedWith: 1, copiedFromAlone: 'SALARY LOAN' },
      { event: 23, what: 'Interest paid', status: null, statusName: null, account: '4010101', accountName: 'Interest income', accountActive: true, remarks: null, removable: false, sharedWith: 6, copiedFromAlone: null },
    ])
    types = [salary, typeOf({ code: 9, name: 'CAR LOAN', missingLinks: ['Penalty'] })]
    page()
    await userEvent.click(await screen.findByRole('row', { name: 'Edit CAR LOAN' }))
    const open = await screen.findByRole('dialog', { name: 'CAR LOAN' })
    const table = await within(open).findByRole('table', { name: 'Ledger accounts of this loan type' })
    expect(within(open).getByText(/1 account was copied from SALARY LOAN, which alone posts there/)).toBeInTheDocument()
    const [own, shared] = within(table).getAllByRole('row').slice(1)
    expect(own).toHaveAttribute('data-check', 'true')
    expect(within(own).getByText(/Check: only SALARY LOAN also posts here/)).toBeInTheDocument()
    expect(within(own).getByRole('button', { name: 'Change Principal · Current, only SALARY LOAN also posts there' })).toBeInTheDocument()
    expect(shared).not.toHaveAttribute('data-check')
    expect(within(shared).getByText('Shared with 6 other loan types')).toBeInTheDocument()

    // Change gives a list, not a typed number: F2 shows the posting accounts of the same kind (assets here, no heading, no income account)
    await userEvent.click(within(own).getByRole('button', { name: /^Change Principal/ }))
    const field = within(own).getByRole('combobox', { name: 'New account' })
    // Save waits for a different account, and says so
    expect(within(own).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(within(own).getByRole('button', { name: 'Save' })).toHaveAccessibleDescription(/Choose a different account/)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    field.focus()
    await userEvent.keyboard('{F2}')
    const list = await screen.findByRole('listbox')
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['1011001Salary loan - current', '1011002Car loan - current'])
    await userEvent.click(within(list).getByRole('option', { name: /1011002/ }))
    expect(field).toHaveValue('1011002 Car loan - current')
    // Save asks the reason in a dialog that says what changes, then saves
    await userEvent.click(within(own).getByRole('button', { name: 'Save' }))
    const ask = await screen.findByRole('dialog', { name: 'Change Principal · Current' })
    expect(ask).toHaveTextContent('New postings go to 1011002 Car loan - current instead of 1011001 Salary loan - current')
    await userEvent.type(within(ask).getByRole('textbox', { name: 'Reason' }), 'own account for car loans')
    await userEvent.click(within(ask).getByRole('button', { name: 'Save' }))
    const { changeLoanTypeLink } = await import('./api')
    expect(changeLoanTypeLink).toHaveBeenCalledWith(9, { event: 11, status: 11, account: '1011002', reason: 'own account for car loans' })
    vi.mocked(getLoanTypeAccounts).mockResolvedValue([])
  })

  it('takes the term and its unit in one field, Months | Years, months unless switched', async () => {
    types = [salary]
    const dialog = await openNew()
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Start blank' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    const unit = within(dialog).getByRole('group', { name: 'Term counted in' })
    expect(within(unit).getAllByRole('button').map((b) => b.textContent)).toEqual(['Months', 'Years'])
    await userEvent.type(within(dialog).getByLabelText('Term'), '3')
    await userEvent.click(within(unit).getByRole('button', { name: 'Years' }))
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'HOUSING LOAN')
    expect(within(dialog).queryByLabelText(/Reason for this change/)).toBeNull() // adding asks no reason
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create and continue' }))
    expect(made[0].form).toMatchObject({ terms: 3, termUnit: 7 })
  })

  it('counts a typed term in months when no unit is chosen', async () => {
    types = []
    const dialog = await openNew()
    await userEvent.type(within(dialog).getByLabelText('Term'), '12')
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'SALARY LOAN')
    expect(within(dialog).queryByLabelText(/Reason for this change/)).toBeNull() // adding asks no reason
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create and continue' }))
    expect(made[0].form).toMatchObject({ terms: 12, termUnit: 4 })
  })

  it('opens in a window of its own, with no pop-up over the list', async () => {
    types = [salary]
    vi.mocked(openNewLoanTypeWindow).mockReturnValueOnce(true)
    page()
    await userEvent.click(await screen.findByRole('button', { name: 'New loan type' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('the pop-up stays open, with what was typed, on a click outside it', async () => {
    types = []
    const dialog = await openNew()
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'CALAMITY LOAN')
    await userEvent.click(document.querySelector('.MuiDialog-container')!)
    expect(screen.getByRole('dialog', { name: 'New loan type' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('CALAMITY LOAN')
  })

  it('the window goes from the first step to the last, guards what is typed, and tells the list', async () => {
    types = [salary]
    closeWindow.mockClear(); announced.mockClear()
    page(<NewLoanTypePage />)
    const main = await screen.findByRole('main', { name: 'New loan type' })
    await userEvent.click(within(main).getByRole('radio', { name: 'Start blank' }))
    await userEvent.click(within(main).getByRole('button', { name: 'Continue' }))
    expect(unsavedWork()).toBeNull()
    await userEvent.type(within(main).getByLabelText(/^Name/), 'CALAMITY LOAN')
    expect(unsavedWork()).toBe('The new loan type has not been created yet.')
    await userEvent.click(within(main).getByRole('button', { name: 'Create and continue' }))
    const made = await screen.findByRole('main', { name: 'CALAMITY LOAN' })
    expect(step(made, 2)).toHaveAttribute('aria-current', 'step')
    expect(unsavedWork()).toBeNull()
    expect(announced).toHaveBeenCalled()

    // still being added: no step asks a reason, and the audit log is told why
    const { addLoanTypeLink, addLoanDeduction } = await import('./api')
    expect(within(made).queryByLabelText(/Reason/)).toBeNull()
    await userEvent.click(within(made).getByRole('combobox', { name: 'Add a link' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Penalty / fines' }))
    await userEvent.type(within(made).getByRole('combobox', { name: 'Account' }), '4010101')
    await userEvent.tab()
    await userEvent.click(within(made).getByRole('button', { name: 'Add' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(addLoanTypeLink).toHaveBeenCalledWith(40, { event: 41, status: null, account: '4010101', reason: 'Set up while adding the loan type' })
    await userEvent.click(within(made).getByRole('button', { name: 'Continue' }))
    expect(within(made).queryByLabelText(/Reason/)).toBeNull()
    await userEvent.click(await within(made).findByRole('button', { name: 'Add a deduction' }))
    await userEvent.type(within(made).getByLabelText(/^Description/), 'CBU')
    await userEvent.click(within(made).getByLabelText(/^Kind of account/))
    await userEvent.click(await screen.findByRole('option', { name: 'Paid up Share Cap' }))
    await userEvent.click(within(made).getByRole('button', { name: 'Add deduction' }))
    expect(addLoanDeduction).toHaveBeenCalledWith(40, expect.objectContaining({ description: 'CBU', reason: 'Set up while adding the loan type' }))
    await userEvent.click(step(made, 1))
    expect(within(made).queryByLabelText(/Reason/)).toBeNull()
    expect(within(made).getByRole('button', { name: 'Save' })).toBeEnabled()
    await userEvent.click(step(made, 3))
    await userEvent.click(within(made).getByRole('button', { name: 'Finish later' }))
    expect(closeWindow).toHaveBeenCalledOnce()
  })
})

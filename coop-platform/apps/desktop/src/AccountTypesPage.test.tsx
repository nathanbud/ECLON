import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountTypesPage from './AccountTypesPage'
import type { AccountType, AccountTypeClass, AccountTypeLink, ChartAccount } from './api'
import { AppThemeProvider } from './theme'

const list = vi.fn()
const links = vi.fn()
const update = vi.fn()
const create = vi.fn()
const move = vi.fn()
const chart = vi.fn()
const first = vi.fn()
const addLink = vi.fn()
const linkOptions = vi.fn()
const drawers = vi.fn()
const addDrawer = vi.fn()
const delCheck = vi.fn()
const del = vi.fn()
const suggest = vi.fn()
const cashSetup = vi.fn()
const setUpCash = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getAccountTypes: () => list(),
  getAccountTypeLinks: (c: number, t: number) => links(c, t),
  updateAccountType: (c: number, t: number, f: unknown) => update(c, t, f),
  createAccountTypeWithLinks: (c: number, from: number, f: unknown, links: unknown) => create(c, from, f, links),
  changeAccountTypeLink: (...a: unknown[]) => move(...a),
  getChart: () => chart(),
  createBlankAccountType: (c: number, f: unknown, l: unknown) => first(c, f, l),
  addAccountTypeLink: (...a: unknown[]) => addLink(...a),
  getAccountTypeLinkOptions: (c: number) => linkOptions(c),
  getCashDrawers: () => drawers(),
  addCashDrawer: (...a: unknown[]) => addDrawer(...a),
  checkAccountTypeDelete: (c: number, t: number) => delCheck(c, t),
  deleteAccountType: (...a: unknown[]) => del(...a),
  getLinkSuggestions: (...a: unknown[]) => suggest(...a),
  getCashSetup: () => cashSetup(),
  setUpCash: (...a: unknown[]) => setUpCash(...a),
}))

const type = (classId: number, code: number, name: string, extra: Partial<AccountType> = {}): AccountType =>
  ({ classId, code, name, fullName: name, priority: 99, interestRate: null, minBalance: null, maxBalance: null, dormantAfterMonths: null, disabled: false, accounts: null, links: 3, ...extra })
const classes: AccountTypeClass[] = [
  { id: 11, name: 'Cash and COCI', managed: 'CASH', fields: [], types: [type(11, 1, 'Cash-on-Hand')] },
  { id: 12, name: 'Loans Receivable', managed: 'LOAN_SETUP', fields: [], types: [type(12, 21, 'Salary Loan')] },
  { id: 22, name: 'Savings Deposit', managed: 'EDIT', fields: ['interestRate', 'minBalance', 'maxBalance', 'dormantAfterMonths'], types: [type(22, 1, 'SD - Regular', { interestRate: 1, minBalance: 500, dormantAfterMonths: 24, accounts: 37705 }), type(22, 2, 'SD- Associate', { interestRate: 0.25, minBalance: 500, accounts: 8467 })] },
  { id: 26, name: 'Accts Payable', managed: 'EDIT', fields: [], types: [type(26, 99, 'Other Payable', { accounts: 12 })] },
  { id: 14, name: 'Misc. Asset', managed: 'EDIT', fields: [], types: [] },
]
const sdLinks: AccountTypeLink[] = [
  { event: 11, what: 'Deposit balance', number: 15, statusName: 'Active', account: '2010101', accountName: 'Savings deposits', accountActive: true, removable: true, sharedWith: 0 },
  { event: 75, what: 'Accrued interest payable', number: 99, statusName: null, account: '2011603', accountName: 'Interest payable', accountActive: true, removable: true, sharedWith: 3 },
]
const acct = (code: string, name: string, t: number, summary = false): ChartAccount => ({ code, name, type: t, typeName: null, summary, parent: null, disabled: false, glOnly: false, hasChildren: false, inUse: false, normalBalance: 'D', contra: false, description: null })

function show(kind?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><AccountTypesPage kind={kind} /></AppThemeProvider></QueryClientProvider>)
}

describe('Account types', () => {
  beforeEach(() => {
    for (const f of [list, links, update, create, move, chart, first, addLink, linkOptions, drawers, addDrawer, delCheck, del, suggest, cashSetup, setUpCash]) f.mockReset()
    suggest.mockResolvedValue([])
    cashSetup.mockResolvedValue({ missing: [], types: [1, 2, 3, 97], fixed: [], ready: true })
    list.mockResolvedValue(classes)
    links.mockResolvedValue(sdLinks)
    chart.mockResolvedValue([acct('201', 'DEPOSITS', 2, true), acct('2010101', 'Savings deposits', 2), acct('2010106', 'Savings - Kaya', 2), acct('412', 'Service fee', 4)])
  })

  it('lists the types by class and opens the first one that can be changed, with its ledger accounts', async () => {
    show()
    const nav = await screen.findByRole('navigation', { name: 'Account types by class' })
    expect(await within(nav).findByText('Savings Deposit')).toBeInTheDocument()
    expect(within(nav).getByText('Misc. Asset')).toBeInTheDocument() // a class with no types is listed, to add its first one
    expect(await screen.findByRole('heading', { name: 'SD - Regular' })).toBeInTheDocument()
    expect(screen.getByText(/37,705 accounts/)).toBeInTheDocument()
    expect(screen.getByLabelText('Interest rate (% a year)')).toHaveValue('1')
    expect(screen.getByLabelText('Minimum balance')).toHaveValue('500')
    expect(screen.getByLabelText('Maximum balance')).toHaveValue('')
    expect(screen.getByLabelText('Dormant after (months)')).toHaveValue('24')
    const table = await screen.findByRole('table', { name: 'Ledger accounts' })
    expect(await within(table).findByText('Deposit balance')).toBeInTheDocument()
    expect(within(table).getByText('Active')).toBeInTheDocument()
    expect(links).toHaveBeenCalledWith(22, 1)
  })

  it('opened on a product kind from Settings, lists only that kind of account, under its own title', async () => {
    show('deposits')
    expect(await screen.findByRole('heading', { name: 'Savings and deposit products' })).toBeInTheDocument()
    const nav = await screen.findByRole('navigation', { name: 'Account types by class' })
    expect(await within(nav).findByText('Savings Deposit')).toBeInTheDocument()
    for (const other of ['Cash and COCI', 'Loans Receivable', 'Accts Payable', 'Misc. Asset']) expect(within(nav).queryByText(other)).toBeNull()
  })

  it('lists share capital first among the savings and deposit products', async () => {
    list.mockResolvedValue([...classes, { id: 31, name: 'Share Capital', managed: 'EDIT', fields: [], types: [type(31, 1, 'Paid-up Common')] }])
    show('deposits')
    const nav = await screen.findByRole('navigation', { name: 'Account types by class' })
    await within(nav).findByText('Share Capital')
    const headings = within(nav).getAllByText(/^(Share Capital|Savings Deposit)$/).map((e) => e.textContent)
    expect(headings).toEqual(['Share Capital', 'Savings Deposit'])
  })

  it('says so when the database has none of a product kind', async () => {
    show('shares')
    expect(await screen.findByText('This database has none of these accounts set up.')).toBeInTheDocument()
  })

  it('saves a new rate only after a reason is given, saying what changes', async () => {
    update.mockImplementation(async (_c: number, _t: number, f: { interestRate: number }) => type(22, 1, 'SD - Regular', { interestRate: f.interestRate, minBalance: 500 }))
    show()
    const user = userEvent.setup()
    const rate = await screen.findByLabelText('Interest rate (% a year)')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled() // nothing changed yet
    await user.clear(rate)
    await user.type(rate, '1.75')
    await user.click(save)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Changing: interest rate from 1 to 1.75 percent.')).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Save' })
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/Reason/), 'Board resolution 12')
    await user.click(confirm)
    await waitFor(() => expect(update).toHaveBeenCalledWith(22, 1, { name: 'SD - Regular', fullName: '', priority: 99, interestRate: 1.75, minBalance: 500, maxBalance: null, dormantAfterMonths: 24, disabled: false, reason: 'Board resolution 12' }))
    expect(await screen.findByText('0001 SD - Regular was saved.')).toBeInTheDocument()
  })

  it('shows loan types for reference only and points to Loan Setup', async () => {
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByText('Salary Loan'))
    expect(await screen.findByText(/Loan types are kept in Settings > Products > Loan products/)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Name/)).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^New type in Loans/ })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument())
  })

  it('offers only the settings the class has', async () => {
    show()
    await userEvent.click(await screen.findByText('Other Payable'))
    expect(await screen.findByRole('heading', { name: 'Other Payable' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Interest rate (% a year)')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Minimum balance')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Order in lists')).not.toBeInTheDocument()
  })

  it('adds a type on the right side in numbered steps, showing the accounts it will post to before it is added', async () => {
    create.mockResolvedValue(type(22, 9, 'SD - Youth', { interestRate: 1, minBalance: 500, accounts: 0 }))
    chart.mockResolvedValue([acct('2010101', 'Savings deposits', 2), acct('2010106', 'Savings - Kaya', 2), acct('412', 'Service fee', 4)])
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New type in Savings Deposit' }))
    const form = await screen.findByRole('group', { name: 'New savings deposit type' })
    expect(screen.queryByRole('dialog')).toBeNull() // not a pop-up
    const how = within(form).getByRole('radiogroup', { name: 'How it starts' })
    expect(within(how).getByRole('radio', { name: 'Copy an existing type' })).toBeChecked() // copying is a choice, not a step
    for (const step of ['Name and settings', 'Ledger accounts it will post to']) expect(within(form).getByRole('region', { name: step })).toBeInTheDocument()
    const add = within(form).getByRole('button', { name: 'Add type' })
    expect(add).toBeDisabled()
    expect(within(form).getByText('To add it, give a name.')).toBeInTheDocument()
    expect(within(form).queryByLabelText(/^Reason/)).toBeNull()
    // the copied accounts are shown, and one is pointed elsewhere before adding
    const links = await within(form).findByRole('table', { name: 'Ledger accounts it will post to' })
    expect(links).toHaveTextContent('2010101')
    // an account only the copied type posts to is marked to check (amber, and said in words); a shared one is not
    expect(within(form).getByText(/1 account is used by 0001 SD - Regular alone/)).toBeInTheDocument()
    const [own, shared] = within(links).getAllByRole('row').slice(1)
    expect(own).toHaveAttribute('data-check', 'true')
    expect(within(own).getByText(/Check: only SD - Regular posts here/)).toBeInTheDocument()
    expect(shared).not.toHaveAttribute('data-check')
    expect(within(shared).getByText('Shared with 3 other types')).toBeInTheDocument()
    expect(within(shared).getByRole('button', { name: 'Change' })).toBeInTheDocument()
    await user.click(within(own).getByRole('button', { name: 'Change Deposit balance (Active), only SD - Regular posts there' }))
    await user.click(await screen.findByRole('option', { name: '2010106 Savings - Kaya' }))
    expect(within(links).getByText('Changed')).toBeInTheDocument()
    expect(within(links).getAllByRole('row')[1]).not.toHaveAttribute('data-check') // changed, so nothing is left to check
    expect(within(form).getByText(/Every account is shared with other types or already changed/)).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /412/ })).toBeNull() // only accounts of the same kind were offered
    await user.type(within(form).getByRole('textbox', { name: /^Name/ }), 'SD - Youth')
    await user.click(add)
    await waitFor(() => expect(create).toHaveBeenCalledWith(22, 1,
      { name: 'SD - Youth', fullName: '', priority: 99, interestRate: 1, minBalance: 500, maxBalance: null, dormantAfterMonths: 24, disabled: false, reason: '' },
      [{ event: 11, number: 15, account: '2010106' }]))
    expect(await screen.findByText(/0009 SD - Youth was added with 2 ledger links, 1 of them pointed at the accounts you chose/)).toBeInTheDocument()
  })

  it('closes the new type form when another type is picked on the left', async () => {
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New type in Savings Deposit' }))
    await screen.findByRole('group', { name: 'New savings deposit type' })
    await user.click(screen.getByText('Other Payable'))
    expect(await screen.findByRole('heading', { name: 'Other Payable' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'New savings deposit type' })).toBeNull()
  })

  it('points a ledger link only at a posting account of the same kind', async () => {
    move.mockResolvedValue([{ ...sdLinks[0], account: '2010106', accountName: 'Savings - Kaya' }, sdLinks[1]])
    show()
    const user = userEvent.setup()
    const table = await screen.findByRole('table', { name: 'Ledger accounts' })
    await user.click((await within(table).findAllByRole('button', { name: 'Change' }))[0])
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByLabelText(/Post to/))
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent)
    expect(options).toEqual(['2010106 Savings - Kaya']) // not the heading, the income account or the one linked now
    await user.click(screen.getByRole('option', { name: '2010106 Savings - Kaya' }))
    await user.type(within(dialog).getByLabelText(/^Reason/), 'Separate ledger account')
    await user.click(within(dialog).getByRole('button', { name: 'Change account' }))
    await waitFor(() => expect(move).toHaveBeenCalledWith(22, 1, 11, 15, '2010106', 'Separate ledger account'))
    expect(await within(table).findByText('Savings - Kaya')).toBeInTheDocument()
  })

  it('suggests where to point a link, says why on hover, and fills it in when chosen', async () => {
    suggest.mockResolvedValue([
      { account: '2010106', accountName: 'Savings - Kaya', why: 'Used for this posting by Kaya' },
      { account: '412', accountName: 'Service fee', why: 'not of the same kind, so not shown' },
    ])
    show()
    const user = userEvent.setup()
    const table = await screen.findByRole('table', { name: 'Ledger accounts' })
    await user.click((await within(table).findAllByRole('button', { name: 'Change' }))[0])
    const dialog = await screen.findByRole('dialog')
    const chip = await within(dialog).findByRole('button', { name: '2010106 Savings - Kaya' })
    expect(within(dialog).queryByRole('button', { name: '412 Service fee' })).toBeNull()
    expect(suggest).toHaveBeenCalledWith(22, 11, 15, 1, undefined)
    await user.hover(chip)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Used for this posting by Kaya')
    await user.click(chip)
    expect(within(dialog).getByLabelText(/Post to/)).toHaveValue('2010106 Savings - Kaya')
  })

  it('starts a type blank: empty settings, the accounts chosen, the other balance statuses following the first', async () => {
    first.mockResolvedValue(type(22, 9, 'SD - Fresh', { accounts: 0 }))
    chart.mockResolvedValue([acct('2010101', 'Savings deposits', 2), acct('2010106', 'Savings - Kaya', 2)])
    linkOptions.mockResolvedValue({ events: [{ id: 11, name: 'Deposit balance' }, { id: 75, name: 'Accrued interest payable' }], statuses: [{ id: 15, name: 'Active' }, { id: 16, name: 'Dormant' }] })
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New type in Savings Deposit' }))
    const form = await screen.findByRole('group', { name: 'New savings deposit type' })
    await user.click(within(form).getByRole('radio', { name: 'Start blank' }))
    expect(within(form).getByLabelText('Interest rate (% a year)')).toHaveValue('') // nothing copied
    expect(within(form).queryByLabelText('Copy from')).toBeNull()
    await user.type(within(form).getByRole('textbox', { name: /^Name/ }), 'SD - Fresh')
    expect(within(form).getByText('To add it, give the account its balance posts to.')).toBeInTheDocument()
    await user.click(await within(form).findByLabelText(/Deposit balance \(active\)/))
    await user.click(await screen.findByRole('option', { name: '2010106 Savings - Kaya' }))
    expect(within(form).getByPlaceholderText('Same as active: 2010106')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Add type' }))
    await waitFor(() => expect(first).toHaveBeenCalledWith(22, expect.objectContaining({ name: 'SD - Fresh', interestRate: null, reason: '' }),
      [{ event: 11, number: 15, account: '2010106' }, { event: 11, number: 16, account: '2010106' }]))
  })

  it('adds the first type of a class that has none, starting blank', async () => {
    first.mockResolvedValue(type(14, 1, 'Deposits paid', { links: 1 }))
    chart.mockResolvedValue([acct('2010101', 'Savings deposits', 2), acct('2010106', 'Savings - Kaya', 2)])
    linkOptions.mockResolvedValue({ events: [{ id: 11, name: 'Balance' }], statuses: [{ id: 15, name: 'Active' }] })
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByText('No types yet'))
    await user.click(await screen.findByRole('button', { name: 'Add the first type' }))
    const form = await screen.findByRole('group', { name: 'New misc. asset type' })
    expect(within(form).queryByRole('radiogroup', { name: 'How it starts' })).toBeNull() // nothing to copy
    await user.type(within(form).getByRole('textbox', { name: /^Name/ }), 'Deposits paid')
    await user.click(await within(form).findByLabelText(/Balance \(active\)/))
    await user.click(await screen.findByRole('option', { name: '2010106 Savings - Kaya' }))
    await user.click(within(form).getByRole('button', { name: 'Add type' }))
    await waitFor(() => expect(first).toHaveBeenCalledWith(14, expect.objectContaining({ name: 'Deposits paid', reason: '' }), [{ event: 11, number: 15, account: '2010106' }]))
  })

  it('adds a link only for a posting the type does not have yet', async () => {
    linkOptions.mockResolvedValue({ events: [{ id: 11, name: 'Deposit balance' }, { id: 75, name: 'Accrued interest payable' }], statuses: [{ id: 15, name: 'Active' }, { id: 16, name: 'Dormant' }] })
    addLink.mockResolvedValue(sdLinks)
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add a link' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByLabelText(/^Posting/))
    // accrued interest is already linked; the balance is offered for the statuses still missing
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Deposit balance'])
    await user.click(screen.getByRole('option', { name: 'Deposit balance' }))
    await user.click(within(dialog).getByLabelText(/For accounts that are/))
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Dormant'])
    await user.click(screen.getByRole('option', { name: 'Dormant' }))
    await user.click(within(dialog).getByLabelText(/^Post to/))
    await user.click(await screen.findByRole('option', { name: '2010106 Savings - Kaya' }))
    await user.type(within(dialog).getByLabelText(/^Reason/), 'Dormant savings ledger')
    await user.click(within(dialog).getByRole('button', { name: 'Add link' }))
    await waitFor(() => expect(addLink).toHaveBeenCalledWith(22, 1, 11, 16, '2010106', 'Dormant savings ledger'))
  })

  it('shows the cash drawers and adds one with a free number', async () => {
    drawers.mockResolvedValue([{ event: 53, kind: 'Teller', number: 31, account: '10101', accountName: 'Cash on hand', heldBy: ['Ana Reyes'] }])
    addDrawer.mockResolvedValue([])
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByText('Cash-on-Hand'))
    const table = await screen.findByRole('table', { name: 'Cash drawers' })
    expect(await within(table).findByText('Ana Reyes')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument() // the cash types themselves are fixed
    await user.click(screen.getByRole('button', { name: 'Add a drawer' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Add drawer' })
    await user.type(within(dialog).getByLabelText(/Drawer number/), '31')
    expect(within(dialog).getByText('That drawer already exists.')).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText(/Drawer number/))
    await user.type(within(dialog).getByLabelText(/Drawer number/), '32')
    expect(within(dialog).queryByLabelText(/^Reason/)).toBeNull() // adding asks no reason
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    await waitFor(() => expect(addDrawer).toHaveBeenCalledWith(53, 32, '', undefined))
  })

  it('sets up the cash types on a database without them, with the accounts the cooperative chose', async () => {
    list.mockResolvedValue([{ ...classes[0], types: [] }, ...classes.slice(1)])
    chart.mockResolvedValue([acct('101', 'CASH', 1, true), acct('10101', 'Cash in vault', 1), acct('10104', 'Checks on hand', 1)])
    cashSetup.mockResolvedValue({ missing: ['the cash type Cash-on-Hand (11/1)', 'the chart account for cash in the vault'], types: [], ready: false, fixed: [
      { type: 1, event: 50, label: 'Cash in the vault', required: true, account: null, accountName: null },
      { type: 3, event: 51, label: 'Cheques and other cash items on hand', required: true, account: null, accountName: null },
      { type: 97, event: 51, label: 'ATM items on hand', required: false, account: null, accountName: null }] })
    setUpCash.mockResolvedValue({ missing: [], types: [1, 2, 3, 97], fixed: [], ready: true })
    show()
    const user = userEvent.setup()
    const nav = await screen.findByRole('navigation', { name: 'Account types by class' })
    await user.click((await within(nav).findAllByText('No types yet'))[0])
    expect(await screen.findByText(/cannot take or count money on this database yet/)).toBeInTheDocument()
    const go = screen.getByRole('button', { name: 'Set up the cash types' })
    expect(go).toBeDisabled()
    await user.type(screen.getByLabelText('Cash in the vault account'), 'vault')
    await user.click(await screen.findByRole('option', { name: /10101/ }))
    await user.type(screen.getByLabelText('Cheques and other cash items on hand account'), 'checks')
    await user.click(await screen.findByRole('option', { name: /10104/ }))
    await user.click(go)
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/^Reason/), 'New cooperative')
    await user.click(within(dialog).getByRole('button', { name: 'Set up' }))
    await waitFor(() => expect(setUpCash).toHaveBeenCalledWith({ '1/50': '10101', '3/51': '10104' }, 'New cooperative'))
  })

  it('asks the accounts of the first drawer of its kind', async () => {
    drawers.mockResolvedValue([])
    addDrawer.mockResolvedValue([])
    chart.mockResolvedValue([acct('10103', 'Cash - tellers', 1), acct('10104', 'Checks on hand', 1)])
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByText('Cash-on-Hand'))
    await user.click(await screen.findByRole('button', { name: 'Add a drawer' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(/first teller's drawer/)
    await user.type(within(dialog).getByLabelText(/Drawer number/), '31')
    expect(within(dialog).queryByLabelText(/^Reason/)).toBeNull() // adding asks no reason
    const confirm = within(dialog).getByRole('button', { name: 'Add drawer' })
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByLabelText("Drawer's cash account"), 'tellers')
    await user.click(await screen.findByRole('option', { name: /10103/ }))
    await user.type(within(dialog).getByLabelText("Drawer's cheques and other cash items account"), 'checks')
    await user.click(await screen.findByRole('option', { name: /10104/ }))
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    await waitFor(() => expect(addDrawer).toHaveBeenCalledWith(53, 31, '', { 1: '10103', 3: '10104' }))
  })

  it('deletes a type nothing used, with a reason, and offers to switch off one that was used', async () => {
    delCheck.mockResolvedValueOnce({ deletable: false, problems: ['It is in use: 37,705 accounts. Switch it off instead; a type that was used stays so its history can still be read.'], links: 2 })
    show()
    await screen.findByRole('heading', { name: 'SD - Regular' })
    await userEvent.click(screen.getByRole('button', { name: 'Delete SD - Regular' }))
    const refused = await screen.findByRole('dialog', { name: 'SD - Regular cannot be deleted' })
    expect(refused).toHaveTextContent('37,705 accounts')
    expect(del).not.toHaveBeenCalled()
    await userEvent.click(within(refused).getByRole('button', { name: 'Switch it off instead' }))
    expect(await screen.findByRole('dialog', { name: 'Save SD - Regular' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    delCheck.mockResolvedValueOnce({ deletable: true, problems: [], links: 2 })
    del.mockResolvedValueOnce({ deleted: true, name: 'SD - Regular', links: 2 })
    await userEvent.click(screen.getByRole('button', { name: 'Delete SD - Regular' }))
    const ask = await screen.findByRole('dialog', { name: 'Delete SD - Regular' })
    expect(within(ask).getByRole('button', { name: 'Delete type' })).toBeDisabled()
    await userEvent.type(within(ask).getByLabelText(/Reason/), 'added by mistake')
    await userEvent.click(within(ask).getByRole('button', { name: 'Delete type' }))
    await waitFor(() => expect(del).toHaveBeenCalledWith(22, 1, 'added by mistake'))
    expect(await screen.findByText(/SD - Regular was deleted, with its 2 ledger links/)).toBeInTheDocument()
  })

  it('offers no delete for cash and loan types', async () => {
    show()
    await screen.findByRole('heading', { name: 'SD - Regular' })
    await userEvent.click(screen.getByText('Cash-on-Hand'))
    await screen.findByRole('heading', { name: 'Cash-on-Hand' })
    expect(screen.queryByRole('button', { name: 'Delete Cash-on-Hand' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete Salary Loan' })).toBeNull()
  })

  it('deletes from the row of another type than the one open, opening that type first', async () => {
    delCheck.mockResolvedValueOnce({ deletable: true, problems: [], links: 0 })
    show()
    await screen.findByRole('heading', { name: 'SD - Regular' })
    await userEvent.click(screen.getByRole('button', { name: 'Delete Other Payable' }))
    expect(await screen.findByRole('dialog', { name: 'Delete Other Payable' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Other Payable', hidden: true })).toBeInTheDocument()
  })
})

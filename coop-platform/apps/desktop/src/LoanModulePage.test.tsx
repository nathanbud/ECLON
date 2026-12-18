import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanModulePage from './LoanModulePage'
import { AppThemeProvider } from './theme'

const perms = vi.fn()
const openWindow = vi.fn(() => true)
const openFind = vi.fn((_s: unknown) => false) // no window by default: the results show in the pop-up
vi.mock('./detachedWindow', async (orig) => ({ ...(await orig<typeof import('./detachedWindow')>()), openLoanApplicationWindow: () => openWindow(), openLoanFindWindow: (s: unknown) => openFind(s) }))
const waiting = vi.fn(() => Promise.resolve([] as unknown[]))
const search = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanAppPermissions: () => perms(),
  getLoanApplications: () => waiting(),
  searchLoanApplications: (q: unknown) => search(q),
  getLoanApplication: async () => ({ item: ((await waiting()) as unknown[])[0], lines: [{ account: '1-21-1', title: 'Loans receivable', description: 'Loan principal', amount: 100000 }, { account: '1-11-1', title: null, description: 'Cash', amount: -100000 }], totalDeductions: 0, netProceeds: 100000, problems: [], boardApproval: false, dosri: null, reviews: [], reviewsAvailable: true, securities: [], lienNeeded: false, securitiesAvailable: true, history: [{ step: 'Encoded', by: 'Jb Ferrer', at: '2099-04-24 09:15:00' }, { step: 'Verified', by: 'Ana Cruz', at: '2099-04-24 10:02:00' }] }),
  getNetProceedsTo: () => Promise.resolve(null),
}))
vi.mock('./session', () => ({ useMe: () => ({ username: 'clerk', name: 'Clerk', roles: [], canEdit: false, canApprove: false, admin: false, mustChangePassword: false, branchCode: 1 }) }))
vi.mock('./toolbarSlot', () => ({ ToolbarPortal: ({ children }: { children: React.ReactNode }) => <div data-testid="title-bar">{children}</div> }))

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanModulePage /></AppThemeProvider></QueryClientProvider>)
}

describe('Loan Module', () => {
  beforeEach(() => { perms.mockReset(); openWindow.mockClear(); search.mockReset(); openFind.mockReset().mockReturnValue(false); waiting.mockImplementation(() => Promise.resolve([])) })

  it('starts applications and lists them through approval, and sends the release to Front Office', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: false, canApprove: false })
    show()
    expect(await screen.findByRole('button', { name: 'New loan application' })).toBeEnabled()
    const steps = screen.getByRole('list', { name: 'Loan steps' })
    for (const s of ['1 · Profiling', '2 · Deduction', '3 · Verification', '4 · Approval', '5 · Loan Release']) expect(steps).toHaveTextContent(s)
    // what each step is sits behind its ⓘ, not on the card
    expect(steps).not.toHaveTextContent('In Front Office > Disbursements')
    await userEvent.hover(within(steps).getByRole('button', { name: 'About Loan Release' }))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('In Front Office > Disbursements')
    expect(await screen.findByText('Loan applications waiting')).toBeInTheDocument()
  })

  it('marks each step granted to the person or not, Loan Release from the Cash Voucher right', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: false, canVerify: true, canApprove: false, canRelease: true })
    show()
    const steps = screen.getByRole('list', { name: 'Loan steps' })
    expect(await within(steps).findByRole('listitem', { name: '1 · Profiling, granted to you' })).toHaveTextContent('Granted to you')
    expect(within(steps).getByRole('listitem', { name: '2 · Deduction, not granted to you' })).toHaveTextContent('Not granted')
    expect(within(steps).getByRole('listitem', { name: '3 · Verification, granted to you' })).toBeInTheDocument()
    expect(within(steps).getByRole('listitem', { name: '4 · Approval, not granted to you' })).toBeInTheDocument()
    expect(within(steps).getByRole('listitem', { name: '5 · Loan Release, granted to you' })).toBeInTheDocument()
    expect(screen.getByText(/A step marked Not granted is given by an administrator/)).toBeInTheDocument()
  })

  it('leaves Loan Release unmarked when an older server does not say', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    show()
    const steps = screen.getByRole('list', { name: 'Loan steps' })
    await within(steps).findByRole('listitem', { name: '4 · Approval, granted to you' })
    expect(within(steps).getByRole('listitem', { name: '5 · Loan Release' })).not.toHaveTextContent(/granted/i)
    expect(screen.queryByText(/A step marked Not granted/)).toBeNull()
  })

  it('sorts the list by date, name or status, newest first to start', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    const item = (id: number, name: string, date: string, status: number, waitingForDeductions: boolean) => ({ id, documentNo: `D${id}`, clientId: id, clientName: name, typeCode: 21, typeName: 'Salary loan', refNo: id, amount: 5000, terms: 12, status, statusName: 'New', encodedByName: 'Ana', date, voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions })
    waiting.mockImplementation(() => Promise.resolve([item(1, 'Cruz', '2099-01-02', 2, false), item(2, 'Abad', '2099-01-01', 1, false), item(3, 'Bato', '2099-01-03', 1, true)]))
    show()
    await screen.findByRole('row', { name: /of Cruz$/ })
    const order = () => screen.getAllByRole('row', { name: /^Open loan application/ }).map((r) => r.getAttribute('aria-label')!.split(' of ')[1])
    expect(order()).toEqual(['Bato', 'Cruz', 'Abad'])
    const choose = async (label: string) => {
      await userEvent.click(screen.getByRole('combobox', { name: 'Sort by' }))
      await userEvent.click(await screen.findByRole('option', { name: label }))
    }
    await choose('Name, A to Z')
    expect(order()).toEqual(['Abad', 'Bato', 'Cruz'])
    await choose('Status, by step')
    expect(order()).toEqual(['Bato', 'Abad', 'Cruz'])
    await choose('Date, oldest first')
    expect(order()).toEqual(['Abad', 'Cruz', 'Bato'])
  })

  it('opens newest first again, whatever order was chosen before', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    show()
    expect(await screen.findByRole('combobox', { name: 'Sort by' })).toHaveTextContent('Date, newest first')
  })

  it('lists approved applications at 5 · Release and released ones apart, with their own step buttons', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    const item = (id: number, status: number, releaseStatus: string | null, releasedOn: string | null = null) => ({ id, documentNo: `D${id}`, clientId: id, clientName: `Member ${id}`, typeCode: 21, typeName: 'Salary loan', refNo: id, amount: 5000, terms: 12, status, statusName: status === 3 ? 'Approved' : 'New', encodedByName: 'Ana', date: '2099-01-01', voucherYear: status === 3 ? 2099 : null, voucherControlNo: status === 3 ? id : null, branchCode: 1, waitingForDeductions: false, approvedOn: status === 3 ? '2099-01-02' : null, releaseStatus, releasedOn })
    waiting.mockImplementation(() => Promise.resolve([item(1, 1, null), item(2, 3, 'WAITING FOR APPROVAL'), item(3, 3, 'POSTED', '2099-01-03')]))
    show()
    const steps = await screen.findByRole('group', { name: 'Show applications at step' })
    expect(await within(steps).findByRole('button', { name: 'All (2)' })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /of Member 3$/ })).toBeNull() // released: only under Released
    expect(screen.getByRole('img', { name: /^At step 5 of 5: Loan Release \(Waiting for release in Front Office\)/ })).toBeInTheDocument()
    await userEvent.click(within(steps).getByRole('button', { name: '5 · Release (1)' }))
    expect(screen.getByRole('row', { name: /of Member 2$/ })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /of Member 1$/ })).toBeNull()
    await userEvent.click(within(steps).getByRole('button', { name: 'Released (1)' }))
    expect(screen.getByRole('row', { name: /of Member 3$/ })).toBeInTheDocument()
        expect(screen.getByRole('img', { name: 'Released on 2099-01-03. All 5 steps done.' })).toBeInTheDocument()
  })

  it('lists the applications in a grid with the old list’s columns, searchable', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    waiting.mockImplementation(() => Promise.resolve([
      { id: 7, documentNo: '00032704', clientId: 28711, clientName: 'Osting, Samson M.', typeCode: 50, typeName: 'Back to back MIGS', refNo: 1, amount: 100000, terms: 12, status: 3, statusName: 'Approved', encodedByName: 'Jb Ferrer', date: '2099-04-24', voucherYear: 2099, voucherControlNo: 32704, branchCode: 1, waitingForDeductions: false, approvedOn: '2099-04-25', releaseStatus: 'WAITING FOR APPROVAL', releasedOn: null, approvedByName: 'Ana Cruz', department: 'MAIN OFFICE' },
      { id: 8, documentNo: '00032705', clientId: 5, clientName: 'Reyes, Ben', typeCode: 21, typeName: 'Salary loan', refNo: 2, amount: 5000, terms: 6, status: 1, statusName: 'New', encodedByName: 'Jb Ferrer', date: '2099-04-26', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: false },
    ]))
    show()
    const grid = await screen.findByRole('table', { name: 'Loan applications waiting' })
    const heads = within(grid).getAllByRole('columnheader').map((h) => h.textContent)
    for (const h of ['Doc No.', 'Date', 'Member ID', 'Name', 'Loan type', 'Amount', 'Status', 'Encoded by', 'Approved by', 'Control No.', 'Department']) expect(heads.join('|')).toContain(h)
    const row = within(grid).getByRole('row', { name: 'Open loan application 00032704 of Osting, Samson M.' })
    for (const v of ['00032704', 'Back to back MIGS', '100,000.00', 'Ana Cruz', 'MAIN OFFICE']) expect(row).toHaveTextContent(v)
    await userEvent.type(screen.getByRole('textbox', { name: 'Search Loan applications waiting' }), 'Reyes')
    expect(within(grid).queryByRole('row', { name: /of Osting/ })).toBeNull()
    expect(within(grid).getByRole('row', { name: /of Reyes, Ben$/ })).toBeInTheDocument()
  })

  it('opens an application with its facts in a bordered panel and push buttons, the destructive ones apart', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    waiting.mockImplementation(() => Promise.resolve([{ id: 9, documentNo: 'D9', clientId: 9, clientName: 'Osting, Samson M.', typeCode: 21, typeName: 'Salary loan', refNo: 4, amount: 100000, terms: 12, status: 1, statusName: 'New', encodedByName: 'Jb Ferrer', date: '2099-04-24', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: false }]))
    show()
    await userEvent.click(await screen.findByRole('row', { name: /of Osting, Samson M\.$/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Loan application D9' })
    const facts = within(dialog).getByRole('region', { name: 'About this application' })
    for (const [k, v] of [['Member', 'Osting, Samson M.'], ['Loan type', 'Salary loan'], ['Amount', '100,000.00'], ['Terms', '12 months'], ['Loan ref', '4'], ['Status', 'New']]) {
      expect(within(facts).getByText(k).nextElementSibling).toHaveTextContent(v)
    }
    expect(within(facts).getByText('Encoded by').nextElementSibling).toHaveTextContent('Jb Ferrer')
    expect(within(facts).getByText('Approved by').nextElementSibling).toHaveTextContent('—')
    const voucher = within(dialog).getByRole('table', { name: 'Release voucher preview' })
    expect(within(voucher).getByRole('row', { name: /Loan principal/ })).toHaveTextContent('1-21-1 · Loans receivable')
    expect(within(voucher).getByRole('row', { name: /Cash/ })).not.toHaveTextContent('·')
    const history = await within(dialog).findByRole('table', { name: 'Who did each step' })
    expect(within(history).getByRole('row', { name: /Verified/ })).toHaveTextContent('Ana Cruz')
    expect(within(history).getByRole('row', { name: /Verified/ })).toHaveTextContent('2099-04-24 10:02:00')
    for (const name of ['Close', 'Open step by step', 'Verify']) expect(within(dialog).getByRole('button', { name })).toHaveClass('MuiButton-outlined')
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toHaveClass('MuiButton-contained')
    for (const name of ['Cancel application', 'Disapprove']) expect(within(dialog).getByRole('button', { name })).toHaveClass('MuiButton-outlined', 'MuiButton-colorError')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Disapprove' }))
    expect(within(dialog).getByRole('button', { name: 'Confirm disapprove' })).toBeDisabled()
  })

  it('says so when the person has none of the steps', async () => {
    perms.mockResolvedValue({ canAdd: false, canDeduct: false, canVerify: false, canApprove: false })
    show()
    expect(await screen.findByText(/Your account has none of the loan application steps/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New loan application' })).toBeDisabled()
  })

  it('opens a new loan application with Ctrl+N, and not for someone who may not do Profiling', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: false, canVerify: false, canApprove: false })
    show()
    const button = await screen.findByRole('button', { name: 'New loan application' })
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Control+N')
    expect(button).toHaveTextContent('Ctrl+N')
    await userEvent.keyboard('{Control>}n{/Control}')
    expect(openWindow).toHaveBeenCalledOnce()
  })

  it('finds loan applications with Ctrl+F by status, number and dates, and opens the one clicked', async () => {
    perms.mockResolvedValue({ canAdd: false, canDeduct: false, canVerify: true, canApprove: false })
    search.mockResolvedValue({ items: [{ id: 9, documentNo: 'D9', clientId: 4, clientName: 'Member 4', typeCode: 21, typeName: 'Salary loan', refNo: 9, amount: 7000, terms: 12, status: 5,
      statusName: 'Cancelled', encodedByName: 'Ana', date: '2026-12-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: false }], more: false })
    show()
    await screen.findByRole('button', { name: 'Find' })
    await userEvent.keyboard('{Control>}f{/Control}')
    const dialog = await screen.findByRole('dialog', { name: 'Find loan applications' })
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Status' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Cancelled' }))
    await userEvent.type(within(dialog).getByLabelText('Control No. / Doc No.'), ' D9 ')
    await userEvent.type(within(dialog).getByLabelText('Member name'), 'member 4 ')
    // the dates start as this month so far, the 1st to today
    const now = new Date(), iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    expect(within(dialog).getByLabelText('From')).toHaveValue(iso(new Date(now.getFullYear(), now.getMonth(), 1)))
    expect(within(dialog).getByLabelText('To')).toHaveValue(iso(now))
    await userEvent.clear(within(dialog).getByLabelText('From'))
    await userEvent.type(within(dialog).getByLabelText('From'), '2026-12-01')
    await userEvent.clear(within(dialog).getByLabelText('To'))
    await userEvent.type(within(dialog).getByLabelText('To'), '2026-12-31{Enter}')
    expect(search).toHaveBeenCalledWith({ status: 'cancelled', number: 'D9', name: 'member 4', from: '2026-12-01', to: '2026-12-31' })
    await userEvent.click(await within(dialog).findByRole('row', { name: /Open loan application D9/ }))
    expect(openWindow).toHaveBeenCalledOnce()
  })

  it('opens the results in a window of their own and closes the pop-up', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: false, canVerify: false, canApprove: false })
    openFind.mockReturnValue(true)
    show()
    await userEvent.keyboard('{Control>}f{/Control}')
    const dialog = await screen.findByRole('dialog', { name: 'Find loan applications' })
    await userEvent.type(within(dialog).getByLabelText('Member name'), ' osting {Enter}')
    expect(openFind).toHaveBeenCalledWith(expect.objectContaining({ name: 'osting', status: '' }))
    expect(search).not.toHaveBeenCalled() // the window runs the search
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Find loan applications' })).toBeNull())
  })

  it('shows a failed search at the top, above the filters, without widening for results', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: false, canVerify: false, canApprove: false })
    search.mockRejectedValue(new Error('The From date must look like 2026-12-18; nothing was searched.'))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Find' }))
    const dialog = await screen.findByRole('dialog', { name: 'Find loan applications' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Search' }))
    const error = await within(dialog).findByText(/nothing was searched/)
    const filters = within(dialog).getByRole('form', { name: 'Filters' })
    expect(error.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy() // the error comes first
    expect(within(dialog).queryByRole('grid', { name: 'Loan applications found' })).toBeNull()
  })

  it('refuses a To date before the From date', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: false, canVerify: false, canApprove: false })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Find' }))
    const dialog = await screen.findByRole('dialog', { name: 'Find loan applications' })
    await userEvent.clear(within(dialog).getByLabelText('From'))
    await userEvent.type(within(dialog).getByLabelText('From'), '2026-12-31')
    await userEvent.clear(within(dialog).getByLabelText('To'))
    await userEvent.type(within(dialog).getByLabelText('To'), '2026-12-01')
    expect(within(dialog).getByText('Before the From date')).toBeInTheDocument()
    expect(within(dialog).queryByText(/Fill in any of the filters/)).toBeNull() // the hint sits behind the ⓘ
    await userEvent.hover(within(dialog).getByRole('button', { name: 'How to search' }))
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Fill in any of the filters, or none, then press Search (Enter).')
    expect(within(dialog).getByRole('button', { name: 'Search' })).toBeDisabled()
    expect(search).not.toHaveBeenCalled()
  })

  it('does nothing on Ctrl+N without Profiling', async () => {
    perms.mockResolvedValue({ canAdd: false, canDeduct: true, canVerify: false, canApprove: false })
    show()
    await waitFor(() => expect(screen.getByRole('button', { name: 'New loan application' })).toBeDisabled())
    await userEvent.keyboard('{Control>}n{/Control}')
    expect(openWindow).not.toHaveBeenCalled()
  })

  it('has a Loan Module menu in the title bar that starts a loan and narrows the list to one step', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    waiting.mockImplementation(() => Promise.resolve([{ id: 1, documentNo: 'D1', clientId: 1, clientName: 'Member 1', typeCode: 21, typeName: 'Salary loan', refNo: 1, amount: 5000, terms: 12, status: 1, statusName: 'New', encodedByName: 'Ana', date: '2099-01-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: true }, { id: 2, documentNo: 'D2', clientId: 2, clientName: 'Member 2', typeCode: 21, typeName: 'Salary loan', refNo: 2, amount: 5000, terms: 12, status: 1, statusName: 'New', encodedByName: 'Ana', date: '2099-01-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: false }, { id: 3, documentNo: 'D3', clientId: 3, clientName: 'Member 3', typeCode: 21, typeName: 'Salary loan', refNo: 3, amount: 5000, terms: 12, status: 2, statusName: 'Verified', encodedByName: 'Ana', date: '2099-01-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions: false }]))
    show()
    const bar = await screen.findByTestId('title-bar')
    const menuButton = within(bar).getByRole('button', { name: /Loan Module/ })
    expect(menuButton).toHaveAttribute('aria-keyshortcuts', 'Alt+L')
    await userEvent.click(menuButton)
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: /New loan application/ })).toHaveTextContent('Ctrl+N')
    expect(within(menu).getByRole('menuitem', { name: /Waiting for deductions/ })).toHaveTextContent('1')
    expect(within(menu).queryByRole('menuitem', { name: /Loan Setup/ })).toBeNull()
    await userEvent.click(within(menu).getByRole('menuitem', { name: /Waiting for deductions/ }))
    expect(await screen.findByText('Loan applications waiting · Waiting for deductions')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /of Member 1$/ })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /of Member 2$/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'All (3)' }))
    expect(await screen.findByRole('row', { name: /of Member 2$/ })).toBeInTheDocument()
  })

  it('narrows the list with the step buttons over it, each with its count', async () => {
    perms.mockResolvedValue({ canAdd: true, canDeduct: true, canVerify: true, canApprove: true })
    const item = (id: number, status: number, statusName: string, waitingForDeductions: boolean) => ({ id, documentNo: `D${id}`, clientId: id, clientName: `Member ${id}`, typeCode: 21, typeName: 'Salary loan', refNo: id, amount: 5000, terms: 12, status, statusName, encodedByName: 'Ana', date: '2099-01-01', voucherYear: null, voucherControlNo: null, branchCode: 1, waitingForDeductions })
    waiting.mockImplementation(() => Promise.resolve([item(1, 1, 'New', true), item(2, 1, 'New', false), item(3, 2, 'Verified', false)]))
    show()
    const steps = await screen.findByRole('group', { name: 'Show applications at step' })
    expect(within(steps).getByRole('button', { name: 'All (3)' })).toHaveAttribute('aria-pressed', 'true')
    for (const [name, shown, hidden] of [['2 · Deduction (1)', 1, 2], ['3 · Verification (1)', 2, 3], ['4 · Approval (1)', 3, 1]] as const) {
      await userEvent.click(within(steps).getByRole('button', { name }))
      expect(within(steps).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('row', { name: new RegExp(`of Member ${shown}$`) })).toBeInTheDocument()
      expect(screen.queryByRole('row', { name: new RegExp(`of Member ${hidden}$`) })).toBeNull()
    }
  })
})

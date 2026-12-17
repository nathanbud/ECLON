import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me, ReportInfo } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import ReportsPage from './ReportsPage'

let me: Partial<Me> = { username: 'acct', name: 'Accountant', roles: ['ROLE_ACCOUNTANT'], admin: false, branchCode: 1 }
vi.mock('./session', () => ({ useMe: () => me as Me }))
vi.mock('./reports/PortfolioAtRisk', () => ({ default: () => <h1>Portfolio at Risk</h1> }))
vi.mock('./reports/ReceivablesAging', () => ({ default: () => <h1>Aging of receivables</h1> }))
vi.mock('./reports/SlReconciliation', () => ({ default: () => <h1>SL reconciliation</h1> }))

const REPORTS: ReportInfo[] = [
  { id: 'loan-portfolio', group: 'Loans', title: 'Loan portfolio and outstanding balance', description: 'The loans with principal outstanding, by loan type.', params: [{ name: 'asOf', label: 'As of', type: 'date', defaultValue: '2026-12-11' }] },
  { id: 'loan-delinquent', group: 'Loans', title: 'Delinquent loans', description: 'The loans that are late, worst first.', params: [] },
  { id: 'members-status', group: 'Membership', title: 'Members by status', description: 'How many members are active, dormant, closed.', params: [] },
  { id: 'daily-sales', group: 'POS', title: 'Daily sales', description: 'Sales per day.', params: [] },
]
const REGISTER: ReportInfo = { id: 'transaction-register', group: 'Transactions', title: 'Transaction register', description: 'Every transaction.', params: [{ name: 'user', label: 'Encoded, approved or posted by (optional)', type: 'user', defaultValue: '' }] }
const run = vi.fn()
let reports: () => Promise<ReportInfo[]> = async () => REPORTS
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  listReports: () => reports(),
  runReport: (id: string, p: Record<string, string>) => run(id, p),
  logExport: vi.fn(async () => {}),
  listReportPeople: async () => [{ username: 'ana', name: 'Ana Cruz' }, { username: 'ben', name: 'Ben Reyes' }],
}))

function show(initialTab: string | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><ReportsPage onOpen={vi.fn()} initialTab={initialTab} /><Notices /></AppThemeProvider></QueryClientProvider>)
}
const menu = () => screen.getByRole('navigation', { name: 'Reports' })

describe('Reports', () => {
  beforeEach(() => {
    me = { username: 'acct', name: 'Accountant', roles: ['ROLE_ACCOUNTANT'], admin: false, branchCode: 1 }
    reports = async () => REPORTS
    run.mockReset()
    localStorage.clear()
  })

  it('lists every report by group in the side menu and as cards, the screen-of-their-own ones first for those who read the books', async () => {
    show()
    expect(await screen.findByRole('button', { name: 'Open Daily sales' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument()
    expect(screen.getByText('8 reports open to you')).toBeInTheDocument()
    const groups = within(screen.getByRole('main')).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(groups).toEqual(['Receivables', 'Transactions', 'Accounting', 'Loans', 'Membership', 'Point of sale'])
    expect(within(menu()).getByRole('list', { name: 'Receivables' })).toHaveTextContent(/Aging of receivables.*Portfolio at Risk/)
  })

  it('leaves the books reports out for a person who does not read them', async () => {
    me = { username: 'clerk', name: 'Clerk', roles: [], admin: false, branchCode: 1 }
    show()
    await screen.findByRole('button', { name: 'Open Daily sales' })
    expect(screen.queryByRole('button', { name: 'Open Portfolio at Risk' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Trial balance/ })).toBeNull()
  })

  it('narrows the list by search and by category, and says when nothing matches', async () => {
    show()
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search reports' }), 'loans late')
    expect(screen.getAllByRole('button', { name: /^Open / }).map((b) => b.getAttribute('aria-label'))).toEqual(['Open Delinquent loans'])
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search reports' }))
    await userEvent.click(screen.getByRole('button', { name: 'Compliance' }))
    expect(screen.getAllByRole('button', { name: /^Open / }).map((b) => b.getAttribute('aria-label'))).toEqual(['Open Portfolio at Risk', 'Open SL reconciliation', 'Open Delinquent loans'])
    await userEvent.type(screen.getByRole('textbox', { name: 'Search reports' }), 'stock')
    expect(screen.getByRole('status')).toHaveTextContent('No report matches')
    await userEvent.click(screen.getByRole('button', { name: 'Show all reports' }))
    expect(screen.getAllByRole('button', { name: /^Open / })).toHaveLength(8)
  })

  it('opens a server report from its card with its form, runs it and goes back through the trail', async () => {
    run.mockResolvedValue({ info: REPORTS[0], table: { columns: [{ key: 'type', label: 'Loan type', type: 'text' }, { key: 'bal', label: 'Outstanding', type: 'money' }], rows: [['Regular', 1500]], totals: null, note: null }, ranAt: '2026-12-11T09:00:00', ranBy: 'acct' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Open Loan portfolio and outstanding balance' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Loan portfolio and outstanding balance' })).toBeInTheDocument()
    expect(within(menu()).getByRole('button', { name: 'Loan portfolio and outstanding balance' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByLabelText('As of')).toHaveValue('2026-12-11')
    await userEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(run).toHaveBeenCalledWith('loan-portfolio', { asOf: '2026-12-11' })
    expect(await screen.findByRole('cell', { name: 'Regular' })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Where you are' })).getByRole('button', { name: 'Reports' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument()
  })

  it('offers the list of system users in a person box on F2, and runs the report for the one chosen', async () => {
    reports = async () => [REGISTER]
    run.mockResolvedValue({ info: REGISTER, table: { columns: [], rows: [], totals: null, note: null }, ranAt: '2026-12-17T10:00:00', ranBy: 'acct' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Open Transaction register' }))
    const box = screen.getByRole('combobox', { name: 'Encoded, approved or posted by (optional)' })
    await userEvent.click(box)
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('{F2}')
    await userEvent.click(await screen.findByRole('option', { name: /ben/ }))
    expect(box).toHaveValue('ben')
    await userEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(run).toHaveBeenCalledWith('transaction-register', { user: 'ben' })
  })

  it('lays an opened report out as its header, a Choices card that Enter runs, and a Result card with the row count', async () => {
    run.mockResolvedValue({ info: REPORTS[0], table: { columns: [{ key: 'type', label: 'Loan type', type: 'text' }], rows: [['Regular'], ['Salary']], totals: null, note: null }, ranAt: '2026-12-11T09:00:00', ranBy: 'acct' })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Open Loan portfolio and outstanding balance' }))
    const trail = screen.getByRole('navigation', { name: 'Where you are' })
    expect(trail).toHaveTextContent('Reports')
    expect(trail).toHaveTextContent('Loans')
    expect(within(screen.getByRole('region', { name: 'Result' })).getByRole('status')).toHaveTextContent('Not run yet')
    await userEvent.type(screen.getByLabelText('As of'), '{Enter}')
    expect(run).toHaveBeenCalledWith('loan-portfolio', { asOf: '2026-12-11' })
    expect(await screen.findByRole('region', { name: 'Result · 2 rows' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run again' })).toBeInTheDocument()
  })

  it('keeps the reports opened last at the top of the list, for this person on this computer', async () => {
    show()
    await screen.findByRole('button', { name: 'Open Daily sales' })
    expect(screen.queryByRole('region', { name: 'Recently opened' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Open Daily sales' }))
    await userEvent.click(screen.getByRole('button', { name: 'Back to reports' }))
    const recent = screen.getByRole('region', { name: 'Recently opened' })
    expect(within(recent).getByRole('button', { name: 'Open Daily sales' })).toBeInTheDocument()
    // hidden while searching, where it would only repeat a match
    await userEvent.type(screen.getByRole('textbox', { name: 'Search reports' }), 'sales')
    expect(screen.queryByRole('region', { name: 'Recently opened' })).toBeNull()
    expect(localStorage.getItem('reports.recent.acct')).toBe('["daily-sales"]')
  })

  it('shows a bookkeeper the reports that read the books', async () => {
    me = { username: 'bk', name: 'Bookkeeper', roles: ['ROLE_BOOKKEEPER'], admin: false, branchCode: 1 }
    show()
    expect(await within(menu()).findByRole('button', { name: 'SL reconciliation' })).toBeInTheDocument()
  })

  it('opens a report with a screen of its own from the menu, and straight from a link', async () => {
    show()
    await userEvent.click(within(menu()).getByRole('button', { name: 'SL reconciliation' }))
    expect(screen.getByRole('heading', { level: 1, name: 'SL reconciliation' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Reports' })).toBeNull()
  })

  it('goes straight to Portfolio at Risk when the menu or search opened it', () => {
    show('par')
    expect(screen.getByRole('heading', { level: 1, name: 'Portfolio at Risk' })).toBeInTheDocument()
  })

  it('says why when the list cannot be read', async () => {
    reports = async () => { throw new Error('The server could not be reached.') }
    show()
    expect(await screen.findByText('The server could not be reached.')).toBeInTheDocument()
  })

  it('folds the side menu to icons and back, by its button or the \\ key, and remembers it on this computer', async () => {
    show()
    await screen.findByRole('button', { name: 'Open Daily sales' })
    await userEvent.click(within(menu()).getByRole('button', { name: 'Fold the report list' }))
    const open = within(menu()).getByRole('button', { name: 'Show the report list' })
    expect(open).toHaveAttribute('aria-expanded', 'false')
    // the rows keep their names as icons
    expect(within(menu()).getByRole('button', { name: 'Daily sales' })).not.toHaveTextContent('Daily sales')
    expect(within(menu()).queryByText('Receivables')).toBeNull()
    expect(localStorage.getItem('reports.menu.folded')).toBe('1')
    await userEvent.click(within(menu()).getByRole('button', { name: 'Daily sales' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Daily sales' })).toBeInTheDocument()
    await userEvent.keyboard('\\')
    expect(within(menu()).getByRole('button', { name: 'Fold the report list' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(menu()).getByText('Receivables')).toBeInTheDocument()
  })

  it('opens folded when it was left folded, and the \\ typed in the search stays in the search', async () => {
    localStorage.setItem('reports.menu.folded', '1')
    show()
    expect(within(menu()).getByRole('button', { name: 'Show the report list' })).toBeInTheDocument()
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search reports' }), '\\')
    expect(within(menu()).getByRole('button', { name: 'Show the report list' })).toBeInTheDocument()
  })
})

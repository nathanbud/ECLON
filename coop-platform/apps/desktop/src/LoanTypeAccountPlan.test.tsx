import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountPlan } from './LoanTypeAccountPlan'
import type { ChartAccount, LoanTypePlanRow } from './api'
import { AppThemeProvider } from './theme'

let rows: LoanTypePlanRow[] = []
let chart: ChartAccount[] = []
const headingsMade: { code?: string; name?: string; parent?: string | null; summary?: boolean; reason: string }[] = []
const applied: { code: number; body: { headings: Record<string, string>; reason: string } }[] = []
const row = (over: Partial<LoanTypePlanRow>): LoanTypePlanRow => ({ key: '11/11', event: 11, status: 11, label: 'Principal · Current', action: 'CREATE', account: '10110155', accountName: 'Emergency loan - current', heading: '101101', headingName: 'LOANS - CURRENT', ...over })
const heading = (code: string, name: string, type: number): ChartAccount => ({ code, name, type, typeName: null, summary: true, parent: null, disabled: false, glOnly: false, hasChildren: true, inUse: true, normalBalance: 'D', contra: false, description: null })

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getLoanTypeAccountPlan: vi.fn(async () => rows),
  getChart: vi.fn(async () => chart),
  createChartAccount: vi.fn(async (f: { code?: string; name?: string; parent?: string | null; summary?: boolean; reason: string }) => {
    headingsMade.push(f)
    const a = heading(f.code!, f.name!, 4)
    chart = [...chart, a]
    return a
  }),
  applyLoanTypeAccountPlan: vi.fn(async (code: number, body: { headings: Record<string, string>; reason: string }) => { applied.push({ code, body }); rows = []; return [] }),
}))

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><AppThemeProvider><AccountPlan code={40} /></AppThemeProvider></QueryClientProvider>)
}

describe('Ledger accounts > Set up the remaining accounts', () => {
  beforeEach(() => {
    applied.length = 0; headingsMade.length = 0
    chart = [heading('101101', 'LOANS - CURRENT', 1), heading('414', 'FINES, PENALTIES & SURCHARGES', 4), heading('411', 'INTEREST INCOME FROM LOANS', 4)]
  })

  it('says what it will make and what it will share, and sets them up in one go with a reason', async () => {
    rows = [
      row({}),
      row({ key: '23/99', event: 23, status: 99, label: 'Interest paid (income)', account: '41155', accountName: 'Interest income - emergency loan', heading: '411', headingName: 'INTEREST INCOME FROM LOANS' }),
      row({ key: '31/99', event: 31, status: 99, label: 'Service fee', action: 'SHARE', account: '41501', accountName: 'Service fees', heading: '415', headingName: null }),
      row({ key: '41/99', event: 41, status: 99, label: 'Penalty', action: 'LINKED', account: '41436', accountName: 'Fines - emergency loan' }),
    ]
    show()
    const panel = await screen.findByRole('region', { name: 'Set up the remaining accounts' })
    expect(within(panel).getByText(/2 new accounts in the chart, 1 shared/)).toBeInTheDocument()
    expect(within(panel).getByText('Emergency loan - current', { exact: false })).toBeInTheDocument()
    expect(within(panel).getByText('under 101101 LOANS - CURRENT')).toBeInTheDocument()
    expect(within(panel).getByText('used by most of your loan types')).toBeInTheDocument()
    expect(within(panel).queryByText('Penalty')).toBeNull()
    const button = within(panel).getByRole('button', { name: 'Set up 3 links' })
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription(/reason/)
    await userEvent.type(within(panel).getByLabelText('Reason'), 'new product')
    await userEvent.click(within(panel).getByRole('button', { name: 'Set up 3 links' }))
    expect(applied).toEqual([{ code: 40, body: { headings: {}, reason: 'new product' } }])
  })

  it('asks for the heading where no other loan type shows the way', async () => {
    rows = [row({ key: '41/99', event: 41, status: 99, label: 'Penalty', action: 'CHOOSE', account: null, accountName: 'Fines - first loan', heading: null, headingName: null })]
    show()
    const panel = await screen.findByRole('region', { name: 'Set up the remaining accounts' })
    await userEvent.type(within(panel).getByLabelText('Reason'), 'first product')
    expect(within(panel).getByRole('button', { name: 'Set up 1 link' })).toHaveAccessibleDescription(/Choose the heading for penalty/)
    await userEvent.click(within(panel).getByLabelText('Under heading'))
    const options = screen.getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['411 · INTEREST INCOME FROM LOANS', '414 · FINES, PENALTIES & SURCHARGES', 'New heading…'])
    await userEvent.click(screen.getByRole('option', { name: /414/ }))
    await userEvent.click(within(panel).getByRole('button', { name: 'Set up 1 link' }))
    expect(applied[0].body).toEqual({ headings: { '41/99': '414' }, reason: 'first product' })
  })

  it('shows nothing when every link is set', async () => {
    rows = [row({ action: 'LINKED' })]
    const { container } = show()
    await new Promise((r) => setTimeout(r, 50))
    expect(container.querySelector('section')).toBeNull()
  })
  it('makes a new heading right there, numbered next inside the heading chosen, then uses it', async () => {
    rows = [row({ key: '31/99', event: 31, status: 99, label: 'Service fee', action: 'CHOOSE', account: null, accountName: 'Service fee - first loan', heading: null, headingName: null })]
    chart = [heading('4', 'REVENUES', 4), heading('41', 'INCOME FROM CREDIT OPERATIONS', 4), { ...heading('41101', 'Interest income', 4), summary: false, parent: '41' }]
    show()
    const panel = await screen.findByRole('region', { name: 'Set up the remaining accounts' })
    await userEvent.type(within(panel).getByLabelText('Reason'), 'first product')
    await userEvent.click(within(panel).getByLabelText('Under heading'))
    await userEvent.click(screen.getByRole('option', { name: 'New heading…' }))
    expect(within(panel).getByLabelText('New heading')).toHaveValue('SERVICE FEES')
    expect(within(panel).getByText('Will be account 41102')).toBeInTheDocument()
    await userEvent.click(within(panel).getByRole('button', { name: 'Add heading' }))
    expect(headingsMade[0]).toEqual({ code: '41102', name: 'SERVICE FEES', summary: true, parent: '41', reason: 'first product' })
    await userEvent.click(await within(panel).findByRole('button', { name: 'Set up 1 link' }))
    expect(applied[0].body.headings).toEqual({ '31/99': '41102' })
  })

  it('says when the chart has no section of the right kind, instead of an empty list', async () => {
    rows = [row({ key: '23/99', event: 23, status: 99, label: 'Interest paid (income)', action: 'CHOOSE', account: null, accountName: 'Interest income - first loan', heading: null, headingName: null })]
    chart = [heading('2', 'LIABILITIES', 2), heading('3', 'EQUITY', 3)]
    show()
    const panel = await screen.findByRole('region', { name: 'Set up the remaining accounts' })
    expect(await within(panel).findByText(/The chart has no revenue section to put a heading in\. Load the chart first/)).toBeInTheDocument()
    await userEvent.click(within(panel).getByLabelText('Under heading'))
    expect(screen.getByRole('option', { name: 'No revenue headings in the chart yet' })).toHaveAttribute('aria-disabled', 'true')
  })
})

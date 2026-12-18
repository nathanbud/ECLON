import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CdaCodesPage from './CdaCodesPage'
import type { CdaMapping, CdaRow, Me } from './api'
import { AppThemeProvider } from './theme'

let roles = ['ROLE_ACCOUNTANT']
vi.mock('./session', () => ({ useMe: () => ({ username: 'acct', name: 'Accountant', roles, admin: false, branchCode: 1 }) as unknown as Me }))
vi.mock('./ui/BranchSelect', () => ({ BranchSelect: () => null }))

const getMapping = vi.fn()
const setCode = vi.fn()
const accept = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getCdaMapping: (...a: unknown[]) => getMapping(...a),
  getCdaAccounts: async () => [
    { code: '11100', title: 'Cash and Cash Equivalents', parent: '11000', heading: true, seq: 3 },
    { code: '11110', title: 'Cash on Hand', parent: '11100', heading: false, seq: 4 },
    { code: '11130', title: 'Cash in Bank', parent: '11100', heading: false, seq: 6 },
    { code: '21110', title: 'Saving Deposits', parent: '21100', heading: false, seq: 30 },
  ],
  setCdaCode: (...a: unknown[]) => setCode(...a),
  acceptCdaSuggestions: (...a: unknown[]) => accept(...a),
}))

const row = (o: Partial<CdaRow>): CdaRow => ({
  code: '10002', name: 'Cash on hand - cashiers', type: 1, parent: '1000', heading: false, disabled: false, cdaCode: null, effectiveCode: null, effectiveTitle: null,
  inheritedFrom: null, suggestedCode: '11110', suggestedTitle: 'Cash on Hand', fits: false, typeDiffers: false, ...o,
})
const mapping = (accounts: CdaRow[], o: Partial<CdaMapping> = {}): CdaMapping => ({
  circular: 'CDA MC 2022-24', accounts, postingAccounts: 3, withCode: 1, withoutCode: 2, notFitting: 0, typeDiffers: 1, ...o,
})
const rows = [
  row({}),
  row({ code: '100303', name: 'Cash in bank - main', suggestedCode: '11130', suggestedTitle: 'Cash in Bank' }),
  row({ code: '2010101', name: 'Savings Deposit', type: 2, cdaCode: '21110', effectiveCode: '21110', effectiveTitle: 'Saving Deposits', fits: true, suggestedCode: null, suggestedTitle: null }),
  row({ code: '10110320', name: 'Production loan lumpsum-restructured', type: 2, typeDiffers: true, suggestedCode: null, suggestedTitle: null }),
]

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><CdaCodesPage /></AppThemeProvider></QueryClientProvider>)

describe('CDA codes', () => {
  beforeEach(() => {
    roles = ['ROLE_ACCOUNTANT']
    getMapping.mockReset().mockResolvedValue(mapping(rows))
    setCode.mockReset()
    accept.mockReset()
  })

  it('lists the accounts without a code first, says how far the chart is covered, and flags a type that differs from the number', async () => {
    show()
    const grid = await screen.findByRole('table', { name: 'Accounts and their CDA codes' })
    expect(within(grid).getByText('Cash on hand - cashiers')).toBeInTheDocument()
    expect(within(grid).queryByText('Savings Deposit')).toBeNull()
    expect(screen.getByText(/1 of 3 accounts in use have a CDA code; 2 have none yet/)).toBeInTheDocument()
    expect(screen.getByText(/recorded as another type than its number says/)).toBeInTheDocument()
  })

  it('accepts the suggestions shown, after a confirmation', async () => {
    accept.mockResolvedValue({ accepted: 2, mapping: mapping(rows.map((r) => (r.suggestedCode ? { ...r, cdaCode: r.suggestedCode, effectiveCode: r.suggestedCode, fits: true } : r)), { withCode: 3, withoutCode: 0 }) })
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Accept 2 suggestions' }))
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    expect(accept).toHaveBeenCalledWith(1, ['10002', '100303'])
    expect(await screen.findByText(/3 of 3 accounts in use have a CDA code/)).toBeInTheDocument()
  })

  it('gives one account a code that fits its type, and asks a reason to change it', async () => {
    setCode.mockResolvedValue(mapping(rows))
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('row', { name: /CDA code of 100303 Cash in bank - main/ }))
    const dialog = await screen.findByRole('dialog', { name: '100303 Cash in bank - main' })
    // only codes that fit an asset are offered, and no CDA heading
    await user.click(within(dialog).getByLabelText(/CDA code/))
    expect(screen.queryByRole('option', { name: /Saving Deposits/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /Cash and Cash Equivalents/ })).toBeNull()
    await user.click(await screen.findByRole('option', { name: '11110 Cash on Hand' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(setCode).toHaveBeenCalledWith(1, '100303', '11110', null)

    // an account with its own code: changing it needs a reason
    await user.click(screen.getByLabelText(/^Show$/))
    await user.click(await screen.findByRole('option', { name: /With a CDA code/ }))
    await user.click(await screen.findByRole('row', { name: /CDA code of 2010101/ }))
    const own = await screen.findByRole('dialog', { name: '2010101 Savings Deposit' })
    expect(within(own).getByRole('button', { name: 'Remove its code' })).toBeDisabled()
    await user.type(within(own).getByLabelText(/^Reason/), 'given by mistake')
    await user.click(within(own).getByRole('button', { name: 'Remove its code' }))
    expect(setCode).toHaveBeenLastCalledWith(1, '2010101', '', 'given by mistake')
  })

  it('lets an auditor read but not change', async () => {
    roles = ['ROLE_AUDITOR']
    show()
    await screen.findByRole('table', { name: 'Accounts and their CDA codes' })
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull()
    await userEvent.click(screen.getByRole('row', { name: /See the CDA code of 10002/ }))
    const dialog = await screen.findByRole('dialog', { name: '10002 Cash on hand - cashiers' })
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull()
  })
})

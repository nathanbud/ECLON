import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { FoSetup, LoanReleaseVoucher } from './api'
import { LoanReleasePanel } from './LoanReleasePanel'
import { AppThemeProvider } from './theme'

const v: LoanReleaseVoucher = { branchCode: 1, year: 2026, controlNo: 7, documentNo: '00000007', date: '2026-12-17', clientId: 94724, explanation: 'LOAN RELEASE', loanAmount: 50000,
  encodedBy: 1, approvedBy: 2, status: 'APPROVED', encodedByName: 'Ana', approvedByName: 'Ben', clientName: 'Cruz, Juan' }
let canNew = false
let notYours: string | null = null
const setup = () => ({ user: 'teller', systemDate: '2026-12-17', canAccess: true, branch: 1, denominations: [], maxWithdrawal: null, disbursementLimit: null, defaultDept: 4,
  cashAccount: null, cashAccountDesc: null, tabs: [{ key: 'disburse', label: 'Disburse', types: [{ id: 21, desc: 'Cash Voucher', canFind: true, canNew }] }] }) as unknown as FoSetup
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getFoSetup: async () => setup(),
  getLoanReleases: async () => [v],
  getLoanRelease: async () => ({ voucher: v, lines: [], problems: [], notYours }),
  getMyAccessRequests: async () => [],
}))

async function openRelease() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><LoanReleasePanel /></AppThemeProvider></QueryClientProvider>)
  await userEvent.click(await screen.findByRole('button', { name: /Cruz, Juan/ }))
  return screen.findByRole('dialog')
}

describe('Loan releases waiting', () => {
  it('greys Post release out for someone not granted it, says why and offers Request access', async () => {
    canNew = false
    const dialog = await openRelease()
    expect(await within(dialog).findByText(/You are not granted to post loan releases: it needs New on Cash Voucher \(transaction type 21\)/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Post release' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Request access: New on Cash Voucher (transaction type 21)' })).toBeEnabled()
  })

  it('lets someone with New on Cash Voucher post it', async () => {
    canNew = true
    const dialog = await openRelease()
    expect(await within(dialog).findByRole('button', { name: 'Post release' })).toBeEnabled()
    expect(within(dialog).queryByRole('button', { name: /Request access/ })).not.toBeInTheDocument()
  })

  it('greys Post release out for the voucher’s approver, saying why, with nothing to request', async () => {
    canNew = true
    notYours = 'You approved this voucher, so a third person must post it.'
    const dialog = await openRelease()
    expect(await within(dialog).findByText('You approved this voucher, so a third person must post it.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Post release' })).toBeDisabled()
    expect(within(dialog).queryByRole('button', { name: /Request access/ })).not.toBeInTheDocument()
    notYours = null
  })
})

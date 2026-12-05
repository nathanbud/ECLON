import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NetProceedsChoice } from './LoanNetProceeds'
import type { NetProceedsTo } from './api'
import { AppThemeProvider } from './theme'

let now: NetProceedsTo
const sent: { savingsType: number | null; savingsRef: number | null }[] = []

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getNetProceedsTo: vi.fn(async () => now),
  setNetProceedsTo: vi.fn(async (_id: number, d: { savingsType: number | null; savingsRef: number | null }) => {
    sent.push(d)
    now = { ...now, current: d.savingsType == null ? 'vp' : `sd:${d.savingsType}/${d.savingsRef}` }
    return now
  }),
}))

const options = [
  { key: 'vp', label: 'Vouchers payable · paid out at the window', savingsType: null, savingsRef: null },
  { key: 'sd:1/4512', label: 'Savings · SD - Regular · account 4512', savingsType: 1, savingsRef: 4512 },
]

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><AppThemeProvider><NetProceedsChoice applicationId={77} /></AppThemeProvider></QueryClientProvider>)
}

describe('Loan application > Net proceeds go to', () => {
  beforeEach(() => { sent.length = 0 })

  it('sends the net proceeds to a savings account instead of the window, and back', async () => {
    now = { current: 'vp', options, changeable: true }
    show()
    expect(await screen.findByText(/collects them in cash at the window/)).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Net proceeds go to'))
    await userEvent.click(screen.getByRole('option', { name: /SD - Regular · account 4512/ }))
    expect(sent).toEqual([{ savingsType: 1, savingsRef: 4512 }])
    expect(await screen.findByText(/Credited to this savings account when the release is posted; no cash is handed over/)).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Net proceeds go to'))
    await userEvent.click(screen.getByRole('option', { name: /Vouchers payable/ }))
    expect(sent[1]).toEqual({ savingsType: null, savingsRef: null })
  })

  it('cannot change once the application is approved', async () => {
    now = { current: 'sd:1/4512', options, changeable: false }
    show()
    expect(await screen.findByText(/Set when the application was approved/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Net proceeds go to' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('says so when the member has no active savings account', async () => {
    now = { current: 'vp', options: [options[0]], changeable: true }
    show()
    expect(await screen.findByText(/The member has no active savings account to send them to/)).toBeInTheDocument()
  })
})

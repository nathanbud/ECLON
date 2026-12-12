import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanSecuritiesCard from './LoanSecuritiesCard'
import type { LoanSecurity } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

// a plain function, not a vi.fn that rejects (see LoanReviewsCard.test.tsx)
const calls: [number, unknown][] = []
let refusal: string | null = null
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  recordLoanSecurity: async (id: number, v: unknown) => { calls.push([id, v]); if (refusal) throw new Error(refusal); return v },
}))

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const now = new Date()
const lastYear = iso(new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()))
const nextYear = iso(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()))
const insured = (over: Partial<LoanSecurity> = {}): LoanSecurity => ({
  id: 1, kind: 'INSURANCE', provider: 'CLIMBS Life', reference: 'LPP-42', doneOn: lastYear, validUntil: nextYear, amount: 10000, note: null, recordedBy: 'ana', recordedAt: '', ...over,
})

function show(records: LoanSecurity[], lienNeeded: boolean, canRecord = true) {
  const onSaved = vi.fn()
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider>
    <LoanSecuritiesCard applicationId={7} amount={10000} records={records} lienNeeded={lienNeeded} available canRecord={canRecord} onSaved={onSaved} /><Notices />
  </AppThemeProvider></QueryClientProvider>)
  return onSaved
}

describe('Lien and insurance', () => {
  beforeEach(() => { calls.length = 0; refusal = null })

  it('asks for the inscription only when the collateral is real estate or a chattel', () => {
    show([insured()], false)
    const card = screen.getByRole('group', { name: 'Lien and insurance' })
    expect(within(card).queryByText('Mortgage inscription')).toBeNull()
    expect(within(card).getByText(/CLIMBS Life · LPP-42/)).toBeInTheDocument()
    expect(within(card).queryByText('Not recorded')).toBeNull()
  })

  it('says when the cover is short or not in force', () => {
    show([insured({ amount: 5000 }), insured({ id: 0, kind: 'LIEN', provider: 'Registry of Deeds', reference: 'E-1', validUntil: null, amount: null })], true)
    expect(screen.getByText(/covers less than/)).toBeInTheDocument()
    expect(screen.getByText(/Registry of Deeds · E-1 · inscribed/)).toBeInTheDocument()
  })

  it('records the inscription', async () => {
    const onSaved = show([], true)
    expect(screen.getAllByText('Not recorded')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Record the mortgage inscription' }))
    const dialog = await screen.findByRole('dialog', { name: 'Mortgage inscription' })
    expect(within(dialog).queryByLabelText(/Cover ends/)).toBeNull()
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Registry' }), 'Registry of Deeds, Benguet')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Entry number' }), 'Entry 12345')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(calls).toEqual([[7, expect.objectContaining({ kind: 'LIEN', provider: 'Registry of Deeds, Benguet', reference: 'Entry 12345', validUntil: null, amount: null })]])
    expect(onSaved).toHaveBeenCalled()
  })

  it('needs the end of the insurance cover, and shows a refusal as a notice', async () => {
    refusal = 'This loan is already released, disapproved or cancelled, so nothing was saved.'
    show([], false)
    await userEvent.click(screen.getByRole('button', { name: 'Record the insurance or loan protection plan' }))
    const dialog = await screen.findByRole('dialog', { name: 'Insurance or Loan Protection Plan' })
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Insurer or plan' }), 'CLIMBS Life')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Policy or certificate number' }), 'LPP-42')
    expect(within(dialog).getByRole('textbox', { name: 'Amount covered' })).toHaveValue('10000.00')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText(/Cover ends/), nextYear)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already released')
  })

  it('offers nothing to record without the right', () => {
    show([], true, false)
    expect(screen.queryByRole('button', { name: /Record/ })).toBeNull()
  })
})

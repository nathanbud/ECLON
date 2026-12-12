import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LoanReviewsCard from './LoanReviewsCard'
import type { LoanReview } from './api'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'

// a plain function, not a mock that rejects: a refusal from a vi.fn leaked into the next test here
const calls: [number, unknown][] = []
let refusal: string | null = null
let answer: unknown = null
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  recordLoanReview: async (id: number, v: unknown) => { calls.push([id, v]); if (refusal) throw new Error(refusal); return answer },
}))

const ci: LoanReview = {
  id: 3, kind: 'CREDIT_INVESTIGATION', doneOn: '2026-12-10', doneBy: 'Ben Cruz', recommendation: 'APPROVE_LOWER', recommendedAmount: 8000,
  findings: 'Income verified with payslips.', recordedBy: 'ana', recordedAt: '2026-12-10T09:00:00',
}

function show(reviews: LoanReview[], canRecord = true, available = true) {
  const onSaved = vi.fn()
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider>
    <LoanReviewsCard applicationId={7} amount={10000} reviews={reviews} available={available} canRecord={canRecord} onSaved={onSaved} /><Notices />
  </AppThemeProvider></QueryClientProvider>)
  return onSaved
}

describe('Credit investigation and counselling', () => {
  beforeEach(() => { calls.length = 0; refusal = null; answer = null })

  it('shows the newest record of each kind and what is not recorded yet', () => {
    show([ci])
    const card = screen.getByRole('group', { name: 'Credit investigation and counselling' })
    expect(within(card).getByText(/2026-12-10 by Ben Cruz · recommends ₱?8,000.00/)).toBeInTheDocument()
    expect(within(card).getByText('Income verified with payslips.')).toBeInTheDocument()
    expect(within(card).getByText('Not recorded')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Record the credit investigation' })).toHaveTextContent('Record again')
  })

  it('records the counselling', async () => {
    answer = { ...ci, id: 4, kind: 'COUNSELLING', recommendation: null, recommendedAmount: null }
    const onSaved = show([ci])
    await userEvent.click(screen.getByRole('button', { name: 'Record the counselling' }))
    const dialog = await screen.findByRole('dialog', { name: 'Counselling' })
    expect(within(dialog).queryByRole('combobox', { name: 'Recommendation' })).toBeNull()
    const save = within(dialog).getByRole('button', { name: 'Save' })
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Counselled by' }), 'Ana Reyes')
    expect(save).toBeDisabled()
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'What was discussed with the borrower' }), 'The schedule, penalties and the effective rate.')
    await userEvent.click(save)
    expect(calls).toEqual([[7, expect.objectContaining({ kind: 'COUNSELLING', doneBy: 'Ana Reyes', recommendation: null, recommendedAmount: null })]])
    expect(onSaved).toHaveBeenCalled()
  })

  it('asks the investigation for its recommendation, and a lower amount below the loan', async () => {
    show([])
    await userEvent.click(screen.getByRole('button', { name: 'Record the credit investigation' }))
    const dialog = await screen.findByRole('dialog', { name: 'Credit investigation' })
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Investigated by' }), 'Ben Cruz')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'What the investigation found' }), 'Visited the home and business.')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Recommendation' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Approve a lower amount' }))
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Amount recommended' }), '12000')
    expect(within(dialog).getByText(/Less than/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('shows a refusal as a notice and keeps what was typed', async () => {
    refusal = 'This application is no longer waiting for approval, so nothing was saved.'
    show([ci, { ...ci, id: 4, kind: 'COUNSELLING', recommendation: null, recommendedAmount: null, findings: 'Explained the schedule in full.' }])
    await userEvent.click(screen.getByRole('button', { name: 'Record the counselling' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Counselled by' }), 'Ana Reyes')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'What was discussed with the borrower' }), 'The schedule again, in full.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('no longer waiting for approval')
    expect(screen.getByRole('dialog', { hidden: true })).toBeInTheDocument() // kept open, with what was typed
    await userEvent.click(within(screen.getByRole('dialog', { hidden: true })).getByRole('button', { name: 'Cancel', hidden: true }))
  })

  it('records nothing without the right, and says when the database lacks the records', () => {
    show([], false, false)
    expect(screen.queryByRole('button', { name: /Record/ })).toBeNull()
    expect(screen.getByText(/not set up for these records/)).toBeInTheDocument()
  })
})

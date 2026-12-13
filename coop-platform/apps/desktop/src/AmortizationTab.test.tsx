import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import AmortizationTab from './AmortizationTab'
import { AppThemeProvider } from './theme'

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getAmortKinds: vi.fn(async () => [
    { id: 1, name: 'Diminishing Balance', supported: true, formula: 'prose', types: ['REGULAR LOAN'], loans: 14 },
    { id: 3, name: 'Annuity', supported: true, formula: 'prose', types: [], loans: 3 },
    { id: 2, name: 'Straight Line', supported: false, formula: 'Not mapped yet.', types: ['OLD LOAN'], loans: 0 },
  ]),
  previewAmortization: vi.fn(async () => ({ rows: [], payment: 0, payments: 0, totalInterest: 0, totalPaid: 0 })),
}))

function tab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><AppThemeProvider><AmortizationTab lists={undefined} /></AppThemeProvider></QueryClientProvider>)
}

describe('Loan Setup > Amortization', () => {
  it('shows each kind the program works out as a formula, with what its terms mean', async () => {
    tab()
    const annuity = await screen.findByLabelText('Annuity formula')
    expect(annuity).toHaveTextContent('payment = amount × r ÷ (1 − (1 + r)^−n)')
    expect(annuity).toHaveTextContent('(Interest days: real days)')
    const terms = screen.getByLabelText('What the terms of the Annuity formula mean')
    expect(within(terms).getByText('r')).toBeInTheDocument()
    expect(within(terms).getByText(/rate for one payment period/)).toBeInTheDocument()
    expect(screen.getByLabelText('Diminishing Balance formula')).toHaveTextContent('principal = amount ÷ n')
    // a kind with no formula keeps its words, and no code block
    expect(screen.getByText('Not mapped yet.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Straight Line formula')).toBeNull()
  })
})

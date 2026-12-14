import { describe, expect, it } from 'vitest'
import { workedExample } from './amortExample'
import type { AmortPreview, AmortTry } from './api'

const ask = (over: Partial<AmortTry>): AmortTry => ({ kind: 3, amount: 100000, termMonths: 12, paymentMode: 4, ratePercent: 10, release: '2026-01-15', dayCount: 1, ...over })
const preview = (first: { principalDue: number; interestDue: number }, payment: number, payments = 12): AmortPreview => ({
  rows: [{ dueDate: '2026-01-15', principalDue: 0, interestDue: 0, principalBalance: 100000 }, { dueDate: '2026-02-15', principalBalance: 100000 - first.principalDue, ...first }],
  payments, payment, totalInterest: 0, totalPaid: 0, maturity: '2027-01-15',
})

describe('the formula with the calculator\'s values', () => {
  it('annuity, 30 days a month: r, the payment, the interest and the principal of the first payment', () => {
    const text = workedExample(ask({}), preview({ principalDue: 7964.45, interestDue: 821.92 }, 8786.37))!.split('\n')
    expect(text[0]).toBe('r         = 10 × 30 × 1 ÷ 36,500 = 0.00821918')
    expect(text[1]).toBe('payment   = 100,000.00 × 0.00821918 ÷ (1 − (1 + 0.00821918)^−12) = 8,786.37')
    expect(text[2]).toBe('interest  = 100,000.00 × 0.00821918 = 821.92   (30 days a month)')
    expect(text[3]).toBe('principal = 8,786.37 − 821.92 = 7,964.45')
  })

  it('annuity on real days counts the days to the first due date; quarterly makes r three months', () => {
    const text = workedExample(ask({ dayCount: 2, paymentMode: 5 }), preview({ principalDue: 7900, interestDue: 849.32 }, 8786.37, 4))!
    expect(text).toContain('r         = 10 × 30 × 3 ÷ 36,500')
    expect(text).toContain('interest  = 100,000.00 × 10 × 31 days ÷ 36,500 = 849.32   (real days)')
  })

  it('diminishing balance: the same principal, interest on the real days', () => {
    const text = workedExample(ask({ kind: 1, dayCount: null }), preview({ principalDue: 8333.33, interestDue: 849.32 }, 9182.65))!.split('\n')
    expect(text).toEqual([
      'principal = 100,000.00 ÷ 12 = 8,333.33',
      'interest  = 100,000.00 × 10 × 31 days ÷ 36,500 = 849.32',
      'payment   = 8,333.33 + 849.32 = 9,182.65',
    ])
  })

  it('says nothing for a kind it has no formula for', () => {
    expect(workedExample(ask({ kind: 2 }), preview({ principalDue: 1, interestDue: 1 }, 2))).toBeNull()
  })
})

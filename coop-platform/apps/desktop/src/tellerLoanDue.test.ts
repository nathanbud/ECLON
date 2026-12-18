import { describe, expect, it } from 'vitest'
import type { LoanItem, LoanPaymentBreakdown } from './api'
import { loanDue } from './tellerLoanDue'

describe('loanDue', () => {
  it('counts insurance fallen due in what is due today', () => {
    const l = { outstanding: 20000, nextDueDate: null } as unknown as LoanItem
    const b = { pastDuePrincipal: 800, daysPastDue: 5, interestDue: 100, suggestedPenalty: 0, insuranceDue: 18, payoff: 20118 } as unknown as LoanPaymentBreakdown
    const d = loanDue(l, b)
    expect(d.insurance).toBe(18)
    expect(d.dueToday).toBe(918)
    expect(d.payoff).toBe(20118)
  })

  it('has no insurance when the check does not report any', () => {
    const d = loanDue({ outstanding: 5000 } as unknown as LoanItem, { interestDue: 10, payoff: 5010 } as unknown as LoanPaymentBreakdown)
    expect(d.insurance).toBe(0)
    expect(d.dueToday).toBe(10)
  })
})

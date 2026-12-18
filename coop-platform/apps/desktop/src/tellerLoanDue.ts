import type { LoanItem, LoanPaymentBreakdown } from './api'

/** What a loan asks of the member today, for the teller's amount: the figures the payment check works out, or the loan list's when it cannot be asked. */
export interface LoanDue {
  /** Past-due principal, interest to today, insurance due and the suggested penalty: what clears the arrears. 0 when the loan is current and no interest is due. */
  dueToday: number
  pastDue: number
  daysPastDue: number
  interest: number
  penalty: number
  /** Insurance on the schedule fallen due and unpaid (loan types that collect it with each payment). */
  insurance: number
  /** The next installment on the schedule (principal, interest and any insurance), when there is one. */
  next: { date: string; amount: number } | null
  /** Everything: the balance, interest to today and the penalty. */
  payoff: number
  /** false when the payment check could not be asked: the interest to today and the penalty are then unknown (shown as 0). */
  exact: boolean
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function loanDue(l: LoanItem, b?: LoanPaymentBreakdown | null): LoanDue {
  const pastDue = r2(b?.pastDuePrincipal ?? l.pastDuePrincipal ?? 0)
  const interest = r2(b?.interestDue ?? 0)
  const penalty = r2(b?.suggestedPenalty ?? 0)
  const insurance = r2(b?.insuranceDue ?? 0)
  const nextAmount = r2((l.nextDuePrincipal ?? 0) + (l.nextDueInterest ?? 0) + (l.nextDueInsurance ?? 0))
  return {
    dueToday: r2(pastDue + interest + insurance + penalty),
    pastDue, daysPastDue: b?.daysPastDue ?? l.daysPastDue ?? 0, interest, penalty, insurance,
    next: l.nextDueDate && nextAmount > 0 ? { date: l.nextDueDate, amount: nextAmount } : null,
    payoff: r2((b?.payoff ?? l.outstanding) + penalty),
    exact: !!b,
  }
}

/** The usual amounts, in the order a teller reaches for them; the same figure is offered once. */
export function loanQuickAmounts(d: LoanDue): { label: string; amount: number }[] {
  const out: { label: string; amount: number }[] = []
  if (d.dueToday > 0) out.push({ label: 'Due today', amount: d.dueToday })
  if (d.next && !out.some((o) => o.amount === d.next!.amount)) out.push({ label: 'Next installment', amount: d.next.amount })
  if (d.payoff > 0 && !out.some((o) => o.amount === d.payoff)) out.push({ label: 'Pay off', amount: d.payoff })
  return out
}

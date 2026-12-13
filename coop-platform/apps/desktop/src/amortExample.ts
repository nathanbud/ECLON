import type { AmortPreview, AmortTry } from './api'

const peso = (v: number) => v.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const plain = (v: number) => v.toLocaleString('en-PH', { maximumFractionDigits: 8 })
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000)

/**
 * The formula of a kind with the calculator's own values put in, for the first payment: the results are the server's (the schedule shown), the
 * inputs are what it was asked with. r is worked out here only to show it; the payment is the server's.
 */
export function workedExample(t: AmortTry, p: AmortPreview): string | null {
  const [start, first] = p.rows
  if (!start || !first || (t.kind !== 1 && t.kind !== 3)) return null
  const months = p.payments > 0 ? t.termMonths / p.payments : t.termMonths
  const days = daysBetween(start.dueDate, first.dueDate)
  const a = peso(t.amount)
  const rate = plain(t.ratePercent)
  const lastToo = p.payments === 1 ? '   (the only payment: all of it)' : ''
  if (t.kind === 1) {
    return [
      `principal = ${a} ÷ ${p.payments} = ${peso(first.principalDue)}${lastToo}`,
      `interest  = ${a} × ${rate} × ${days} days ÷ 36,500 = ${peso(first.interestDue)}`,
      `payment   = ${peso(first.principalDue)} + ${peso(first.interestDue)} = ${peso(first.principalDue + first.interestDue)}`,
    ].join('\n')
  }
  const r = (t.ratePercent * 30 * months) / 36_500
  const rr = r.toFixed(8)
  return [
    `r         = ${rate} × 30 × ${plain(months)} ÷ 36,500 = ${rr}`,
    `payment   = ${a} × ${rr} ÷ (1 − (1 + ${rr})^−${p.payments}) = ${peso(p.payment)}`,
    t.dayCount === 2
      ? `interest  = ${a} × ${rate} × ${days} days ÷ 36,500 = ${peso(first.interestDue)}   (real days)`
      : `interest  = ${a} × ${rr} = ${peso(first.interestDue)}   (30 days a month)`,
    `principal = ${peso(p.payment)} − ${peso(first.interestDue)} = ${peso(first.principalDue)}${lastToo}`,
  ].join('\n')
}

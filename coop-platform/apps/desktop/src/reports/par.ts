import type { PortfolioAtRisk as Result } from '../api/par'

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** The run as a CSV file: the totals, the ages, the loan types and the past-due loans, as plain numbers so a spreadsheet can add them up. */
export function parCsv(r: Result): string {
  const x = r.result
  const rows: (string | number)[][] = [
    ['Portfolio at Risk as of', r.asOf], ['Branch', r.branchCode], [],
    ['Loans', 'Outstanding', 'Past-due loans', 'PAR', 'PAR %', 'PAR 30', 'PAR 30 %', 'Past-due principal', 'Allowance needed', 'Allowance booked'],
    [x.total.loans, x.total.outstanding.toFixed(2), x.total.pastDueLoans, x.total.par1.toFixed(2), x.total.par1Ratio.toFixed(2), x.total.par30.toFixed(2), x.total.par30Ratio.toFixed(2),
      x.pastDuePrincipal.toFixed(2), x.allowanceRequired.toFixed(2), r.booked.balance == null ? '' : r.booked.balance.toFixed(2)], [],
    ['Age', 'Loans', 'Outstanding', 'Share %', 'Allowance rate %', 'Allowance needed'],
    ...x.buckets.map((b) => [b.label, b.loans, b.outstanding.toFixed(2), b.share.toFixed(2), b.rate == null ? '' : b.rate, b.allowance == null ? '' : b.allowance.toFixed(2)]), [],
    ['Loan type', 'Loans', 'Outstanding', 'Past-due loans', 'PAR', 'PAR %', 'PAR 30', 'PAR 30 %'],
    ...x.types.map((t) => [`${t.typeCode} ${t.name}`, t.ratio.loans, t.ratio.outstanding.toFixed(2), t.ratio.pastDueLoans, t.ratio.par1.toFixed(2), t.ratio.par1Ratio.toFixed(2),
      t.ratio.par30.toFixed(2), t.ratio.par30Ratio.toFixed(2)]), [],
    ['Member ID', 'Member', 'Loan type', 'Reference', 'Outstanding', 'Past-due principal', 'Days late', 'Late since', 'Age', 'DOSRI'],
    ...x.pastDue.map((l) => [l.clientId, l.name, l.typeName, l.refNo, l.outstanding.toFixed(2), l.pastDuePrincipal.toFixed(2), l.daysPastDue, l.pastDueSince ?? '', l.bucket, l.dosri ?? '']),
  ]
  return rows.map((row) => row.map((v) => csvCell(String(v))).join(',')).join('\r\n')
}

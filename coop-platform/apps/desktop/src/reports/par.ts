import type { ParLoan, PortfolioAtRisk as Result } from '../api/par'
import type { XlsxSheet } from '../ui/xlsx'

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

const LOAN_SHEET_COLUMNS: XlsxSheet['columns'] = [
  { label: 'Member', width: 250 }, { label: 'Member ID', width: 100 }, { label: 'Loan type', width: 180 }, { label: 'Reference', width: 100 },
  { label: 'Outstanding', kind: 'money', width: 150 }, { label: 'Past-due principal', kind: 'money', width: 150 }, { label: 'Days late', kind: 'number', width: 90 },
  { label: 'Late since', kind: 'date', width: 110 }, { label: 'Age', width: 100 }, { label: 'DOSRI', width: 140 },
]
const loanRow = (l: ParLoan) => [l.name, String(l.clientId), l.typeName, String(l.refNo), l.outstanding, l.pastDuePrincipal, l.daysPastDue, l.pastDueSince, l.bucket, l.dosri]
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + Math.round(b * 100), 0)) / 100

/** The run as an Excel workbook: a sheet each for the summary, the ages, the loan types, DOSRI over 60 days and the past-due loans. */
export function parWorkbook(r: Result): XlsxSheet[] {
  const x = r.result
  const title = (what: string) => [`Portfolio at Risk: ${what}`, `As of ${r.asOf} · branch ${r.branchCode} · CDA MC 2024-07`, `Run by ${r.ranBy} on ${r.ranAt.replace('T', ' ').slice(0, 19)}`]
  return [
    { name: 'Summary', title: title('summary'),
      columns: [{ label: 'Measure', width: 280 }, { label: 'Amount', kind: 'money', width: 160 }, { label: 'Percent of loans outstanding', kind: 'percent', width: 130 }, { label: 'Loans', kind: 'number', width: 90 }],
      rows: [
        ['Loans outstanding', x.total.outstanding, null, x.total.loans],
        ['Portfolio at risk (PAR, 1 day or more late)', x.total.par1, x.total.par1Ratio, x.total.pastDueLoans],
        ['PAR beyond 30 days (after the 30-day grace)', x.total.par30, x.total.par30Ratio, null],
        ['Past-due principal (instalments missed)', x.pastDuePrincipal, null, null],
        ['Allowance needed (at the rates chosen)', x.ratesChosen ? x.allowanceRequired : null, null, null],
        ['Allowance booked' + (r.booked.account ? ` (${r.booked.account} ${r.booked.name ?? ''})` : ' (no account chosen)'), r.booked.balance, null, null],
        ['Allowance excess (+) or short (-)', x.ratesChosen ? r.booked.difference : null, null, null],
        ['DOSRI loans', x.dosri.ratio.outstanding, null, x.dosri.ratio.loans],
        ['DOSRI PAR', x.dosri.ratio.par1, x.dosri.ratio.par1Ratio, x.dosri.ratio.pastDueLoans],
        ['DOSRI loans more than 60 days late', sum(x.dosri.over60.map((l) => l.outstanding)), null, x.dosri.over60.length],
      ] },
    { name: 'By age', title: title('by age'),
      columns: [{ label: 'Age', width: 150 }, { label: 'Loans', kind: 'number', width: 90 }, { label: 'Outstanding', kind: 'money', width: 160 }, { label: 'Share', kind: 'percent', width: 90 },
        { label: 'Allowance rate', kind: 'percent', width: 110 }, { label: 'Allowance needed', kind: 'money', width: 160 }],
      rows: x.buckets.map((b) => [b.label, b.loans, b.outstanding, b.share, b.rate, b.allowance]),
      totals: ['Total', x.total.loans, x.total.outstanding, x.total.loans ? 100 : null, null, x.allowanceRequired] },
    { name: 'By loan type', title: title('by loan type'),
      columns: [{ label: 'Loan type', width: 220 }, { label: 'Loans', kind: 'number', width: 90 }, { label: 'Outstanding', kind: 'money', width: 160 }, { label: 'Past-due loans', kind: 'number', width: 110 },
        { label: 'PAR', kind: 'money', width: 160 }, { label: 'PAR %', kind: 'percent', width: 90 }, { label: 'PAR 30', kind: 'money', width: 160 }, { label: 'PAR 30 %', kind: 'percent', width: 90 }],
      rows: x.types.map((t) => [t.name, t.ratio.loans, t.ratio.outstanding, t.ratio.pastDueLoans, t.ratio.par1, t.ratio.par1Ratio, t.ratio.par30, t.ratio.par30Ratio]),
      totals: ['Total', x.total.loans, x.total.outstanding, x.total.pastDueLoans, x.total.par1, x.total.par1Ratio, x.total.par30, x.total.par30Ratio] },
    { name: 'DOSRI over 60 days', title: title('DOSRI loans more than 60 days late'), columns: LOAN_SHEET_COLUMNS, rows: x.dosri.over60.map(loanRow) },
    { name: 'Past-due loans', title: title('past-due loans'), columns: LOAN_SHEET_COLUMNS, rows: x.pastDue.map(loanRow),
      totals: ['Total', null, null, null, sum(x.pastDue.map((l) => l.outstanding)), sum(x.pastDue.map((l) => l.pastDuePrincipal)), null, null, null, null] },
  ]
}

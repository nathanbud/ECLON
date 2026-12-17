import type { SlReconciliation as Result } from '../api'

const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** One line per group, then its types and accounts indented, as plain numbers so a spreadsheet can add them up. */
export function reconCsv(r: Result): string {
  const lines = [['Group', 'Account or type', 'Members (SL)', 'Ledger (GL)', 'Difference', 'Reconciled'].join(',')]
  for (const g of r.groups) {
    lines.push([csvCell(g.title), '', g.members.toFixed(2), g.ledger.toFixed(2), g.difference.toFixed(2), g.reconciled ? 'yes' : 'no'].join(','))
    for (const t of g.types) lines.push(['', csvCell(`Type ${t.slc}/${t.slt} ${t.name}`), t.total.toFixed(2), '', '', ''].join(','))
    for (const a of g.accounts) lines.push(['', csvCell(`Account ${a.account} ${a.name}`), '', a.balance.toFixed(2), '', ''].join(','))
  }
  return lines.join('\r\n')
}

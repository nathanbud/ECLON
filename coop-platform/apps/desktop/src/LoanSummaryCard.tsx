import { Box, Typography } from '@mui/material'
import type { LoanFormSchedule } from './api'
import { InfoTip } from './appleUi'
import { glass } from './glass'
import { money, tabular } from './ui/format'

/**
 * The loan at a glance beside the application form (after pics/design/loan-apply.png): what was typed, and what the server's schedule makes of it.
 * The figures are never worked out here, so they are the ones the application is saved with. `stale`: the form has changed and the new figures are on their way.
 */
export default function LoanSummaryCard({ typeName, amount, term, rate, schedule, stale, problem }: {
  typeName: string; amount: number; term: string; rate: number; schedule?: LoanFormSchedule; stale: boolean; problem?: string
}) {
  const figure = (n: number | null | undefined) => (n == null ? '—' : money(n))
  const typed: [string, string][] = [['Principal', amount > 0 ? money(amount) : '—'], ['Term', term || '—'], ['Interest rate', `${rate.toFixed(2)}% p.a.`]]
  const worked: [string, string][] = schedule ? [
    ['Payments', schedule.payments == null ? '—' : String(schedule.payments)], ['First due', schedule.firstDue ?? '—'], ['Maturity', schedule.maturity ?? '—'],
    ['Total interest', figure(schedule.totalInterest)], ['Total to pay', figure(schedule.totalToPay)],
  ] : []
  const rows = (list: [string, string][]) => (
    <Box component="dl" sx={{ m: 0, display: 'grid', gap: 1 }}>
      {list.map(([k, v]) => (
        <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1 }}>
          <Typography variant="body2" component="dt" color="text.secondary">{k}</Typography>
          <Typography variant="subtitle2" component="dd" sx={{ m: 0, textAlign: 'right', ...tabular }}>{v}</Typography>
        </Box>
      ))}
    </Box>
  )
  return (
    <Box component="section" aria-label="Loan summary" aria-busy={stale} sx={(t) => ({ ...glass(t), p: 2, display: 'grid', gap: 1.5, alignContent: 'start' })}>
      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          <Typography variant="subtitle2" component="h2">Loan summary</Typography>
          <InfoTip label="About the loan summary">Worked out as if the loan were released today, before any deductions. The dates move with the actual release.</InfoTip>
        </Box>
        <Typography variant="body2" color="text.secondary">{typeName}</Typography>
      </Box>
      <Box sx={(t) => ({ opacity: stale ? 0.5 : 1, transition: 'opacity 160ms', borderTop: 1, borderBottom: 1, borderColor: 'divider', py: 1.5, '@media (prefers-reduced-motion: reduce)': { transition: 'none' }, color: t.palette.text.primary })}>
        <Typography variant="body2" color="text.secondary">First payment</Typography>
        <Typography component="p" sx={{ fontSize: 26, fontWeight: 600, lineHeight: 1.25, ...tabular }}>{figure(schedule?.firstPayment)}</Typography>
      </Box>
      {rows(typed)}
      {schedule
        ? <Box sx={{ opacity: stale ? 0.5 : 1, borderTop: 1, borderColor: 'divider', pt: 1.5 }}>{rows(worked)}</Box>
        : <Typography variant="body2" color={problem ? 'error' : 'text.secondary'}>{problem ?? (stale ? 'Working out the payments…' : 'Type the principal and the term to see the payments.')}</Typography>}
    </Box>
  )
}

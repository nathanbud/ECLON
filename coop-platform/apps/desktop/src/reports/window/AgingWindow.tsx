import { Box, Button, IconButton, LinearProgress, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography, alpha, type Theme } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { FiChevronDown, FiChevronRight, FiDownload } from 'react-icons/fi'
import { logExport } from '../../api/privacy'
import { downloadAging, getAgingOptions, runAging, type AgingLine, type AgingOptions, type AgingRequest, type AgingResult } from '../../api/receivables'
import { saveDownload } from '../../ui/download'
import { money } from '../../ui/format'
import { LoadingBlock } from '../../ui/Loading'
import { notifyError } from '../../ui/notices'
import { agingCsv, groupIndexes, shares, visible } from '../aging'
import { bucketColor } from '../bucketColor'
import Tile from '../Tile'
import FileButtons from './FileButtons'
import ReportWindowFrame from './ReportWindowFrame'

/** Rows drawn at once; the rest wait for Show all, so a run of ten thousand accounts does not freeze the window. */
const ROW_LIMIT = 1500
const tabular = { fontVariantNumeric: 'tabular-nums' } as const
const dash = (n: number) => (n === 0 ? '–' : money(n))

/**
 * The aging of receivables in its report window (Reports > Receivables > Aging of receivables, Run report): the summary, the aging spread and the table with a subtotal
 * per group that folds. A big grouped run opens on the subtotals of the innermost groups. Excel and PDF come from the server for the same choices; CSV is what is shown.
 */
export default function AgingWindow({ request }: { request: AgingRequest }) {
  const options = useQuery({ queryKey: ['receivables-aging-options'], queryFn: getAgingOptions, staleTime: 5 * 60_000 })
  const run = useQuery({ queryKey: ['receivables-aging', request], queryFn: () => runAging(request), staleTime: Infinity, retry: false })
  const [folded, setFolded] = useState<Set<number>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const r = run.data
  // each new result (the first run, a refresh) opens unfolded, except a big grouped one, which opens on the subtotals of its innermost groups
  const [shownRun, setShownRun] = useState<AgingResult | undefined>(undefined)
  if (r && r !== shownRun) {
    setShownRun(r)
    setShowAll(false)
    const accounts = r.lines.filter((l) => l.kind === 'account').length
    setFolded(new Set(r.groupBy.length > 0 && accounts > 400 ? groupIndexes(r.lines, r.groupBy.length - 1) : []))
  }
  const groupNames = (r?.groupBy ?? []).map((g) => options.data?.groupings.find((x) => x.key === g)?.label ?? g)
  const csv = () => {
    if (!r) return
    void saveDownload(`aging-of-receivables-${r.cutOff}.csv`, '\uFEFF' + agingCsv(r), { type: 'text/csv;charset=utf-8' }).catch(notifyError)
    void logExport('REPORT', 'receivables-aging', r.lines.length)
  }

  return (
    <ReportWindowFrame title="Aging of receivables" ready={!!r && !!options.data} onRefresh={() => { void run.refetch() }} refreshing={run.isFetching}
      lines={[
        `As of ${request.cutOff} · aged by ${request.basis === 'PAR' ? `days late (PAR @ ${request.parDays})` : `days past maturity (@ ${request.parDays})`}${groupNames.length ? ` · grouped by ${groupNames.join(' › ')}` : ''}`,
        r && `Run by ${r.ranBy} on ${r.ranAt.replace('T', ' ')}`,
      ]}
      actions={<>
        <FileButtons save={(kind) => downloadAging(request, kind)} />
        <Button size="small" startIcon={<FiDownload />} onClick={csv}>CSV</Button>
      </>}>
      {run.isLoading && (
        <Box sx={{ mb: 2 }}>
          <LinearProgress />
          <Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">Reading the receivable ledgers and repayment schedules; this can take 10 to 30 seconds.</Typography>
        </Box>
      )}
      <LoadingBlock q={{ ...run, isLoading: false }} what="the aging" />
      <LoadingBlock q={options} what="the aging choices" />
      {r && options.data && <AgingReport r={r} folded={folded} setFolded={setFolded} showAll={showAll} onShowAll={() => setShowAll(true)} options={options.data} />}
    </ReportWindowFrame>
  )
}

/** The spread across the buckets as one bar, with each bucket's amount and share below. */
function AgingBar({ total, buckets }: { total: AgingLine; buckets: string[] }) {
  const pct = shares(total)
  return (
    <Box sx={{ mb: 2 }}>
      <Box role="img" aria-label={`Aging spread: ${buckets.map((b, i) => `${b} ${pct[i].toFixed(1)}%`).join(', ')}`}
        sx={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', bgcolor: 'action.hover', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
        {pct.map((p, i) => p > 0 && <Box key={i} sx={(t) => ({ width: `${p}%`, bgcolor: bucketColor(t, i), minWidth: 2 })} />)}
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 1, mt: 1.25 }}>
        {buckets.map((b, i) => (
          <Stack key={b} direction="row" sx={{ gap: 0.75, alignItems: 'flex-start' }}>
            <Box sx={(t) => ({ width: 10, height: 10, borderRadius: '3px', bgcolor: bucketColor(t, i), mt: '3px', flexShrink: 0, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' })} />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{b}</Typography>
              <Typography variant="body2" sx={{ ...tabular }} color="text.secondary">{money(total.buckets[i])} · {pct[i].toFixed(1)}%</Typography>
            </Box>
          </Stack>
        ))}
      </Box>
    </Box>
  )
}

function AgingReport({ r, folded, setFolded, showAll, onShowAll, options }: {
  r: AgingResult; folded: Set<number>; setFolded: (s: Set<number>) => void; showAll: boolean; onShowAll: () => void; options: AgingOptions
}) {
  const total = r.lines[r.lines.length - 1]
  const shown = useMemo(() => visible(r.lines, folded), [r.lines, folded])
  const drawn = showAll ? shown : shown.slice(0, ROW_LIMIT)
  const hasAccounts = r.lines.some((l) => l.kind === 'account')
  const groups = groupIndexes(r.lines)
  const lateAccounts = r.lines.filter((l) => l.kind === 'account' && (l.days ?? 0) > 0).length
  const owingInterest = r.lines.filter((l) => l.kind === 'account' && l.interestDue > 0).length
  const riskWord = r.basis === 'PAR' ? `PAR ${r.parDays}` : `Past maturity ${r.parDays}+ days`
  const toggle = (i: number) => {
    const next = new Set(folded)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setFolded(next)
  }
  const groupNames = r.groupBy.map((g) => options.groupings.find((x) => x.key === g)?.label ?? g)
  const accrualCols = r.accrual ? (r.penalty ? 4 : 3) : 0
  const cols = 3 + r.buckets.length + 3 + accrualCols + (hasAccounts ? 4 : 0)

  return (
    <Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.5, mb: 2 }}>
        <Tile label="Outstanding principal" value={money(total.outstanding)} sub={`${total.accounts.toLocaleString()} accounts`} />
        <Tile label={r.basis === 'PAR' ? 'Past-due principal' : 'Past maturity'} value={money(r.basis === 'PAR' ? total.pastDue : total.outstanding - total.buckets[0])}
          sub={hasAccounts ? `${lateAccounts.toLocaleString()} accounts ${r.basis === 'PAR' ? 'late' : 'past maturity'}` : undefined} tone="warning" />
        <Tile label={`At risk (${riskWord})`} value={money(total.atRisk)} sub="Whole balance of the accounts at risk" tone="error" />
        <Tile label={`${riskWord} ratio`} value={`${total.riskPct.toFixed(2)}%`} sub="At risk ÷ outstanding" tone={total.riskPct >= 5 ? 'error' : undefined} />
      </Box>
      {r.accrual && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${r.penalty ? 4 : 3}, minmax(0, 1fr))` }, gap: 1.5, mb: 2 }}>
          <Tile label="Accrued interest due" value={money(total.interestDue)} sub={`${owingInterest.toLocaleString()} accounts owe interest`} tone="warning" />
          <Tile label="Interest paid ahead" value={money(total.interestAhead)} sub="Paid before it was earned" />
          {r.penalty && <Tile label="Penalty due (estimate)" value={money(total.penaltyDue)} sub="Not yet confirmed against the old system" tone="warning" />}
          <Tile label="Total owed" value={money(total.totalDue)} sub={r.penalty ? 'Principal, interest and penalty' : 'Principal and interest'} />
        </Box>
      )}
      <AgingBar total={total} buckets={r.buckets} />

      {groups.length > 0 && (
        <Stack className="no-print" direction="row" sx={{ gap: 1, mb: 1, flexWrap: 'wrap' }}>
          <Button size="small" onClick={() => setFolded(new Set())}>Open all groups</Button>
          <Button size="small" onClick={() => setFolded(new Set(groupIndexes(r.lines, 0)))}>Close all groups</Button>
        </Stack>
      )}

      <TableContainer sx={{ maxHeight: '70vh', border: 1, borderColor: 'divider', borderRadius: 2, '@media print': { maxHeight: 'none', overflow: 'visible', border: 0 } }}>
        <Table size="small" stickyHeader aria-label="Aging of receivables">
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 700, minWidth: 240 }}>{groupNames.length ? `${groupNames.join(' › ')}${hasAccounts ? ' › account' : ''}` : 'Account'}</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700 }}>Accounts</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700 }}>Outstanding</TableCell>
              {r.buckets.map((b, i) => (
                <TableCell key={b} align="right" sx={(t) => ({ fontWeight: 700, whiteSpace: 'nowrap', boxShadow: `inset 0 -3px 0 ${bucketColor(t, i)}` })}>{b}</TableCell>
              ))}
              <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{r.basis === 'PAR' ? 'Past due' : 'Matured'}</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>At risk</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700 }}>%</TableCell>
              {r.accrual && <>
                <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Interest due</TableCell>
                <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Paid ahead</TableCell>
                {r.penalty && <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Penalty</TableCell>}
                <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Total owed</TableCell>
              </>}
              {hasAccounts && <>
                <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Days</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Released</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Maturity</TableCell>
                <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Last trans.</TableCell>
              </>}
            </TableRow>
          </TableHead>
          <TableBody>
            {drawn.map((i) => <AgingRow key={i} l={r.lines[i]} index={i} open={!folded.has(i)} onToggle={toggle} withDates={hasAccounts} basis={r.basis} accrual={r.accrual} penalty={r.penalty} />)}
            {total.accounts === 0 && <TableRow><TableCell colSpan={cols}><Typography color="text.secondary">No receivable has a balance for these choices.</Typography></TableCell></TableRow>}
            {!showAll && shown.length > ROW_LIMIT && (
              <TableRow className="no-print"><TableCell colSpan={cols}>
                <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
                  <Typography color="text.secondary">Showing {ROW_LIMIT.toLocaleString()} of {shown.length.toLocaleString()} lines. The totals count every account.</Typography>
                  <Button size="small" onClick={onShowAll}>Show all</Button>
                </Stack>
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="body2" sx={{ mt: 1.5 }} color="text.secondary">{r.note}</Typography>
    </Box>
  )
}

function AgingRow({ l, index, open, onToggle, withDates, basis, accrual, penalty }: {
  l: AgingLine; index: number; open: boolean; onToggle: (i: number) => void; withDates: boolean; basis: AgingResult['basis']; accrual: boolean; penalty: boolean
}) {
  const group = l.kind === 'group', total = l.kind === 'total'
  const strong = group || total
  const cellSx = (t: Theme) => ({
    ...tabular,
    fontWeight: strong ? 700 : 400,
    ...(total ? { borderTop: `2px solid ${t.palette.divider}`, bgcolor: alpha(t.palette.primary.main, 0.06) } : {}),
    ...(group && l.level === 0 ? { bgcolor: alpha(t.palette.text.primary, 0.035) } : {}),
  })
  const days = l.days ?? 0
  const bucketOf = l.buckets.findIndex((b) => b !== 0)
  return (
    <TableRow hover={!total}>
      <TableCell sx={(t) => ({ ...cellSx(t), pl: 1 + l.level * 2.5 })}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
          {group && (
            <IconButton size="small" className="no-print" onClick={() => onToggle(index)} aria-label={open ? `Close ${l.label}` : `Open ${l.label}`} aria-expanded={open} sx={{ ml: -0.5 }}>
              {open ? <FiChevronDown /> : <FiChevronRight />}
            </IconButton>
          )}
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: strong ? 700 : 400, lineHeight: 1.3 }}>{l.label}</Typography>
            {l.kind === 'account' && <Typography variant="caption" sx={{ lineHeight: 1.3 }} color="text.secondary">No. {l.client} · {l.detail}</Typography>}
          </Box>
        </Stack>
      </TableCell>
      <TableCell align="right" sx={cellSx}>{l.kind === 'account' ? '' : l.accounts.toLocaleString()}</TableCell>
      <TableCell align="right" sx={cellSx}>{money(l.outstanding)}</TableCell>
      {l.buckets.map((b, i) => (
        <TableCell key={i} align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap', color: b === 0 ? 'text.disabled' : i >= 3 ? 'error.main' : undefined })}>{dash(b)}</TableCell>
      ))}
      <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap' })}>{dash(basis === 'PAR' ? l.pastDue : l.outstanding - l.buckets[0])}</TableCell>
      <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap', color: l.atRisk > 0 ? 'error.main' : 'text.disabled' })}>{dash(l.atRisk)}</TableCell>
      <TableCell align="right" sx={cellSx}>{l.kind === 'account' ? '' : `${l.riskPct.toFixed(2)}%`}</TableCell>
      {accrual && <>
        <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap', color: l.interestDue > 0 ? 'warning.dark' : 'text.disabled' })}>{dash(l.interestDue)}</TableCell>
        <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap', color: l.interestAhead > 0 ? 'success.dark' : 'text.disabled' })}>{dash(l.interestAhead)}</TableCell>
        {penalty && <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap', color: l.penaltyDue > 0 ? 'error.main' : 'text.disabled' })}>{dash(l.penaltyDue)}</TableCell>}
        <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap' })}>{money(l.totalDue)}</TableCell>
      </>}
      {withDates && <>
        <TableCell align="right" sx={cellSx}>
          {l.kind === 'account' && (days > 0
            ? <Box component="span" sx={(t) => ({ px: 0.75, py: 0.25, borderRadius: 1, bgcolor: alpha(bucketColor(t, bucketOf), 0.14), color: bucketOf >= 4 ? 'error.main' : 'text.primary', fontWeight: 600 })}>{days}</Box>
            : <Box component="span" sx={{ color: 'text.disabled' }}>0</Box>)}
        </TableCell>
        <TableCell sx={{ ...tabular, whiteSpace: 'nowrap' }}>{l.released ?? ''}</TableCell>
        <TableCell sx={{ ...tabular, whiteSpace: 'nowrap' }}>{l.maturity ?? ''}</TableCell>
        <TableCell sx={{ ...tabular, whiteSpace: 'nowrap' }}>{l.lastTrans ?? ''}</TableCell>
      </>}
    </TableRow>
  )
}

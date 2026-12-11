import { Box, Button, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiAlertTriangle, FiCheckCircle, FiDownload, FiPrinter } from 'react-icons/fi'
import { getPortfolioAtRisk, type ParLoan, type ParRatio, type PortfolioAtRisk as Result } from '../api/par'
import { logExport } from '../api/privacy'
import { AboutNote, ScreenTitle } from '../appleUi'
import { useMe } from '../session'
import { Alert } from '../ui/Alert'
import { BranchSelect } from '../ui/BranchSelect'
import { Loading } from '../ui/Loading'
import { money, nameCase, tabular } from '../ui/format'
import { notifyError } from '../ui/notices'
import { RADIUS } from '../theme'
import { parCsv } from './par'
import { bucketColor, Tile } from './ReceivablesAging'

/** Past-due loans drawn at once; the rest wait for Show all, so a large book does not freeze the window. */
const ROW_LIMIT = 1000

const today = () => new Date().toLocaleDateString('en-CA')
const pct = (n: number) => `${n.toFixed(2)}%`
const head = { fontWeight: 700 } as const
const num = { ...tabular, whiteSpace: 'nowrap' } as const

function download(name: string, text: string) {
  try {
    const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch {
    // the download was refused; the report is still on screen
  }
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ mt: 3 }}>
      <Typography variant="subtitle2" component="h2" sx={{ mb: 1 }}>{title}</Typography>
      {children}
    </Box>
  )
}

/** Height of the scrolling past-due list; its header stays in view. Printing shows every row drawn. */
const SCROLL_HEIGHT = 480

function LoanRows({ loans, label, scroll = false }: { loans: ParLoan[]; label: string; scroll?: boolean }) {
  return (
    <TableContainer {...(scroll ? { tabIndex: 0, role: 'region', 'aria-label': `${label}, scrollable` } : {})}
      sx={scroll ? { maxHeight: SCROLL_HEIGHT, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: `${RADIUS}px`, '@media print': { maxHeight: 'none', overflow: 'visible', border: 0 } } : undefined}>
      <Table size="small" stickyHeader={scroll} aria-label={label} sx={scroll ? (t) => ({ '& .MuiTableCell-stickyHeader': { bgcolor: t.palette.background.paper } }) : undefined}>
        <TableHead>
          <TableRow>
            <TableCell sx={head}>Member</TableCell>
            <TableCell sx={head}>Loan type</TableCell>
            <TableCell sx={head} align="right">Reference</TableCell>
            <TableCell sx={head} align="right">Outstanding</TableCell>
            <TableCell sx={head} align="right">Past-due principal</TableCell>
            <TableCell sx={head} align="right">Days late</TableCell>
            <TableCell sx={head}>Late since</TableCell>
            <TableCell sx={head}>Age</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {loans.map((l) => (
            <TableRow key={`${l.clientId}/${l.typeCode}/${l.refNo}`} hover>
              <TableCell>
                {nameCase(l.name)} <Typography component="span" variant="body2" color="text.secondary">· {l.clientId}</Typography>
                {l.dosri && <Chip size="small" variant="outlined" color="warning" label={`DOSRI: ${l.dosri}`} sx={{ ml: 1 }} />}
              </TableCell>
              <TableCell>{l.typeName}</TableCell>
              <TableCell align="right" sx={num}>{l.refNo}</TableCell>
              <TableCell align="right" sx={num}>{money(l.outstanding)}</TableCell>
              <TableCell align="right" sx={num}>{money(l.pastDuePrincipal)}</TableCell>
              <TableCell align="right" sx={{ ...num, fontWeight: 600 }}>{l.daysPastDue.toLocaleString()}</TableCell>
              <TableCell sx={num}>{l.pastDueSince ?? ''}</TableCell>
              <TableCell sx={num}>{l.bucket === 'OVER-365' ? 'Over 365' : l.bucket}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

function RatioCells({ r }: { r: ParRatio }) {
  return (
    <>
      <TableCell align="right" sx={num}>{r.loans.toLocaleString()}</TableCell>
      <TableCell align="right" sx={num}>{money(r.outstanding)}</TableCell>
      <TableCell align="right" sx={num}>{r.pastDueLoans.toLocaleString()}</TableCell>
      <TableCell align="right" sx={num}>{money(r.par1)}</TableCell>
      <TableCell align="right" sx={{ ...num, fontWeight: 600 }}>{pct(r.par1Ratio)}</TableCell>
      <TableCell align="right" sx={num}>{money(r.par30)}</TableCell>
      <TableCell align="right" sx={{ ...num, fontWeight: 600 }}>{pct(r.par30Ratio)}</TableCell>
    </>
  )
}

function Report({ r }: { r: Result }) {
  const x = r.result
  const [showAll, setShowAll] = useState(false)
  const drawn = showAll ? x.pastDue : x.pastDue.slice(0, ROW_LIMIT)
  const short = r.booked.difference != null && r.booked.difference < 0
  return (
    <Box id="report-result">
      <Typography sx={{ mb: 1.5 }} color="text.secondary">As of <b>{r.asOf}</b> · branch {r.branchCode} · loans aged by how late their oldest unpaid instalment is</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 1.25, mb: 2 }}>
        <Tile label="Loans outstanding" value={money(x.total.outstanding)} sub={`${x.total.loans.toLocaleString()} loans`} />
        <Tile label="Portfolio at risk (PAR)" value={pct(x.total.par1Ratio)} sub={`${money(x.total.par1)} in ${x.total.pastDueLoans.toLocaleString()} loans a day or more late`} tone={x.total.par1Ratio > 0 ? 'error' : undefined} />
        <Tile label="PAR beyond 30 days" value={pct(x.total.par30Ratio)} sub={`${money(x.total.par30)}, the allowance's basis after the 30-day grace`} tone={x.total.par30Ratio > 0 ? 'warning' : undefined} />
        <Tile label="Past-due principal" value={money(x.pastDuePrincipal)} sub="Instalments missed" />
        <Tile label="Allowance needed" value={x.ratesChosen ? money(x.allowanceRequired) : '–'} sub={x.ratesChosen ? 'Outstanding × the rate of its age' : 'Rates not chosen yet'} />
        {r.booked.balance != null && (
          <Tile label="Allowance booked" value={money(r.booked.balance)} tone={x.ratesChosen && short ? 'error' : undefined}
            sub={x.ratesChosen ? `${short ? 'Short by' : 'Excess of'} ${money(Math.abs(r.booked.difference ?? 0))}` : `${r.booked.account} ${r.booked.name ?? ''}`} />
        )}
      </Box>
      {!x.ratesChosen && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          The allowance rates for each age are all 0%, so the allowance needed is not worked out. An administrator chooses them in Settings &gt; System &gt; Policies, Loans
          (not lower than CDA&apos;s allocation percentages), and another administrator approves.
        </Alert>
      )}
      {r.booked.balance == null && (
        <Alert severity="info" sx={{ mb: 2 }}>
          No allowance account is chosen, so the allowance booked is not shown. Choose &quot;Allowance for credit losses&quot; in Settings &gt; System &gt; Policies, Ledger accounts.
        </Alert>
      )}

      <Box role="img" aria-label={`Spread by age: ${x.buckets.map((b) => `${b.label} ${b.share.toFixed(1)}%`).join(', ')}`}
        sx={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', bgcolor: 'action.hover', printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
        {x.buckets.map((b, i) => b.share > 0 && <Box key={b.bucket} sx={(t) => ({ width: `${b.share}%`, bgcolor: bucketColor(t, i), minWidth: 2 })} />)}
      </Box>

      <Section title="By age">
        <TableContainer>
          <Table size="small" aria-label="Portfolio by age">
            <TableHead>
              <TableRow>
                <TableCell sx={head}>Age</TableCell>
                <TableCell sx={head} align="right">Loans</TableCell>
                <TableCell sx={head} align="right">Outstanding</TableCell>
                <TableCell sx={head} align="right">Share</TableCell>
                <TableCell sx={head} align="right">Allowance rate</TableCell>
                <TableCell sx={head} align="right">Allowance needed</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {x.buckets.map((b, i) => (
                <TableRow key={b.bucket} hover>
                  <TableCell>
                    <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                      <Box aria-hidden sx={(t) => ({ width: 10, height: 10, borderRadius: `${RADIUS}px`, bgcolor: bucketColor(t, i), flexShrink: 0, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' })} />
                      {b.label}
                    </Stack>
                  </TableCell>
                  <TableCell align="right" sx={num}>{b.loans.toLocaleString()}</TableCell>
                  <TableCell align="right" sx={num}>{money(b.outstanding)}</TableCell>
                  <TableCell align="right" sx={num}>{pct(b.share)}</TableCell>
                  <TableCell align="right" sx={num}>{b.rate == null ? '' : `${b.rate}%`}</TableCell>
                  <TableCell align="right" sx={num}>{b.allowance == null ? '' : money(b.allowance)}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell sx={{ fontWeight: 700 }}>Total</TableCell>
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{x.total.loans.toLocaleString()}</TableCell>
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{money(x.total.outstanding)}</TableCell>
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{x.total.loans ? '100.00%' : ''}</TableCell>
                <TableCell />
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{money(x.allowanceRequired)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </TableContainer>
      </Section>

      <Section title="By loan type">
        <TableContainer>
          <Table size="small" aria-label="Portfolio at risk by loan type">
            <TableHead>
              <TableRow>
                <TableCell sx={head}>Loan type</TableCell>
                <TableCell sx={head} align="right">Loans</TableCell>
                <TableCell sx={head} align="right">Outstanding</TableCell>
                <TableCell sx={head} align="right">Past-due loans</TableCell>
                <TableCell sx={head} align="right">PAR</TableCell>
                <TableCell sx={head} align="right">PAR %</TableCell>
                <TableCell sx={head} align="right">PAR 30</TableCell>
                <TableCell sx={head} align="right">PAR 30 %</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {x.types.map((t) => <TableRow key={t.typeCode} hover><TableCell>{t.name}</TableCell><RatioCells r={t.ratio} /></TableRow>)}
              {x.types.length === 0 && <TableRow><TableCell colSpan={8}><Typography color="text.secondary">No open loans on this date.</Typography></TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      </Section>

      <Section title="Loans of directors, officers, staff and related interests (DOSRI)">
        <Table size="small" aria-label="DOSRI portfolio at risk">
          <TableHead>
            <TableRow>
              <TableCell sx={head}>DOSRI</TableCell>
              <TableCell sx={head} align="right">Loans</TableCell>
              <TableCell sx={head} align="right">Outstanding</TableCell>
              <TableCell sx={head} align="right">Past-due loans</TableCell>
              <TableCell sx={head} align="right">PAR</TableCell>
              <TableCell sx={head} align="right">PAR %</TableCell>
              <TableCell sx={head} align="right">PAR 30</TableCell>
              <TableCell sx={head} align="right">PAR 30 %</TableCell>
            </TableRow>
          </TableHead>
          <TableBody><TableRow><TableCell>All DOSRI loans</TableCell><RatioCells r={x.dosri.ratio} /></TableRow></TableBody>
        </Table>
        <Box sx={{ mt: 1.25, display: 'flex', alignItems: 'center', gap: 1 }}>
          {x.dosri.over60.length === 0
            ? <Chip color="success" icon={<FiCheckCircle />} label="No DOSRI loan is more than 60 days late" />
            : <Chip color="error" icon={<FiAlertTriangle />} label={`${x.dosri.over60.length} DOSRI loan${x.dosri.over60.length === 1 ? ' is' : 's are'} more than 60 days late`} />}
          <AboutNote label="About the 60 days">
            CDA MC 2024-07, Article IV section 1.4: when an officer&apos;s delinquency is greater than 60 days, the Board of Directors must suspend the officer&apos;s duties until it is remedied.
          </AboutNote>
        </Box>
        {x.dosri.over60.length > 0 && <Box sx={{ mt: 1 }}><LoanRows loans={x.dosri.over60} label="DOSRI loans more than 60 days late" /></Box>}
      </Section>

      <Section title={`Past-due loans (${x.pastDue.length.toLocaleString()})`}>
        {x.pastDue.length === 0
          ? <Typography color="text.secondary">No loan has a missed payment on this date.</Typography>
          : <LoanRows loans={drawn} label="Past-due loans" scroll />}
        {!showAll && x.pastDue.length > ROW_LIMIT && (
          <Button sx={{ mt: 1 }} className="no-print" onClick={() => setShowAll(true)}>Show all {x.pastDue.length.toLocaleString()} (first {ROW_LIMIT.toLocaleString()} shown)</Button>
        )}
      </Section>
      <Typography variant="body2" sx={{ mt: 2 }} color="text.secondary">Run by {r.ranBy} on {r.ranAt.replace('T', ' ').slice(0, 19)}</Typography>
    </Box>
  )
}

/**
 * Portfolio at Risk (Reports > Loans): the loan portfolio's PAR as CDA Memorandum Circular 2024-07 defines it, for the Board's monthly delinquency report. Read only;
 * administrators, accountants and auditors.
 */
export default function PortfolioAtRisk() {
  const me = useMe()
  const [branch, setBranch] = useState(me.branchCode ?? 1)
  const [asOf, setAsOf] = useState(today())
  const run = useMutation({ mutationFn: () => getPortfolioAtRisk(branch, asOf), onError: notifyError })
  const r = run.data
  return (
    <Box>
      <ScreenTitle title="Portfolio at Risk" sx={{ mb: 2 }}>
        CDA MC 2024-07: PAR is the outstanding balance of the loans with at least one day of missed payment over the total loans outstanding. A loan counts in full once its oldest
        unpaid instalment is late. Past-due loans are aged by PAR; the allowance for probable losses is booked on PAR with a 30-day grace period (PAR 30), at the cooperative&apos;s
        own rates per age (Settings &gt; System &gt; Policies, Loans), not lower than CDA&apos;s allocation percentages. Written-off loans are left out.
      </ScreenTitle>
      <Box className="no-print" sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
        <BranchSelect value={branch} onChange={setBranch} />
        <TextField size="small" type="date" label="As of" value={asOf} onChange={(e) => setAsOf(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
        <Button variant="contained" onClick={() => run.mutate()} disabled={run.isPending || !asOf}>{run.isPending ? 'Working it out…' : 'Run'}</Button>
        {r && <Button startIcon={<FiDownload />} onClick={() => { download(`portfolio-at-risk-${r.asOf}.csv`, parCsv(r)); void logExport('REPORT', 'portfolio-at-risk', r.result.pastDue.length) }}>CSV</Button>}
        {r && <Button startIcon={<FiPrinter />} onClick={() => window.print()}>Print</Button>}
      </Box>
      {run.isPending && <Loading what="the portfolio at risk" />}
      {r && !run.isPending && <Report r={r} />}
    </Box>
  )
}

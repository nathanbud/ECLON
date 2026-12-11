import { Box, Button, Chip, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Typography } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiAlertTriangle, FiCheckCircle, FiDownload, FiGrid, FiPrinter } from 'react-icons/fi'
import { getPortfolioAtRisk, type ParLoan, type ParRatio, type ParResult, type PortfolioAtRisk as Result } from '../api/par'
import { DataGrid } from '../ui/DataGrid'
import type { GridColumn } from '../ui/gridRules'
import { logExport } from '../api/privacy'
import { AboutNote, ScreenTitle } from '../appleUi'
import { useMe } from '../session'
import { Alert } from '../ui/Alert'
import { BranchSelect } from '../ui/BranchSelect'
import { Loading } from '../ui/Loading'
import { money, nameCase, tabular } from '../ui/format'
import { notifyError } from '../ui/notices'
import { RADIUS } from '../theme'
import { parCsv, parWorkbook } from './par'
import { XLSX_TYPE, xlsxBytes } from '../ui/xlsx'
import { bucketColor, Tile } from './ReceivablesAging'


const today = () => new Date().toLocaleDateString('en-CA')
const pct = (n: number) => `${n.toFixed(2)}%`
const head = { fontWeight: 700 } as const
const num = { ...tabular, whiteSpace: 'nowrap' } as const

function save(name: string, content: string | Uint8Array, type: string) {
  try {
    const url = URL.createObjectURL(new Blob([content as BlobPart], { type }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch {
    // the download was refused; the report is still on screen
  }
}

/** The breakdowns shown one at a time; printing shows them all, one after the other, each under its name. */
const TABS = ['By age', 'By loan type', 'DOSRI loans']

function Panel({ i, tab, children }: { i: number; tab: number; children: ReactNode }) {
  return (
    <Box role="tabpanel" id={`par-panel-${i}`} aria-labelledby={`par-tab-${i}`} sx={{ display: tab === i ? 'block' : 'none', '@media print': { display: 'block', mb: 3 } }}>
      <Typography variant="subtitle2" component="h2" sx={{ display: 'none', mb: 1, '@media print': { display: 'block' } }}>
        {i === 2 ? 'Loans of directors, officers, staff and related interests (DOSRI)' : `Portfolio at risk ${TABS[i].toLowerCase()}`}
      </Typography>
      {children}
    </Box>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ mt: 3 }}>
      <Typography variant="subtitle2" component="h2" sx={{ mb: 1 }}>{title}</Typography>
      {children}
    </Box>
  )
}

/** The loan lists (past-due, DOSRI over 60 days) in the app's data grid. */
const LOAN_COLUMNS: GridColumn<ParLoan>[] = [
  { key: 'name', label: 'Member', width: 250, value: (l) => nameCase(l.name),
    render: (l) => <>{nameCase(l.name)}{l.dosri && <Chip size="small" variant="outlined" color="warning" label={`DOSRI: ${l.dosri}`} sx={{ ml: 1 }} />}</> },
  { key: 'clientId', label: 'Member ID', type: 'text', width: 100, value: (l) => String(l.clientId) },
  { key: 'type', label: 'Loan type', width: 180, value: (l) => l.typeName },
  { key: 'ref', label: 'Reference', width: 100, value: (l) => String(l.refNo) },
  { key: 'outstanding', label: 'Outstanding', type: 'money', sum: true, value: (l) => l.outstanding },
  { key: 'pastDue', label: 'Past-due principal', type: 'money', sum: true, value: (l) => l.pastDuePrincipal },
  { key: 'days', label: 'Days late', type: 'number', value: (l) => l.daysPastDue },
  { key: 'since', label: 'Late since', type: 'date', value: (l) => l.pastDueSince },
  { key: 'bucket', label: 'Age', width: 100, value: (l) => (l.bucket === 'OVER-365' ? 'Over 365' : l.bucket) },
  { key: 'dosri', label: 'DOSRI', width: 140, hidden: true, value: (l) => l.dosri },
]

const TYPE_COLUMNS: GridColumn<ParResult['types'][number]>[] = [
  { key: 'name', label: 'Loan type', width: 220, value: (t) => t.name },
  { key: 'loans', label: 'Loans', type: 'number', sum: true, value: (t) => t.ratio.loans },
  { key: 'outstanding', label: 'Outstanding', type: 'money', sum: true, value: (t) => t.ratio.outstanding },
  { key: 'pastDueLoans', label: 'Past-due loans', type: 'number', sum: true, value: (t) => t.ratio.pastDueLoans },
  { key: 'par1', label: 'PAR', type: 'money', sum: true, value: (t) => t.ratio.par1 },
  { key: 'par1Ratio', label: 'PAR %', type: 'percent', value: (t) => t.ratio.par1Ratio },
  { key: 'par30', label: 'PAR 30', type: 'money', sum: true, value: (t) => t.ratio.par30 },
  { key: 'par30Ratio', label: 'PAR 30 %', type: 'percent', value: (t) => t.ratio.par30Ratio },
]

const loanKey = (l: ParLoan) => `${l.clientId}/${l.typeCode}/${l.refNo}`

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
  const [tab, setTab] = useState(0)
  const x = r.result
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

      <Box component="section" sx={{ mt: 3 }}>
        <Tabs value={tab} onChange={(_, v: number) => setTab(v)} aria-label="Portfolio at risk breakdown" className="no-print" sx={{ mb: 1.5, borderBottom: 1, borderColor: 'divider' }}>
          {TABS.map((t, i) => (
            <Tab key={t} id={`par-tab-${i}`} aria-controls={`par-panel-${i}`}
              label={i === 2 && x.dosri.over60.length > 0
                ? <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center' }}>{t}<Chip size="small" color="error" label={`${x.dosri.over60.length} over 60 days`} /></Stack>
                : t} />
          ))}
        </Tabs>
        <Panel i={0} tab={tab}>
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
        </Panel>
        <Panel i={1} tab={tab}>
        <DataGrid rows={x.types} columns={TYPE_COLUMNS} rowKey={(t) => String(t.typeCode)} label="Portfolio at risk by loan type" maxHeight={360} search={x.types.length > 8}
          storageKey="par:types" emptyText="No open loans on this date."
          exportName={`par-by-loan-type-${r.asOf}`} exportTitle={['Portfolio at risk by loan type', `As of ${r.asOf} · branch ${r.branchCode}`]} onExport={(_, n) => { void logExport('REPORT', 'portfolio-at-risk', n) }} />
        </Panel>
        <Panel i={2} tab={tab}>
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
        {x.dosri.over60.length > 0 && <Box sx={{ mt: 1 }}><DataGrid rows={x.dosri.over60} columns={LOAN_COLUMNS} rowKey={loanKey} label="DOSRI loans more than 60 days late" maxHeight={300} search={false} storageKey="par:loans"
          exportName={`dosri-over-60-days-${r.asOf}`} exportTitle={['DOSRI loans more than 60 days late', `As of ${r.asOf} · branch ${r.branchCode}`]} onExport={(_, n) => { void logExport('REPORT', 'portfolio-at-risk', n) }} /></Box>}
        </Panel>
      </Box>

      <Section title={`Past-due loans (${x.pastDue.length.toLocaleString()})`}>
        {x.pastDue.length === 0
          ? <Typography color="text.secondary">No loan has a missed payment on this date.</Typography>
          : <DataGrid rows={x.pastDue} columns={LOAN_COLUMNS} rowKey={loanKey} label="Past-due loans" maxHeight={480} storageKey="par:loans"
              exportName={`past-due-loans-${r.asOf}`} exportTitle={['Past-due loans', `As of ${r.asOf} · branch ${r.branchCode}`]} onExport={(_, n) => { void logExport('REPORT', 'portfolio-at-risk', n) }} />}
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
        {r && <Button startIcon={<FiGrid />} onClick={() => { save(`portfolio-at-risk-${r.asOf}.xlsx`, xlsxBytes(parWorkbook(r)), XLSX_TYPE); void logExport('REPORT', 'portfolio-at-risk', r.result.pastDue.length) }}>Excel</Button>}
        {r && <Button startIcon={<FiDownload />} onClick={() => { save(`portfolio-at-risk-${r.asOf}.csv`, '\uFEFF' + parCsv(r), 'text/csv;charset=utf-8'); void logExport('REPORT', 'portfolio-at-risk', r.result.pastDue.length) }}>CSV</Button>}
        {r && <Button startIcon={<FiPrinter />} onClick={() => window.print()}>Print</Button>}
      </Box>
      {run.isPending && <Loading what="the portfolio at risk" />}
      {r && !run.isPending && <Report r={r} />}
    </Box>
  )
}

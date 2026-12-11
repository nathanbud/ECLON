import { Box, Button, Chip, Stack, Tab, Tabs, TextField, Typography } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiDownload, FiExternalLink, FiGrid, FiPrinter } from 'react-icons/fi'
import { getPortfolioAtRisk, type PortfolioAtRisk as Result } from '../api/par'
import { logExport } from '../api/privacy'
import { ScreenTitle } from '../appleUi'
import { useMe } from '../session'
import { Alert } from '../ui/Alert'
import { BranchSelect } from '../ui/BranchSelect'
import { Loading } from '../ui/Loading'
import { money } from '../ui/format'
import { notifyError } from '../ui/notices'
import { parCsv, parWorkbook } from './par'
import { AgeView, DosriView, PastDueView, TypesView } from './parViews'
import { openParWindow, type ParPart } from '../detachedWindow'
import { XLSX_TYPE, xlsxBytes } from '../ui/xlsx'
import { bucketColor, Tile } from './ReceivablesAging'
import { saveDownload } from '../ui/download'


const today = () => new Date().toLocaleDateString('en-CA')
const pct = (n: number) => `${n.toFixed(2)}%`

/** Saves through the app's one save routine: the progress pop-up, and the Coop_System folder on the Desktop in the desktop app. */
function save(name: string, content: string | Uint8Array, type: string) {
  void saveDownload(name, content, { type }).catch(notifyError)
}

/** The breakdowns shown one at a time; printing shows them all, one after the other, each under its name. */
const TABS = ['By age', 'By loan type', 'DOSRI loans']

/** Opens a part of the report in a window of its own. */
function OpenButton({ what, onOpen }: { what: string; onOpen: () => void }) {
  return <Button size="small" className="no-print" startIcon={<FiExternalLink />} onClick={onOpen} aria-label={`Open ${what} in a new window`}>Open in a new window</Button>
}

function Panel({ i, tab, onOpen, children }: { i: number; tab: number; onOpen: () => void; children: ReactNode }) {
  return (
    <Box role="tabpanel" id={`par-panel-${i}`} aria-labelledby={`par-tab-${i}`} sx={{ display: tab === i ? 'block' : 'none', '@media print': { display: 'block', mb: 3 } }}>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: -1, mb: 0.5 }}><OpenButton what={TABS[i]} onOpen={onOpen} /></Box>
      <Typography variant="subtitle2" component="h2" sx={{ display: 'none', mb: 1, '@media print': { display: 'block' } }}>
        {i === 2 ? 'Loans of directors, officers, staff and related interests (DOSRI)' : `Portfolio at risk ${TABS[i].toLowerCase()}`}
      </Typography>
      {children}
    </Box>
  )
}

function Section({ title, onOpen, children }: { title: string; onOpen?: () => void; children: ReactNode }) {
  return (
    <Box component="section" sx={{ mt: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <Typography variant="subtitle2" component="h2" sx={{ flex: 1 }}>{title}</Typography>
        {onOpen && <OpenButton what="the past-due loans" onOpen={onOpen} />}
      </Box>
      {children}
    </Box>
  )
}

function Report({ r }: { r: Result }) {
  const [tab, setTab] = useState(0)
  const open = (part: ParPart) => () => { if (!openParWindow(part, r.branchCode, r.asOf)) notifyError(new Error('The window could not be opened. Allow pop-ups for this app and try again; the report is still here.')) }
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
        <Panel i={0} tab={tab} onOpen={open('age')}><AgeView r={r} /></Panel>
        <Panel i={1} tab={tab} onOpen={open('types')}><TypesView r={r} /></Panel>
        <Panel i={2} tab={tab} onOpen={open('dosri')}><DosriView r={r} /></Panel>
      </Box>

      <Section title={`Past-due loans (${x.pastDue.length.toLocaleString()})`} onOpen={x.pastDue.length ? open('pastdue') : undefined}>
        <PastDueView r={r} />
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

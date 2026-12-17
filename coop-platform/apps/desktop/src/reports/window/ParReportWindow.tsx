import { Box, Button, Chip, Stack, Tab, Tabs, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiDownload, FiExternalLink } from 'react-icons/fi'
import { downloadReport } from '../../api'
import { getPortfolioAtRisk, type PortfolioAtRisk as Result } from '../../api/par'
import { logExport } from '../../api/privacy'
import { openParWindow, type ParPart } from '../../detachedWindow'
import { Alert } from '../../ui/Alert'
import { saveDownload } from '../../ui/download'
import { money } from '../../ui/format'
import { LoadingBlock } from '../../ui/Loading'
import { notifyError } from '../../ui/notices'
import { bucketColor } from '../bucketColor'
import { parCsv } from '../par'
import { AgeView, DosriView, PastDueView, TypesView } from '../parViews'
import Tile from '../Tile'
import FileButtons from './FileButtons'
import ReportWindowFrame from './ReportWindowFrame'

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
    <Box>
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
    </Box>
  )
}

/**
 * Portfolio at Risk in its report window (Reports > Loans > Portfolio at Risk, Run): the headline figures, the spread by age, the breakdowns in tabs (each can open in a
 * window of its own) and the past-due loans. Excel (a sheet per part) and PDF come from the server for the same branch and date; CSV is made here; printing shows every part.
 */
export default function ParReportWindow({ branch, asOf }: { branch: number; asOf: string }) {
  const run = useQuery({ queryKey: ['portfolio-at-risk', branch, asOf], queryFn: () => getPortfolioAtRisk(branch, asOf), staleTime: Infinity, retry: false })
  const r = run.data
  const files = r && (
    <>
      <FileButtons save={(kind) => downloadReport('par', { branchCode: String(branch), asOf }, kind, `portfolio-at-risk-${asOf}`)} />
      <Button size="small" startIcon={<FiDownload />} onClick={() => { save(`portfolio-at-risk-${r.asOf}.csv`, '\uFEFF' + parCsv(r), 'text/csv;charset=utf-8'); void logExport('REPORT', 'portfolio-at-risk', r.result.pastDue.length) }}>CSV</Button>
    </>
  )
  return (
    <ReportWindowFrame title="Portfolio at Risk" ready={!!r} onRefresh={() => { void run.refetch() }} refreshing={run.isFetching} actions={files}
      lines={[`As of ${asOf} · branch ${branch} · loans aged by how late their oldest unpaid instalment is`, r && `Run by ${r.ranBy} on ${r.ranAt.replace('T', ' ').slice(0, 19)}`]}>
      <LoadingBlock q={run} what="the portfolio at risk" />
      {r && <Report r={r} />}
    </ReportWindowFrame>
  )
}

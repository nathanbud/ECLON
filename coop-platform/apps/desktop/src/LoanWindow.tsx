import { alpha, Box, Button, Chip, Tab, Tabs, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiFileText } from 'react-icons/fi'
import { getLoanDetail, type LoanDetail as LoanDetailData, type LoanItem } from './api'
import { Surface } from './appleUi'
import { appBackground, LIGHT } from './glass'
import { WindowControls } from './TopBar'
import LoanProfileDialog from './LoanProfileDialog'
import { LedgerTable, nextDueIndex, ScheduleTable } from './LoansTab'
import { useLoanTools } from './loanTools/LoanTools'
import { LoanToolsMenu } from './loanTools/LoanToolsMenu'
import { fmtDate } from './profile/format'
import TransactionDialog, { type TxKey } from './TransactionDialog'
import { CardBar, Figure } from './ui/AccountCard'
import { moneyOr, tabular } from './ui/format'
import { LoadingBlock } from './ui/Loading'
import { SURFACE_RADIUS } from './theme'

const money = (n: number | null | undefined) => moneyOr(n, '—')
/** Lets the window be moved by dragging the title bar (it has no system title bar). */
const drag = { 'data-tauri-drag-region': '' }
/** Stands in for the loan until it has loaded. */
const PLACEHOLDER = { typeCode: 0, type: null, refNo: 0, status: 0, statusName: '', amount: 0, date: null, terms: 0, termUnit: null, paymentMode: null, interestRate: null, amortization: null,
  firstDue: null, maturity: null, purpose: null, collateral: null, collateralAmount: null, restructured: false, renewals: 0, outstanding: 0, principalPaid: 0, interestPaid: 0,
  pastDuePrincipal: 0, daysPastDue: 0, nextDueDate: null, nextDuePrincipal: null, nextDueInterest: null, lastPayment: null } satisfies LoanItem
const statusColor = (l: LoanItem) => (l.status === 11 ? 'success' : l.status === 12 || l.status === 13 ? 'error' : 'default')

/** One group of the details band: its sections sit side by side on a wide window (a line between them) and stack on a narrow one. */
const group = { px: 1.75, py: 1.25, minWidth: 0, borderColor: 'divider', borderTop: { xs: 1, md: 0 }, borderLeft: { xs: 0, md: 1 }, '&:first-of-type': { borderTop: 0, borderLeft: 0 } } as const

/** A titled group of label-over-value facts in the details band. */
function Facts({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <Box component="section" aria-label={title} sx={group}>
      <Typography variant="overline" component="h2" color="text.secondary">{title}</Typography>
      <Box component="dl" sx={{ m: 0, mt: 0.5, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '8px 16px' }}>
        {rows.map(([k, v]) => (
          <Box key={k} sx={{ minWidth: 0 }}>
            <Typography component="dt" variant="caption" color="text.secondary">{k}</Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0, overflowWrap: 'anywhere', ...tabular }}>{v}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

/** The details band under the figures, full width: the loan's terms, what it is for and what secures it, what has been paid, its co-makers and remarks. */
function LoanFacts({ l, d }: { l: LoanItem; d: LoanDetailData }) {
  const extra = (d.coMakers.length > 0 ? 1 : 0) + (d.remarks ? 1 : 0)
  return (
    <Surface label="Loan details">
      {l.pastDuePrincipal > 0 && (
        <Typography role="status" variant="body2" color="error" sx={(t) => ({ px: 1.75, py: 0.75, bgcolor: alpha(t.palette.error.main, 0.07), borderBottom: 1, borderColor: 'divider' })}>
          Principal past due {money(l.pastDuePrincipal)}; the oldest unpaid instalment is {l.daysPastDue} days late.
        </Typography>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: `minmax(0, 2.2fr) minmax(0, 1.2fr) minmax(0, 1.4fr)${' minmax(0, 1.2fr)'.repeat(extra)}` } }}>
      <Facts title="Terms" rows={[
        ['Released', fmtDate(l.date) ?? '—'], ['Term', `${l.terms} ${l.termUnit?.toLowerCase() ?? ''}`.trim()],
        ['First due', fmtDate(l.firstDue) ?? '—'], ['Matures', fmtDate(l.maturity) ?? '—'],
        ['Interest', l.interestRate == null ? '—' : `${l.interestRate.toFixed(2)}%`], ['Amortization', l.amortization ?? '—'],
        ['Payment', l.paymentMode ?? '—'], ['Renewals', String(l.renewals)],
      ]} />
      <Facts title="Purpose and security" rows={[
        ['Purpose', l.purpose ?? '—'], ['Collateral', l.collateral ? `${l.collateral}${l.collateralAmount ? ` · ${money(l.collateralAmount)}` : ''}` : '—'],
      ]} />
      <Facts title="Payments" rows={[
        ['Principal paid', money(l.principalPaid)], ['Interest paid', money(l.interestPaid)], ['Last payment', fmtDate(l.lastPayment) ?? '—'],
      ]} />
      {d.coMakers.length > 0 && (
        <Box component="section" aria-label="Co-makers" sx={group}>
          <Typography variant="overline" component="h2" color="text.secondary">Co-makers</Typography>
          <Box component="ul" sx={{ m: 0, mt: 0.5, p: 0, listStyle: 'none', display: 'grid', gap: 0.75 }}>
            {d.coMakers.map((c, i) => (
              <Box component="li" key={`${c.clientId}-${i}`}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.name ?? `Member ${c.clientId}`}</Typography>
                {c.address && <Typography variant="caption" component="p" color="text.secondary">{c.address}</Typography>}
              </Box>
            ))}
          </Box>
        </Box>
      )}
      {d.remarks && (
        <Box component="section" aria-label="Remarks" sx={group}>
          <Typography variant="overline" component="h2" color="text.secondary">Remarks</Typography>
          <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>{d.remarks}</Typography>
        </Box>
      )}
      </Box>
    </Surface>
  )
}

/**
 * One member's loan in a window of its own (Member profile > Accounts > Loans, Open in new window), so it can be seen whole: the figures and how much is
 * repaid across the top, the loan's details in a full-width band under them, and the schedule and ledger filling the rest, their headers fixed while
 * the rows scroll.
 * Read only, like the Loans tab; the Loan profile opens from the header. It asks the main window for the sign-in, so signing out there closes this one too.
 */
export default function LoanWindow() {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const [b, c, t, r] = ['b', 'c', 't', 'r'].map((k) => Number(q.get(k)))
  const valid = [b, c, t, r].every((n) => Number.isFinite(n) && n > 0)
  const query = useQuery({ queryKey: ['member-loan', b, c, t, r], queryFn: () => getLoanDetail(b, c, t, r), enabled: valid, retry: false })
  const [profile, setProfile] = useState(false)
  const [tab, setTab] = useState(0)
  const [tx, setTx] = useState<TxKey | null>(null)
  const d = query.data
  const l = d?.loan
  // The tools need the loan; until it has loaded they have nothing to work on (the keys then do nothing harmful: the dialogs wait for it).
  const tools = useLoanTools({ branchCode: b, clientId: c, loan: l ?? PLACEHOLDER, detail: d, showTab: (t) => setTab(t) })
  const repaid = l && l.amount > 0 ? ((l.amount - l.outstanding) / l.amount) * 100 : 0
  const counts = d ? { paid: d.schedule.filter((s) => s.state === 'PAID').length, late: d.schedule.filter((s) => s.state === 'PAST_DUE').length } : null
  const next = d ? d.schedule[nextDueIndex(d.schedule)] : undefined
  return (
    <Box component="main" sx={(th) => ({ height: '100dvh', display: 'flex', flexDirection: 'column', gap: 1.5, p: 2, background: appBackground(th), overflow: 'auto' })}>
        {/* The window's own title bar, like the main window's: its name and the Loan menu (Alt+L) in one row, then the window buttons; drag it to move the window. */}
        <Box component="nav" aria-label="Title bar" {...drag} sx={(th) => ({
          mx: -2, mt: -2, pl: 1.5, pr: 0, height: 44, flex: 'none', display: 'flex', alignItems: 'center', gap: 1, borderBottom: 1, borderColor: 'divider',
          bgcolor: th.palette.mode === 'dark' ? 'rgba(28,28,30,0.72)' : LIGHT.bar, backdropFilter: 'blur(20px)', userSelect: 'none',
        })}>
          <Typography {...drag} variant="subtitle2" component="span" sx={{ whiteSpace: 'nowrap', ...tabular }}>{valid ? `Loan #${r}` : 'Loan'}</Typography>
          {l && <LoanToolsMenu loan={`${l.type ?? `Type ${l.typeCode}`} #${l.refNo}`} onRun={tools.run} />}
          <Box {...drag} sx={{ flex: 1, alignSelf: 'stretch' }} />
          <WindowControls />
        </Box>
      {!valid && <Typography color="error" role="alert">This window was opened without a loan to show. Close it and open the loan again from the member's Loans tab.</Typography>}
      {valid && !l && <LoadingBlock q={query} what="the loan" />}
      {l && d && (
        <>
          <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', flex: 'none' }}>
            <Box aria-hidden sx={(th) => ({ width: 36, height: 36, display: 'grid', placeItems: 'center', borderRadius: `${SURFACE_RADIUS}px`, color: th.palette.primary.main, bgcolor: alpha(th.palette.primary.main, 0.12), fontSize: 17 })}><FiFileText /></Box>
            <Box sx={{ flex: 1, minWidth: 200 }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
                <Typography variant="h4" component="h1">{l.type ?? `Type ${l.typeCode}`}</Typography>
                <Typography variant="h6" component="span" color="text.secondary" sx={tabular}>#{l.refNo}</Typography>
                <Chip size="small" variant="outlined" label={l.statusName} color={statusColor(l)} />
                {l.restructured && <Chip size="small" variant="outlined" label="Restructured" />}
              </Box>
              <Typography variant="body2" color="text.secondary">
                Released {fmtDate(l.date) ?? '—'} · {l.terms} {l.termUnit?.toLowerCase() ?? ''}{l.paymentMode ? `, ${l.paymentMode.toLowerCase()}` : ''} · matures {fmtDate(l.maturity) ?? '—'}
              </Typography>
            </Box>
            <Button variant="outlined" onClick={() => setProfile(true)}>Loan profile</Button>
          </Box>

          <Box sx={{ display: 'grid', gap: 1, flex: 'none', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(0, 1fr)) minmax(220px, 1.4fr)' } }}>
            <Figure label="Amount" value={money(l.amount)} />
            <Figure label="Outstanding" value={money(l.outstanding)} />
            <Figure label="Past due" value={l.pastDuePrincipal > 0 ? money(l.pastDuePrincipal) : 'None'} tone={l.pastDuePrincipal > 0 ? 'error' : undefined} />
            <Figure label="Next due" value={next ? `${fmtDate(next.dueDate)} · ${money(next.principalDue + next.interestDue)}` : '—'} />
            <Box sx={{ px: 1.5, py: 1, borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: 'divider', gridColumn: { xs: '1 / -1', md: 'auto' }, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <Typography variant="caption" component="p" color="text.secondary" sx={{ fontWeight: 600, mb: 0.5 }}>Principal repaid · {Math.round(repaid)}%</Typography>
              <CardBar value={repaid} tone={l.pastDuePrincipal > 0 ? 'error' : 'success'} label="Principal repaid">{money(l.amount - l.outstanding)} of {money(l.amount)}</CardBar>
            </Box>
          </Box>

          <Box sx={{ flex: 'none' }}><LoanFacts l={l} d={d} /></Box>

          <Box sx={{ flex: 1, minHeight: 280, display: 'flex' }}>
            <Box sx={(th) => ({ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: `${SURFACE_RADIUS}px` , border: 1, borderColor: 'divider', bgcolor: alpha(th.palette.background.paper, 0.6) })}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, borderBottom: 1, borderColor: 'divider', flex: 'none', flexWrap: 'wrap' }}>
                <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ flex: 1 }} aria-label="Schedule and ledger">
                  <Tab label={`Schedule (${d.schedule.length})`} />
                  <Tab label={`Ledger (${d.entries.length}${d.entriesTruncated ? '+' : ''})`} />
                </Tabs>
                {tab === 0 && counts && (
                  <Box sx={{ display: 'flex', gap: 0.75 }}>
                    <Chip size="small" color="success" variant="outlined" label={`${counts.paid} paid`} />
                    {counts.late > 0 && <Chip size="small" color="error" variant="outlined" label={`${counts.late} past due`} />}
                    <Chip size="small" variant="outlined" label={`${d.schedule.length - counts.paid - counts.late} to come`} />
                  </Box>
                )}
              </Box>
              <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                {tab === 0 && <ScheduleTable rows={d.schedule} window />}
                {tab === 1 && <Box sx={{ p: d.entriesTruncated ? 1 : 0 }}><LedgerTable entries={d.entries} truncated={d.entriesTruncated} onTx={setTx} window /></Box>}
              </Box>
            </Box>
          </Box>

          {tools.dialog}
          {profile && <LoanProfileDialog branchCode={b} clientId={c} typeCode={t} refNo={r} onClose={() => setProfile(false)} />}
          {tx && <TransactionDialog id={{ branchCode: b, clientId: c }} tx={tx} onClose={() => setTx(null)} />}
        </>
      )}
    </Box>
  )
}

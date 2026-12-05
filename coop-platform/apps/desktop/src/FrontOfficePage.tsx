import AccountTypesPage from './AccountTypesPage'
import TellerLimitsPage from './TellerLimitsPage'
import { Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, IconButton, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography } from '@mui/material'
import { Alert } from './ui/Alert'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FiChevronLeft, FiChevronRight, FiCopy, FiEdit2, FiPlus, FiPrinter, FiSave, FiSearch, FiSend, FiTrash2, FiX } from 'react-icons/fi'
import PassbookPanel from './PassbookPanel'
import {
  createFoDraft, deleteFoDraft, getFoDraft, getFoDuplicates, getFoSetup, getFoTellerTotals, getFoTransaction, getLookups, listFoTransactions, updateFoDraft,
  type FoClientAccount, type FoColumn, type FoDraftPayload, type FoDraftRow, type FoSetup, type FoSummary,
  getTdMaturityCount, getBusinessDayStatus, getFoHandoverMine,
} from './api'
import CashHandoverPanel from './CashHandoverPanel'
import { BankCashPanel } from './BankCashPanel'
import { ChequeClearingPanel } from './ChequeClearingPanel'
import { ChequeReturnPanel } from './ChequeReturnPanel'
import { TimeDepositNoticesPanel } from './TimeDepositNoticesPanel'
import DrawerClose from './DrawerClose'
import FoFindDialog from './FoFindDialog'
import SavingsTellerPanel, { TellerRightsNotice } from './SavingsTellerPanel'
import { useLeaveGuard } from './leaveGuard'
import { LoanReleasePanel } from './LoanReleasePanel'
import { VoucherPayoutPanel } from './VoucherPayoutPanel'
import { WaitingVouchersPanel } from './WaitingVouchersPanel'
import DraftPostDialog from './DraftPostDialog'
import DrawerOpen from './DrawerOpen'
import { TimeDepositAccrualPanel } from './TimeDepositAccrualPanel'
import { OverrideAsk, OverridesCard } from './Overrides'
import { usePulse } from './pulse'
import ReceiptDialog from './Receipt'
import TemplatesMenu, { useTemplates, type FoTemplate } from './Templates'
import FoTransactionForm, { emptyForm, formTotals, money, newLine, type FoExtras, type FoForm } from './FoTransactionForm'
import { appBackground, glass } from './glass'
import { useMe } from './session'
import { LoadingBlock } from './ui/Loading'
import { notify, notifyError } from './ui/notices'
import { SURFACE_RADIUS } from './theme'
import { featureOn, useFeaturesOff, type Feature } from './ui/features'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl+'
/** The same keys as aria-keyshortcuts writes them, so a screen reader announces each toolbar button's shortcut (the tooltip shows MOD). */
const ARIA_MOD = isMac ? 'Meta+' : 'Control+'
const mod = (e: KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey)

type Shown =
  | { kind: 'none' }
  | { kind: 'txn'; year: number; module: number; code: number; ctlNo: number }
  | { kind: 'draft'; id: number | null }

/** The window's many tabs, grouped by what the teller is doing: one row of areas, and a second row of kinds only when an area has several. */
const GROUPS: { key: string; label: string; tabs: string[] }[] = [
  { key: 'members', label: 'Teller', tabs: ['accounts'] },
  { key: 'passbook', label: 'Passbook', tabs: ['passbook'] },
  { key: 'summary', label: 'Summary', tabs: ['summary'] },
  { key: 'cash', label: 'Cash', tabs: ['receipt', 'disburse', 'encashment', 'otc', 'handover', 'bank'] },
  { key: 'sales', label: 'Sales', tabs: ['sales', 'salesReturn'] },
  { key: 'td', label: 'Time Deposits', tabs: ['tdmaturity', 'tdaccrual'] },
]
/**
 * The window's own setup, for administrators only (the server checks again): the cash types and drawers people hold, and teller limits. These are
 * screens of the app, not transaction tabs from the server's list.
 */
const SETUP_GROUP = { key: 'setup', label: 'Setup', tabs: ['drawers', 'limits'] }
const SETUP_LABELS: Record<string, string> = { drawers: 'Cash and teller drawers', limits: 'Teller limits' }
const isSetupTab = (k: string) => SETUP_GROUP.tabs.includes(k)
/** Tabs that open an entry form (the others are panels with their own screens). Receipt is for other receipts (fees, rent, collections). */
/** Areas of the window that belong to an area a cooperative can switch off (Settings > System > Features). */
const GROUP_FEATURE: Record<string, Feature> = { passbook: 'passbook', td: 'timedeposits' }
const FORM_TABS = ['receipt', 'encashment', 'otc', 'bank', 'sales', 'salesReturn']
/** Left out of the window: member withdrawals are posted in the Teller area, dividends on Accounting > Dividends. */
const HIDDEN_TABS = ['withdrawal', 'dividend']
/** The draft types that can be posted (documentation/general-voucher-map.md): Cash Receipt, Cash Voucher, Check Voucher, Misc Disbursement. */
const POSTABLE = [10, 21, 22, 24]

const NO_EXTRAS: FoExtras = { ctl: '', time: '', cheques: [], allocations: [], cash: [] }
const num = (s: string) => {
  const n = Number(s.replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

const toPayload = (f: FoForm): FoDraftPayload => ({
  trCode: f.trCode ?? 0, date: f.date, batchNo: f.batchNo, dept: f.dept, clientId: f.clientId, clientName: f.clientName, refNo: f.refNo, explanation: f.explanation,
  lines: f.lines.filter((l) => l.accountCode || num(l.debit) || num(l.credit))
    .map((l) => ({ accountCode: l.accountCode, accountDesc: l.accountDesc, acctNum: l.acctNum, debit: l.debit || '0', credit: l.credit || '0', dept: l.dept ?? f.dept, slc: l.slc ?? null, slt: l.slt ?? null })),
  denominations: Object.entries(f.denoms).filter(([, q]) => q).map(([id, qty]) => ({ typeId: Number(id), qty })),
})

const fromPayload = (p: FoDraftPayload): FoForm => ({
  trCode: p.trCode, date: p.date, batchNo: p.batchNo, dept: p.dept, clientId: p.clientId, clientName: p.clientName ?? '', refNo: p.refNo, explanation: p.explanation,
  lines: p.lines.length
    ? p.lines.map((l) => ({ ...newLine(), accountCode: l.accountCode, accountDesc: l.accountDesc, acctNum: l.acctNum, debit: num(l.debit) ? l.debit : '', credit: num(l.credit) ? l.credit : '', dept: l.dept, slc: l.slc ?? null, slt: l.slt ?? null }))
    : [newLine(), newLine()],
  denoms: Object.fromEntries(p.denominations.map((d) => [d.typeId, d.qty])),
})

/** The current time, ticking every second. */
function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

const longDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'long', day: 'numeric' })

/**
 * "Teller's / Cashier's totals", as in the old summary tab: what the teller started with, took in and paid out, what is
 * pending, and what should be in the drawer, for cash and for cheques not yet banked (COCI).
 */
function TellerTotalsCard({ date, onDate, totals }: { date: string; onDate: (d: string) => void; totals: ReturnType<typeof getFoTellerTotals> extends Promise<infer T> ? T : never }) {
  const now = useNow()
  const rows: { label: string; pick: (c: FoColumn) => number; bold?: boolean; indent?: boolean; heading?: boolean }[] = [
    { label: 'Beginning Balance', pick: (c) => c.beginning },
    { label: 'IN', pick: (c) => c.in },
    { label: 'OUT', pick: (c) => c.out },
    { label: 'Pending', pick: () => 0, heading: true },
    { label: 'IN', pick: (c) => c.pendingIn, indent: true },
    { label: 'OUT', pick: (c) => c.pendingOut, indent: true },
    { label: 'Ending Balance', pick: (c) => c.ending, bold: true },
  ]
  return (
    <Box sx={(t) => ({ p: 2, flexShrink: 0, ...glass(t) })}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap', mb: 1.5 }}>
        <Typography variant="subtitle2" component="p" sx={{ maxWidth: 240 }}>{totals.person ?? ''}</Typography>
        <Box sx={{ textAlign: 'right' }}>
          <TextField label="Date" type="date" size="small" value={date} onChange={(e) => onDate(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
          <Typography variant="body2" sx={{ mt: 0.5, fontVariantNumeric: 'tabular-nums' }} color="text.secondary">
            {longDate(date)} · {now.toLocaleTimeString()}
          </Typography>
        </Box>
      </Box>
      <Typography variant="h5" component="h2" sx={{ textAlign: 'center', letterSpacing: '0.04em', mb: 1.5 }}>TELLER’S / CASHIER’S TOTALS</Typography>
      <Table size="small" aria-label="Teller totals" sx={{ '& td, & th': { borderBottom: 'none', py: 0.6 } }}>
        <TableHead>
          <TableRow>
            <TableCell />
            {['CASH', 'COCI', 'TOTAL'].map((h) => <TableCell key={h} align="right" sx={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.06em' }}>{h}</TableCell>)}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={`${r.label}-${i}`} sx={r.bold ? { '& td': { borderTop: '1px solid', borderColor: 'divider', fontWeight: 700 } } : undefined}>
              <TableCell sx={{ pl: r.indent ? 4 : 2, fontSize: 13, fontWeight: r.bold || r.heading ? 700 : 400 }}>{r.label}{r.heading ? ':' : ''}</TableCell>
              {[totals.cash, totals.coci, totals.total].map((c, k) => (
                <TableCell key={k} align="right" sx={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{r.heading ? '' : money(r.pick(c))}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  )
}

/** The summary tab: the teller's totals, a count of the drawer, and the day's transactions. Choosing one opens it. */
function SummaryPanel({ setup, onOpen }: { setup: FoSetup; onOpen: (t: FoSummary, all: FoSummary[]) => void }) {
  const [date, setDate] = useState(setup.systemDate)
  const ids = useMemo(() => setup.tabs.flatMap((t) => t.types).filter((t) => t.canFind).map((t) => t.id), [setup])
  const totals = useQuery({ queryKey: ['fo-totals', date], queryFn: () => getFoTellerTotals(date), staleTime: 30_000 })
  const { data, error, isFetching } = useQuery({ queryKey: ['fo-summary', date, ids], queryFn: () => listFoTransactions(date, ids, ''), enabled: ids.length > 0 })
  const rows = useMemo(() => data ?? [], [data])

  return (
    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'minmax(380px, 560px) minmax(0, 1fr)', flex: 1, minHeight: 0 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0, overflow: 'auto', pr: 0.25 }}>
        <OverridesCard />
        {totals.data && totals.data.known && (
          <>
            <TellerTotalsCard date={date} onDate={setDate} totals={totals.data} />
            <DrawerClose setup={setup} date={date} />
          </>
        )}
        {totals.data && !totals.data.known && (
          <Box sx={(t) => ({ p: 2, ...glass(t) })}>
            <TextField label="Date" type="date" size="small" value={date} onChange={(e) => setDate(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ mb: 1.5 }} />
            <Alert severity="info">{totals.data.reason}</Alert>
          </Box>
        )}
        <LoadingBlock q={totals} what="the teller's totals" />
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minHeight: 0, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="overline" sx={{ display: 'block' }} color="text.secondary">Transactions of the day</Typography>
          {isFetching && <CircularProgress size={16} aria-label="Loading" />}
        </Box>
        {error && <Alert severity="error">{(error as Error).message}</Alert>}
        <Box sx={(t) => ({ flex: 1, minHeight: 0, overflow: 'auto', ...glass(t) })}>
          <Table size="small" stickyHeader aria-label="Transactions of the day">
            <TableHead>
              <TableRow><TableCell>Time</TableCell><TableCell>Type</TableCell><TableCell>Control no.</TableCell><TableCell>Member</TableCell><TableCell align="right">Amount</TableCell></TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow
                  key={`${r.year}-${r.module}-${r.code}-${r.ctlNo}`} hover tabIndex={0} sx={{ cursor: 'pointer' }}
                  onClick={() => onOpen(r, rows)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(r, rows) }}
                >
                  <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.time?.slice(0, 5)}</TableCell><TableCell>{r.type}</TableCell><TableCell>{r.ctlNo}</TableCell>
                  <TableCell sx={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.clientName ?? '—'}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(r.total)}</TableCell>
                </TableRow>
              ))}
              {!isFetching && rows.length === 0 && <TableRow><TableCell colSpan={5}><Typography sx={{ p: 2, textAlign: 'center' }} color="text.secondary">No transactions on this date.</Typography></TableCell></TableRow>}
            </TableBody>
          </Table>
          {rows.length >= 200 && <Typography variant="body2" sx={{ p: 1.5 }} color="text.secondary">Showing the latest 200 of the day.</Typography>}
        </Box>
      </Box>
    </Box>
  )
}

/**
 * The teller / front office window, after the old "Front Office Transaction Processing" screen. Posted transactions are
 * shown read-only. New transactions are drafts: checked (accounts exist, debits and credits are counted) and kept for
 * later, but never posted. Nothing here writes to the ledger.
 */
/** How many wait under a tab, as a small orange count after its name (a badge above the name was cut off by the tab strip). */
function Count({ n }: { n: number }) {
  return (
    <Box component="span" aria-label={`${n} waiting`} sx={{ ml: 0.75, px: 0.6, minWidth: 18, height: 18, borderRadius: `${SURFACE_RADIUS}px`, bgcolor: 'warning.main', color: '#fff', fontSize: 11, fontWeight: 600, lineHeight: '18px', display: 'inline-block', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
      {n > 99 ? '99+' : n}
    </Box>
  )
}

/**
 * Says so above the transactions while the open business day is not today. While no day is open at all, the notice across the top of every screen
 * (`BusinessDayClosedNotice` in App) says so instead, so it is not shown twice here.
 */
function BusinessDayNotice({ onOpen }: { onOpen?: () => void }) {
  const q = useQuery({ queryKey: ['business-day-status'], queryFn: getBusinessDayStatus, refetchInterval: 60_000, retry: false, staleTime: 15_000 })
  const s = q.data
  if (!s || !s.inUse || !s.openDate) return null
  const action = onOpen && <Button color="inherit" size="small" onClick={onOpen}>Business Day</Button>
  if (s.openDate !== s.calendarDate) {
    return <Alert severity="info" sx={{ flexShrink: 0 }} action={action}>Postings are dated on the open business day, {s.openWords}, not today. End Day closes it.</Alert>
  }
  return null
}

export default function FrontOfficePage({ onBusinessDay, initialTab }: { onBusinessDay?: () => void; initialTab?: string | null } = {}) {
  const qc = useQueryClient()
  const me = useMe()
  const isAdmin = !!me?.admin
  const off = useFeaturesOff()
  const { data: setup, error, isLoading } = useQuery({ queryKey: ['fo-setup'], queryFn: getFoSetup, staleTime: 5 * 60_000 })
  const { data: lk } = useQuery({ queryKey: ['lookups'], queryFn: getLookups, staleTime: 300_000 /* re-read every 5 minutes, like the server, so a value added to a lookup table appears */ })

  const [tab, setTab] = useState(initialTab ?? 'accounts')
  const [shown, setShown] = useState<Shown>({ kind: 'none' })
  const [form, setForm] = useState<FoForm | null>(null)
  const [dirty, setDirty] = useState(false)
  const [navList, setNavList] = useState<FoSummary[]>([])
  const [finding, setFinding] = useState(false)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<null | { title: string; text: string; action: string; run: () => void }>(null)
  const workKey = `coop.foWork.${me.username}`
  const [recoverable, setRecoverable] = useState<null | { tab: string; form: FoForm; id: number | null; savedAt: string }>(() => {
    try { return JSON.parse(localStorage.getItem(`coop.foWork.${me.username}`) ?? 'null') } catch { return null }
  })

  const templates = useTemplates(me.username)
  // Unsaved work from a closed window or a crash comes back by itself, instead of asking.
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current || !setup || !recoverable) return
    restored.current = true
    setTab(recoverable.tab); setForm(recoverable.form); setShown({ kind: 'draft', id: recoverable.id }); setDirty(true)
    notify(`Restored your unsaved work from ${new Date(recoverable.savedAt).toLocaleString()}.`)
    setRecoverable(null)
  }, [setup, recoverable])
  const [receipt, setReceipt] = useState(false)
  const [posting, setPosting] = useState(false)
  const handoverMine = useQuery({ queryKey: ['fo-handover-mine'], queryFn: getFoHandoverMine, staleTime: 15_000, retry: false })
  const headCashier = handoverMine.data?.headCashier ?? false
  // Live: a short poll of a cheap endpoint tells this screen when cash has been handed to this person or a supervisor is asked.
  const { data: tdCount } = useQuery({ queryKey: ['td-maturity-count'], queryFn: getTdMaturityCount, refetchInterval: 60_000, retry: false })
  const pulse = usePulse((p) => notify(`Cash from ${p.latestFrom} is waiting for you to count: ${money(p.latestAmount ?? 0)}`))

  const departments = useMemo(() => Object.entries(lk?.department ?? {}), [lk])
  const tabDef = setup?.tabs.find((t) => t.key === tab)
  const summary = tab === 'summary'
  const tabTypes = useMemo(() => (summary ? (setup?.tabs.flatMap((t) => t.types) ?? []) : tabDef?.types ?? []), [setup, tabDef, summary])
  const editing = shown.kind === 'draft'

  const txn = useQuery({
    queryKey: ['fo-txn', shown],
    queryFn: () => { const s = shown as Extract<Shown, { kind: 'txn' }>; return getFoTransaction(s.year, s.module, s.code, s.ctlNo) },
    enabled: shown.kind === 'txn',
  })

  // What the form shows: the draft being edited, a posted transaction, or an empty one.
  const view = useMemo(() => {
    const d = txn.data
    if (shown.kind !== 'txn' || !d) return null
    const f: FoForm = {
      trCode: d.header.code, date: d.header.date, batchNo: d.header.batchNo ?? '', dept: d.dept, clientId: d.header.clientId, clientName: d.header.clientName ?? '',
      refNo: d.header.refNo ?? '', explanation: d.header.explanation ?? '',
      lines: d.entries.map((e) => ({ key: `e${e.seq}`, accountCode: e.accountCode, accountDesc: e.description ?? '', acctNum: e.accountNo ?? '', debit: e.debit ? String(e.debit) : '', credit: e.credit ? String(e.credit) : '', dept: e.dept })),
      denoms: {},
    }
    const x: FoExtras = { ctl: String(d.header.ctlNo), time: d.header.time?.slice(0, 8) ?? '', cheques: d.cheques, allocations: d.allocations, cash: d.cash }
    return { f, x }
  }, [txn.data, shown.kind])
  const blank = useMemo(() => emptyForm(tabTypes[0]?.id ?? null, setup?.systemDate ?? ''), [tabTypes, setup?.systemDate])
  const shownForm = editing ? form ?? blank : view?.f ?? { ...blank, lines: [] }
  const extras: FoExtras = editing ? { ...NO_EXTRAS, ctl: shown.kind === 'draft' && shown.id ? `Draft ${shown.id}` : 'New draft', time: '' } : view?.x ?? NO_EXTRAS
  const totals = formTotals(shownForm.lines)
  const errorRow = problem ? Number(/Entry (\d+)/.exec(problem)?.[1]) || null : null
  const limit = tab === 'withdrawal' ? setup?.maxWithdrawal : ['disburse', 'otc', 'encashment'].includes(tab) ? setup?.disbursementLimit : null
  const overLimit = !!limit && limit > 0 && totals.debit > limit

  // ---- what the person can do -----------------------------------------------------------------------------------

  const tabOf = (code: number) => setup?.tabs.find((t) => t.types.some((x) => x.id === code))?.key ?? 'receipt'
  // Only real work is worth asking about: a draft nobody has typed anything into is just closed.
  const hasWork = !!form && (form.clientId != null || !!form.explanation.trim() || form.lines.some((l) => l.accountCode || num(l.debit) || num(l.credit)) || Object.values(form.denoms).some(Boolean))
  const guard = (then: () => void, text = 'The draft has changes that are not saved.') => {
    if (editing && dirty && hasWork) setConfirm({ title: 'Discard changes?', text, action: 'Discard', run: then })
    else then()
  }
  useLeaveGuard(editing && dirty && hasWork ? 'You have a transaction in progress that is not saved.' : null)
  const forgetWork = () => { try { localStorage.removeItem(workKey) } catch { /* storage unavailable */ } }
  const leaveDraft = () => { setShown({ kind: 'none' }); setForm(null); setDirty(false); setProblem(null); forgetWork() }

  const openTxn = (t: FoSummary, all: FoSummary[]) => {
    setFinding(false)
    guard(() => { leaveDraft(); setNavList(all); setTab(tabOf(t.code)); setShown({ kind: 'txn', year: t.year, module: t.module, code: t.code, ctlNo: t.ctlNo }) })
  }
  const openDraft = async (row: FoDraftRow) => {
    setFinding(false)
    try {
      const d = await getFoDraft(row.id)
      guard(() => { setTab(tabOf(d.payload.trCode)); setForm(fromPayload(d.payload)); setShown({ kind: 'draft', id: d.id }); setDirty(false); setProblem(null) })
    } catch (e) {
      notifyError(e)
    }
  }

  const canNewHere = !summary && tabTypes.some((t) => t.canNew)
  const startNew = () => {
    if (!setup || !canNewHere) return
    guard(() => {
      const first = tabTypes.find((t) => t.canNew)
      setForm({ ...emptyForm(first?.id ?? null, setup.systemDate), dept: setup.defaultDept })
      setShown({ kind: 'draft', id: null })
      setFocusKey(null)
      setDirty(false)
      setProblem(null)
    })
  }

  const saveTemplate = (name: string) => {
    if (!form) return
    templates.save({ name, tab, form: { ...form, date: '', batchNo: '', refNo: '' } })
    notify(`Template “${name}” saved`)
  }
  const applyTemplate = (t: FoTemplate) => {
    if (!setup) return
    guard(() => {
      leaveDraft()
      setTab(t.tab)
      setForm({ ...t.form, date: setup.systemDate, batchNo: setup.systemDate.replace(/-/g, ''), refNo: '', lines: t.form.lines.map((l) => ({ ...l, key: newLine().key })) })
      setShown({ kind: 'draft', id: null })
      setDirty(true)
      notify(`Started from “${t.name}”. Check the amounts, then save.`)
    })
  }

  /** A repeat transaction is the commonest case: copy a posted one into a new draft for today. */
  const canCopy = shown.kind === 'txn' && !!view && !!setup && !!setup.tabs.flatMap((t) => t.types).find((t) => t.id === view.f.trCode)?.canNew
  const copyToDraft = () => {
    if (!view || !setup) return
    const f = view.f
    setTab(tabOf(f.trCode ?? 0))
    setForm({ ...f, date: setup.systemDate, batchNo: setup.systemDate.replace(/-/g, ''), refNo: '', denoms: {}, lines: f.lines.map((l) => ({ ...l, key: newLine().key })) })
    setShown({ kind: 'draft', id: null })
    setDirty(true)
    setProblem(null)
    notify('Copied into a new draft. Change what is different, then save.')
  }

  /** The side the member's account is on: a receipt credits it, a payout debits it. */
  const quickSide: 'credit' | 'debit' | null = tab === 'receipt' ? 'credit' : ['disburse', 'withdrawal', 'encashment', 'otc'].includes(tab) ? 'debit' : null
  const quickAdd = (a: FoClientAccount, amount: string) => {
    if (!form || !quickSide || !a.glCode) return
    const member = newLine()
    member.accountCode = a.glCode
    member.accountDesc = a.type
    member.acctNum = String(a.refNo)
    member.slc = a.slc
    member.slt = a.slt
    member.dept = form.dept
    const cash = newLine()
    cash.accountCode = setup?.cashAccount ?? '10003'
    cash.accountDesc = setup?.cashAccountDesc ?? 'Cash on hand - tellers'
    cash.dept = form.dept
    if (quickSide === 'credit') { member.credit = amount; cash.debit = amount } else { member.debit = amount; cash.credit = amount }
    const kept = form.lines.filter((x) => x.accountCode || num(x.debit) || num(x.credit))
    setForm({ ...form, lines: [...kept, member, cash] })
    setDirty(true)
  }

  /** Adds an entry for the difference so debits equal credits, and puts the cursor on it. */
  const balance = (cash: boolean) => {
    if (!form) return
    const { difference } = formTotals(form.lines)
    if (Math.abs(difference) < 0.005) return
    const l = newLine()
    const amount = Math.abs(difference).toFixed(2)
    if (difference > 0) l.credit = amount
    else l.debit = amount
    if (cash) { l.accountCode = setup?.cashAccount ?? '10003'; l.accountDesc = setup?.cashAccountDesc ?? 'Cash on hand - tellers' }
    setForm({ ...form, lines: [...form.lines.filter((x) => x.accountCode || num(x.debit) || num(x.credit)), l] })
    setFocusKey(l.key)
    setDirty(true)
  }

  const doSave = async () => {
    if (!form || !editing) return
    setSaving(true)
    setProblem(null)
    try {
      const payload = toPayload(form)
      const d = shown.kind === 'draft' && shown.id ? await updateFoDraft(shown.id, payload) : await createFoDraft(payload)
      setShown({ kind: 'draft', id: d.id })
      setDirty(false)
      forgetWork()
      notify(d.totals.balanced ? 'Draft saved' : 'Draft saved. Debits and credits do not match yet.')
      void qc.invalidateQueries({ queryKey: ['fo-drafts'] })
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  /** Saves the draft, after checking that the same member and amount have not already been posted today. */
  const save = async () => {
    if (!form || !editing) return
    const amount = formTotals(form.lines).debit
    if (form.clientId != null && amount > 0) {
      try {
        const same = await getFoDuplicates(form.clientId, form.date, amount.toFixed(2))
        if (same.length > 0) {
          setConfirm({
            title: 'Possible duplicate',
            text: `${same.length === 1 ? 'A transaction' : `${same.length} transactions`} for ${form.clientName || 'this member'} of ${money(amount)} on ${form.date} ${same.length === 1 ? 'is' : 'are'} already posted: ${same.map((t) => `${t.type} no. ${t.ctlNo}`).join(', ')}. Save this draft anyway?`,
            action: 'Save anyway', run: () => { void doSave() },
          })
          return
        }
      } catch { /* the check is a courtesy; if it fails, saving carries on */ }
    }
    await doSave()
  }

  const removeDraft = () => {
    if (shown.kind !== 'draft' || !shown.id) return
    const id = shown.id
    setConfirm({
      title: 'Delete this draft?', text: 'It will be removed permanently. Posted transactions are not affected.', action: 'Delete',
      run: async () => {
        try {
          await deleteFoDraft(id)
          leaveDraft()
          notify('Draft deleted')
          void qc.invalidateQueries({ queryKey: ['fo-drafts'] })
        } catch (e) {
          notifyError(e)
        }
      },
    })
  }

  const pos = shown.kind === 'txn' ? navList.findIndex((t) => t.year === shown.year && t.module === shown.module && t.code === shown.code && t.ctlNo === shown.ctlNo) : -1
  const step = (d: number) => {
    const next = navList[pos + d]
    if (next) setShown({ kind: 'txn', year: next.year, module: next.module, code: next.code, ctlNo: next.ctlNo })
  }
  const hasFind = tabTypes.some((t) => t.canFind)
  const cashTab = ['receipt', 'disburse', 'withdrawal', 'encashment', 'otc', 'sales'].includes(tab)

  // A person without the Summary tab starts on the first one they have.
  useEffect(() => { if (setup && setup.tabs.length > 0 && !setup.tabs.some((t) => t.key === tab) && !(isSetupTab(tab) && isAdmin)) setTab(setup.tabs[0].key) }, [setup, tab, isAdmin])

  const groups = useMemo(() => {
    const known = new Set(GROUPS.flatMap((g) => g.tabs))
    const have = (keys: string[]) => keys.filter((k) => setup?.tabs.some((t) => t.key === k))
    const list = GROUPS.filter((g) => featureOn(off, GROUP_FEATURE[g.key])).map((g) => ({ ...g, tabs: have(g.tabs) })).filter((g) => g.tabs.length > 0)
    const other = (setup?.tabs ?? []).map((t) => t.key).filter((k) => !known.has(k) && !HIDDEN_TABS.includes(k))
    const all = other.length ? [...list, { key: 'other', label: 'Other', tabs: other }] : list
    return isAdmin ? [...all, SETUP_GROUP] : all
  }, [setup, off, isAdmin])
  const group = groups.find((g) => g.tabs.includes(tab))
  // A badge shows what needs attention: cash to count (or a count that differs) on Cash Handover, requests to approve on Summary.
  const waitingOf = (key: string) => (key === 'handover' ? (pulse?.incoming ?? 0) + (pulse?.disputed ?? 0) : key === 'summary' ? (pulse?.overrides ?? 0) : key === 'tdmaturity' ? (tdCount?.[0] ?? 0) : 0)

  /** Opens a tab. A tab with an entry form opens with a new entry ready, so the teller starts typing straight away. */
  const goTo = (target?: string) => {
    if (!target || !setup) return
    guard(() => {
      leaveDraft()
      setTab(target)
      const def = setup.tabs.find((t) => t.key === target)
      const first = def?.types.find((t) => t.canNew)
      if (first && FORM_TABS.includes(target)) {
        setForm({ ...emptyForm(first.id, setup.systemDate), dept: setup.defaultDept })
        setShown({ kind: 'draft', id: null })
        setFocusKey(null)
      }
    })
  }

  // The draft-entry buttons (Find, New, Copy, Templates, Receipt, Save, Cancel) only mean something where a transaction form is shown.
  // Disburse shows its panels (releases, vouchers waiting, payouts) and also starts Cash Voucher, Check Voucher and Misc Disbursement drafts.
  const entryTab = FORM_TABS.includes(tab) || tab === 'disburse' || shown.kind !== 'none'

  const runs = {
    find: hasFind ? () => setFinding(true) : undefined,
    new: canNewHere ? startNew : undefined,
    save: editing && !saving && dirty ? save : undefined,
    cancel: editing && !saving ? () => guard(leaveDraft) : undefined,
    del: editing && shown.kind === 'draft' && shown.id ? removeDraft : undefined,
    copy: canCopy ? copyToDraft : undefined,
    balance: editing ? () => balance(false) : undefined,
    balanceCash: editing && cashTab ? () => balance(true) : undefined,
    up: shown.kind === 'txn' && pos > 0 ? () => step(-1) : undefined,
    down: shown.kind === 'txn' && pos >= 0 && pos < navList.length - 1 ? () => step(1) : undefined,
  }

  // Keep a working copy on this computer while a draft has unsaved changes, so a crash or a closed window loses nothing.
  useEffect(() => {
    if (!editing || !dirty || !form) return
    const t = setTimeout(() => {
      try { localStorage.setItem(workKey, JSON.stringify({ tab, form, id: shown.kind === 'draft' ? shown.id : null, savedAt: new Date().toISOString() })) } catch { /* storage unavailable */ }
    }, 800)
    return () => clearTimeout(t)
  }, [editing, dirty, form, tab, shown, workKey])

  // Keyboard: the same shortcuts as the menu, so a teller can work without the mouse.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (confirm || finding) return
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)
      const key = e.key.toLowerCase()
      const hit = (fn?: () => void) => { if (fn) { e.preventDefault(); fn() } }
      if (mod(e) && key === 'f') hit(runs.find ?? (() => {}))
      else if (mod(e) && key === 'n') hit(runs.new)
      else if (mod(e) && key === 's') hit(runs.save)
      else if (mod(e) && key === 'd') hit(runs.copy)
      else if (mod(e) && e.shiftKey && key === 'b') hit(runs.balanceCash)
      else if (mod(e) && key === 'b') hit(runs.balance)
      else if (mod(e) && e.key === 'Delete') hit(runs.del)
      else if (mod(e) && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && groups[Number(e.key) - 1]) {
        e.preventDefault()
        goTo(groups[Number(e.key) - 1].tabs[0])
      }
      else if (e.key === 'Escape' && !typing) hit(runs.cancel)
      else if (e.key === 'PageUp' && !typing) hit(runs.up)
      else if (e.key === 'PageDown' && !typing) hit(runs.down)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  // ---- screens ---------------------------------------------------------------------------------------------------

  if (!setup) return <Box sx={{ p: 2 }}><LoadingBlock q={{ isLoading: isLoading || !error, isError: !!error, error }} what="Front Office" /></Box>
  if (!setup.canAccess) {
    return <Alert severity="info" sx={{ m: 2 }}>Your account does not have access to the front office. Ask an administrator to turn it on.</Alert>
  }

  return (
    <Box sx={(t) => ({ height: 'calc(100dvh - 44px)', display: 'flex', flexDirection: 'column', gap: 1.25, p: 1.5, background: appBackground(t), overflow: 'hidden' })}>
      <FoFindDialog open={finding} onClose={() => setFinding(false)} setup={setup} typeIds={tabTypes.filter((t) => t.canFind).map((t) => t.id)} onPickTransaction={openTxn} onPickDraft={openDraft} />

      <Dialog open={!!confirm} onClose={() => setConfirm(null)} aria-labelledby="fo-confirm-title">
        <DialogTitle id="fo-confirm-title">{confirm?.title}</DialogTitle>
        <DialogContent><DialogContentText>{confirm?.text}</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)} autoFocus>Keep</Button>
          <Button color="error" onClick={() => { const run = confirm?.run; setConfirm(null); run?.() }}>{confirm?.action}</Button>
        </DialogActions>
      </Dialog>
      <ReceiptDialog detail={txn.data} user={me.username} open={receipt} onClose={() => setReceipt(false)} />

      {/* the page's notices side by side, each half the width when both show (one alone takes the whole row); the teller's missing rights only on the teller tab */}
      <Box sx={{ flexShrink: 0, display: 'grid', gap: 1.25, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: 'repeat(auto-fit, minmax(320px, 1fr))' }, '&:empty': { display: 'none' } }}>
        <BusinessDayNotice onOpen={onBusinessDay} />
        {setup && tab === 'accounts' && <TellerRightsNotice setup={setup} />}
      </Box>

      {/* Areas of work, and (only where an area has several) the kinds inside it */}
      <Box sx={(t) => ({ flexShrink: 0, ...glass(t) })}>
        <Tabs
          value={group?.key ?? false} onChange={(_, v: string) => goTo(groups.find((g) => g.key === v)?.tabs[0])} variant="scrollable" scrollButtons="auto" aria-label="Transaction kinds"
          sx={{ minHeight: 40, px: 1, '& .MuiTab-root': { minHeight: 40, fontSize: 13, px: 1.5 } }}
        >
          {groups.map((g, i) => {
            const waiting = g.tabs.reduce((n, k) => n + waitingOf(k), 0)
            return (
              <Tab
                key={g.key} value={g.key} title={i < 9 ? `${MOD}${i + 1}` : undefined}
                label={waiting ? <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>{g.label}<Count n={waiting} /></Box> : g.label}
              />
            )
          })}
        </Tabs>
        {group && group.tabs.length > 1 && (
          <Tabs
            value={tab} onChange={(_, v: string) => goTo(v)} variant="scrollable" scrollButtons="auto" aria-label="Transaction type"
            sx={(t) => ({ minHeight: 34, px: 1, borderTop: `1px solid ${t.palette.divider}`, '& .MuiTab-root': { minHeight: 34, fontSize: 12, px: 1.25, textTransform: 'none' }, '& .MuiTabs-indicator': { height: 2 } })}
          >
            {group.tabs.map((k) => {
              const waiting = waitingOf(k)
              const label = SETUP_LABELS[k] ?? setup.tabs.find((t) => t.key === k)?.label ?? k
              return <Tab key={k} value={k} label={waiting ? <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center' }}>{label}<Count n={waiting} /></Box> : label} />
            })}
          </Tabs>
        )}
      </Box>

      {/* One row of actions, only where a transaction form is shown */}
      {entryTab && (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap', flexShrink: 0 }} role="toolbar" aria-label="Transaction actions">
        {entryTab && (<>
        <Tooltip title={`${MOD}F`}><span><Button size="small" startIcon={<FiSearch />} disabled={!runs.find} onClick={runs.find} aria-keyshortcuts={`${ARIA_MOD}F`}>Find</Button></span></Tooltip>
        <Tooltip title={`${MOD}N`}><span><Button size="small" startIcon={<FiPlus />} disabled={!runs.new} onClick={runs.new} aria-keyshortcuts={`${ARIA_MOD}N`}>New</Button></span></Tooltip>
        <Tooltip title={`${MOD}D`}><span><Button size="small" startIcon={<FiCopy />} disabled={!runs.copy} onClick={runs.copy} aria-keyshortcuts={`${ARIA_MOD}D`}>Copy</Button></span></Tooltip>
        <TemplatesMenu templates={templates} canSave={editing && !!form} onUse={applyTemplate} onSave={saveTemplate} />
        <Button size="small" startIcon={<FiPrinter />} disabled={!(shown.kind === 'txn' && txn.data)} onClick={() => setReceipt(true)}>Receipt</Button>
        <Tooltip title={`${MOD}S`}><span><Button size="small" startIcon={<FiSave />} variant={editing ? 'contained' : 'text'} disabled={!runs.save} onClick={runs.save} aria-keyshortcuts={`${ARIA_MOD}S`}>{saving ? 'Saving…' : 'Save'}</Button></span></Tooltip>
        <Tooltip title="Esc"><span><Button size="small" startIcon={<FiX />} disabled={!runs.cancel} onClick={runs.cancel} aria-keyshortcuts="Escape">Cancel</Button></span></Tooltip>
        {runs.del && <Tooltip title={`${MOD}Del`}><span><Button size="small" color="error" startIcon={<FiTrash2 />} onClick={runs.del} aria-keyshortcuts={`${ARIA_MOD}Delete`}>Delete</Button></span></Tooltip>}
        </>)}
        {shown.kind === 'txn' && navList.length > 1 && (
          <Box sx={{ display: 'flex', alignItems: 'center', ml: 0.5 }}>
            <Tooltip title="Previous (PgUp)"><span><IconButton size="small" aria-label="Previous transaction" disabled={!runs.up} onClick={runs.up}><FiChevronLeft /></IconButton></span></Tooltip>
            <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }} color="text.secondary">{pos + 1} of {navList.length}</Typography>
            <Tooltip title="Next (PgDn)"><span><IconButton size="small" aria-label="Next transaction" disabled={!runs.down} onClick={runs.down}><FiChevronRight /></IconButton></span></Tooltip>
          </Box>
        )}
      </Box>
      )}

      {editing && (
        <Box sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, py: 0.75, flexShrink: 0, ...glass(t) })} role="status">
          <FiEdit2 aria-hidden />
          <Typography sx={{ flex: 1 }}>
            Draft. Nothing is posted to the ledger until you press Post.
            {dirty ? ' Changes not saved.' : ''}
            {overLimit && <b style={{ marginLeft: 8, color: 'inherit' }}>Over your limit of {money(limit ?? 0)}.</b>}
          </Typography>
          <Chip size="small" variant="outlined" color={Math.abs(totals.difference) < 0.005 && totals.debit > 0 ? 'success' : 'warning'}
            label={Math.abs(totals.difference) < 0.005 && totals.debit > 0 ? 'Balanced' : 'Out of balance'} />
          {POSTABLE.includes(form?.trCode ?? -1) && (
            <Tooltip title={!(shown.kind === 'draft' && shown.id) || dirty ? 'Save the draft first.' : Math.abs(totals.difference) >= 0.005 || totals.debit <= 0 ? 'Debits and credits must be equal.' : ''}>
              <span>
                <Button size="small" variant="contained" color="success" startIcon={<FiSend />}
                  disabled={!(shown.kind === 'draft' && shown.id) || dirty || saving || Math.abs(totals.difference) >= 0.005 || totals.debit <= 0}
                  onClick={() => setPosting(true)}>Post…</Button>
              </span>
            </Tooltip>
          )}
          {overLimit && (shown.kind === 'draft' && shown.id
            ? <OverrideAsk draftId={shown.id} amount={totals.debit} limit={limit ?? 0} summary={`${form?.clientName || 'Draft'}: ${money(totals.debit)} over a limit of ${money(limit ?? 0)}`} />
            : <Typography variant="body2" color="text.secondary">Save the draft to ask a supervisor.</Typography>)}
        </Box>
      )}
      {problem && <Alert severity="error" sx={{ flexShrink: 0 }}>{problem}</Alert>}
      {posting && shown.kind === 'draft' && shown.id && (
        <DraftPostDialog draftId={shown.id} payor={form?.clientName ?? ''} onClose={() => setPosting(false)}
          onPosted={(p) => {
            setPosting(false)
            leaveDraft()
            notify(p.status === 'POSTED' ? `Posted as ${p.documentNo.trim()}, ${money(p.amount)}` : `Voucher ${p.documentNo.trim()} sent for approval (Disburse > Vouchers waiting)`)
            void qc.invalidateQueries({ queryKey: ['fo-drafts'] })
            void qc.invalidateQueries({ queryKey: ['waiting-vouchers'] })
            void qc.invalidateQueries({ queryKey: ['fo-list'] })
          }} />
      )}

      {summary
        ? <SummaryPanel setup={setup} onOpen={openTxn} />
        : tab === 'handover' && shown.kind === 'none'
          ? <><DrawerOpen setup={setup} head={headCashier} /><CashHandoverPanel setup={setup} onNotice={notify} /><BankCashPanel setup={setup} /><ChequeClearingPanel /><ChequeReturnPanel /></>
          : tab === 'disburse' && shown.kind === 'none'
          ? <><LoanReleasePanel /><WaitingVouchersPanel /><VoucherPayoutPanel /></>
          : tab === 'tdaccrual'
          ? <TimeDepositAccrualPanel />
          : tab === 'tdmaturity'
          ? <TimeDepositNoticesPanel />
          : tab === 'accounts'
          ? <><DrawerOpen setup={setup} head={false} /><Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}><SavingsTellerPanel setup={setup} /></Box></>
          : tab === 'passbook'
          ? <PassbookPanel />
          : tab === 'drawers'
          ? <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}><AccountTypesPage kind="cash" /></Box>
          : tab === 'limits'
          ? <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}><TellerLimitsPage /></Box>
          : (txn.isLoading || txn.isError) && shown.kind === 'txn'
            ? <LoadingBlock q={txn} what="the transaction" />
            : txn.error
              ? null
              : (
                <FoTransactionForm
                  setup={setup} types={tabTypes} form={shownForm} extras={extras} editing={editing} departments={departments as [string, string][]}
                  onChange={(patch) => { setForm((f) => ({ ...(f ?? blank), ...patch })); setDirty(true) }}
                  focusKey={focusKey} onFocusLine={setFocusKey} errorRow={errorRow} onBalance={editing ? balance : undefined} cashBalance={cashTab}
                  quickSide={quickSide} onQuickAdd={quickAdd}
                />
              )}
      {!summary && !isSetupTab(tab) && tab !== 'passbook' && tab !== 'accounts' && tab !== 'handover' && tab !== 'tdmaturity' && tab !== 'tdaccrual' && tab !== 'dividend' && shown.kind === 'none' && (
        <Typography variant="body2" sx={{ textAlign: 'center', flexShrink: 0 }} color="text.secondary">
          {hasFind ? `Press ${MOD}F to find a transaction` : ''}{hasFind && canNewHere ? ' or ' : ''}{canNewHere ? `${MOD}N to start a draft.` : ''}
        </Typography>
      )}
    </Box>
  )
}

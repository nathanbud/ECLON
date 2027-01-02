import { Box, Button, Checkbox, Chip, FormControlLabel, IconButton, InputAdornment, MenuItem, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography, useTheme } from '@mui/material'
import { Alert } from './ui/Alert'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { FiCalendar, FiEdit3, FiFileText, FiGrid, FiHash, FiList, FiPlus, FiSave, FiTrash2, FiX } from 'react-icons/fi'
import {
  cancelMemo, createJournal, getBusinessDayStatus, createMemo, getChart, getJournal, getMemo, getMemoAccounts, journalStep, listBackOfficeTypes, listJournals, listMemos, memoStep, reverseJournal, reverseMemo,
  searchPostingAccounts, type BackOfficeType, type MemoKind, type MemoLineIn,
} from './api'
import { BackOfficeDisbursement as DisbursementWindow } from './BackOfficeDisbursement'
import { DiscardDialog, EntryList, FindDialog, type FindControl, focusForm, IconTile, NotMadeHere, Panel, ReadOnly, SectionHeader, ToolButton, Toolbar, Totals, TypePicker, type Entry } from './BackOfficeParts'
import { EntryStepStatus } from './EntryStepStatus'
import { BackOfficeMenu, mod } from './BackOfficeMenu'
import { ToolbarPortal } from './toolbarSlot'
import { appBackground, glass } from './glass'
import { useLeaveGuard } from './leaveGuard'
import MoneyField from './MoneyField'
import GlSlAdjustmentsTab from './GlSlAdjustmentsTab'
import LoanAdjustmentsTab from './LoanAdjustmentsTab'
import PenaltyWaiversTab from './PenaltyWaiversTab'
import { InfoTip, ScreenTitle } from './appleUi'
import { fmtDate } from './profile/format'
import { useMe } from './session'
import { AccountPicker } from './ui/AccountPicker'
import { BranchSelect } from './ui/BranchSelect'
import { usePageKeys } from './ui/usePageKeys'
import { ConfirmButton } from './ui/dialogs'
import { money } from './ui/format'
import { Gated } from './ui/Gated'
import { notifyError } from './ui/notices'
import DocumentsPanel from './DocumentsPanel'

/**
 * Back Office: one entry window for the entries made away from the teller window, after the old system's General Journal Transactions window
 * (pics/backoffice.png): the transaction type on top, the entry's numbers and date beside it, the GL/SL entries with their totals and difference, and the
 * description; Find, New, Save, Cancel and Page Up / Page Down to move between entries. The types are the ones this application can post: the general
 * journal and the debit/credit memo; penalty waivers have their own list. Every entry still goes maker, then reviewer, then poster.
 */

type TypeId = 'GJ' | 'DCM' | 'WAIVER' | 'LOAN_ADJ' | 'GLSL_ADJ'
/** The Trans. type list is every back-office type of the old system (transtype, module 1), read from the server; a choice is the old type number, or WAIVER. */
const WAIVER = 'WAIVER'
const LOAN_ADJ = 'LOAN_ADJ'
const GLSL_ADJ = 'GLSL_ADJ'
/** The choices after the old system's types: corrections to loans, and the penalty waiver list. */
const EXTRAS = [
  { value: LOAN_ADJ, label: 'Loan Adjustment', note: 'Correct a loan: a payment’s split, the wrong loan, reclassify, write off' },
  { value: GLSL_ADJ, label: 'GL/SL Adjustment', note: 'Controlled exception: a correction that must move a control account by itself' },
  { value: WAIVER, label: 'Penalty Waiver', note: 'Waiver journals for loan payments charged less penalty' },
]
/** Why a bookkeeper's Approve and Post are disabled. */
const BOOKKEEPER_ONLY = 'Approving and posting are for an accountant. As a bookkeeper you encode entries and send them for review.'
/** Whether this person approves, posts and reverses entries (administrators and accountants), or only encodes them (bookkeepers). */
const mayReview = (me: { admin: boolean; roles: string[] }) => me.admin || me.roles.some((r) => r.replace('ROLE_', '') === 'ACCOUNTANT')
/** The tab name that opens the Disbursement Transactions window (side menu, search). */
const DISBURSEMENTS_TAB = 'Disbursements'
/** What the menu, the search and the inbox name, and the choice it opens: the general journal is old type 1, the memo type 2. */
const BY_TAB: Record<string, string> = { 'General journal': '1', 'Debit/credit memos': '2', 'Penalty waivers': WAIVER, 'Loan adjustments': LOAN_ADJ, 'GL/SL adjustments': GLSL_ADJ }
/** Used until the list comes from the server (or when it cannot): the two this window makes. */
const FALLBACK: BackOfficeType[] = [
  { id: 1, name: 'General Journal', code: 'GJ', entries: 0, lastUsed: null, entry: 'GJ', madeElsewhere: null },
  { id: 2, name: 'Debit/Credit Memo', code: 'DCM', entries: 0, lastUsed: null, entry: 'DCM', madeElsewhere: null },
]
const LABEL: Record<TypeId, string> = { GJ: 'general journal', DCM: 'debit/credit memo', WAIVER: 'penalty waiver', LOAN_ADJ: 'loan adjustment', GLSL_ADJ: 'GL/SL adjustment' }
const KINDS: [MemoKind, string][] = [['LEDGER', 'Ledger account'], ['SAVINGS', 'Member savings'], ['SHARE', 'Member share capital'], ['AR', 'Member receivable']]
const today = () => new Date().toLocaleDateString('en-CA')
const hashIcon = <InputAdornment position="start" sx={{ color: 'text.secondary' }}><FiHash aria-hidden /></InputAdornment>
const dateText = (d: string) => fmtDate(d) ?? d

interface ShownLine { account: string; title: string | null; clientId: number | null; clientName: string | null; debit: number; credit: number }

const listOf = async (type: TypeId, branchCode: number): Promise<Entry[]> => {
  if (type === 'GJ') {
    return (await listJournals(branchCode)).map((j) => ({ id: j.id, reference: j.reference, date: j.journalDate, description: j.description ?? '', status: j.status, createdBy: j.createdBy,
      approvedBy: j.approvedBy, postedBy: null, total: j.total, reversal: false, documentNo: j.sourceRef ?? null }))
  }
  return (await listMemos(branchCode)).map((m) => ({ id: m.id, reference: m.reference, date: m.memoDate, description: m.description, status: m.status, createdBy: m.createdBy,
    approvedBy: m.approvedBy, postedBy: m.postedBy, total: m.total, reversal: !!m.reverses, documentNo: m.documentNo }))
}

const detailOf = async (type: TypeId, id: number): Promise<{ lines: ShownLine[]; cancelReason: string | null }> => {
  if (type === 'GJ') {
    // the journal keeps account numbers only; the names come from the chart, so each line reads as number and name
    const [d, chart] = await Promise.all([getJournal(id), getChart().catch(() => [])])
    const names = new Map(chart.map((c) => [c.code, c.name]))
    return { lines: d.lines.map((l) => ({ account: l.accountCode, title: names.get(l.accountCode) ?? null, clientId: null, clientName: null, debit: l.debit, credit: l.credit })), cancelReason: null }
  }
  const d = await getMemo(id)
  return {
    lines: d.lines.map((l) => ({
      account: l.kind === 'LEDGER' ? l.accountCode ?? '' : `${l.type ?? (l.kind === 'SHARE' ? 'Share capital' : l.kind === 'AR' ? 'Receivable' : 'Savings')} ${l.refText ?? l.refNo ?? ''}`,
      title: l.kind === 'LEDGER' ? l.accountTitle : null, clientId: l.clientId, clientName: l.clientName, debit: l.debit, credit: l.credit,
    })),
    cancelReason: d.cancelReason,
  }
}

/** The business date the entries are dated on, beside the title (Business Day decides it); hidden where the server does not use business days. */
function BusinessDatePill() {
  const q = useQuery({ queryKey: ['business-day-status'], queryFn: getBusinessDayStatus, refetchInterval: 60_000, retry: false, staleTime: 15_000 })
  const s = q.data
  if (!s || !s.inUse) return null
  const date = s.openDate ? new Date(`${s.openDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null
  return (
    <Box role="status" aria-label={date ? `Business date ${date}` : 'Posting closed: no business day is open'}
      sx={(t) => ({ ...glass(t), display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, py: 0.75 })}>
      <Box aria-hidden sx={{ color: 'primary.main', display: 'grid', fontSize: 20 }}><FiCalendar /></Box>
      <Box>
        <Typography variant="caption" color="text.secondary" component="p">Business date</Typography>
        <Typography variant="subtitle2" component="p" color={date ? 'text.primary' : 'warning.main'}>{date ?? 'Posting closed'}</Typography>
      </Box>
    </Box>
  )
}

/** The Back Office tile: the old system's two windows side by side as tabs, on one card. A tab name from the menu, the search or the inbox picks the window and its type. */
export default function BackOfficePage({ initialTab }: { initialTab?: string }) {
  const minimal = useTheme().look !== 'classic' // Minimal and Modern both use plain headings
  const me = useMe()
  const [window_, setWindow] = useState<'journal' | 'disbursement'>(() => (initialTab === DISBURSEMENTS_TAB ? 'disbursement' : 'journal'))
  const [branchCode, setBranchCode] = useState(me.branchCode ?? 1)
  const [finding, setFinding] = useState(false)
  const [canFind, setCanFind] = useState(false)
  const [canSave, setCanSave] = useState(false)
  const stepRef = useRef<((d: -1 | 1) => void) | null>(null)
  const freshRef = useRef<(() => void) | null>(null)
  const find: FindControl = { finding, setFinding, setCanFind, setCanSave, step: stepRef, fresh: freshRef }
  const save = () => (document.getElementById(window_ === 'journal' ? 'backoffice-entry' : 'disbursement-entry') as HTMLFormElement | null)?.requestSubmit()
  // The menu's shortcuts: Ctrl/Cmd+N New entry, Ctrl/Cmd+F Find, Ctrl/Cmd+S Save the entry being made, Alt+1 / Alt+2 the windows (Page Up / Page Down are the window's own).
  const latest = useRef({ canFind, canSave, save })
  latest.current = { canFind, canSave, save }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return
      const k = e.key.toLowerCase()
      if (mod(e) && !e.altKey && k === 'f' && latest.current.canFind) { e.preventDefault(); setFinding(true) }
      else if (mod(e) && !e.altKey && k === 's') { e.preventDefault(); if (latest.current.canSave) latest.current.save() }
      else if (mod(e) && !e.altKey && !e.shiftKey && k === 'n' && freshRef.current) { e.preventDefault(); freshRef.current() }
      else if (e.altKey && !mod(e) && (e.key === '1' || e.key === '2')) { e.preventDefault(); setWindow(e.key === '1' ? 'journal' : 'disbursement') }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <ToolbarPortal>
        <BackOfficeMenu canFind={canFind} onFind={() => setFinding(true)} canSave={canSave} onSave={save} onStep={(d) => stepRef.current?.(d)} onNew={() => freshRef.current?.()} window={window_} onWindow={setWindow} />
      </ToolbarPortal>
      <Box sx={{ maxWidth: 1180, mx: 'auto' }}>
        <Stack direction="row" spacing={2} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1.5 }}>
          {minimal
            ? <ScreenTitle title="Back Office">Journal transactions (general journal, memos and adjustments) and disbursement vouchers.</ScreenTitle>
            : <>
                <IconTile icon={<FiGrid />} solid size={48} />
                <Box sx={{ minWidth: 200 }}>
                  <Typography variant="h4" component="h1">Back Office</Typography>
                  <Typography variant="body2" color="text.secondary">Manage journal transactions and disbursements</Typography>
                </Box>
              </>}
          <Box sx={{ flex: 1 }} />
          {window_ === 'journal' && <BranchSelect value={branchCode} onChange={setBranchCode} />}
          <BusinessDatePill />
        </Stack>
        <Tabs value={window_} onChange={(_, v) => setWindow(v)} aria-label="Back Office windows" sx={(t) => (t.modern ? { mb: 1 } : { px: 1 })}>
          <Tab value="journal" icon={minimal ? undefined : <FiEdit3 />} iconPosition="start" label="General Journal Transactions" />
          <Tab value="disbursement" icon={minimal ? undefined : <FiFileText />} iconPosition="start" label="Disbursement Transactions" />
        </Tabs>
        <Box sx={(t) => ({ ...glass(t, { elevated: true }), p: 2 })}>
          {window_ === 'journal'
            ? <JournalWindow key={branchCode} initialTab={initialTab} branchCode={branchCode} find={find} />
            : <DisbursementWindow find={find} />}
        </Box>
      </Box>
    </Box>
  )
}

/** What the section header says for each type. */
const HEADS: Record<TypeId, [string, string]> = {
  GJ: ['Journal Entry', 'Create and post general journal entries'],
  DCM: ['Debit/Credit Memo', 'Correct members’ accounts and the ledger together'],
  WAIVER: ['Penalty Waivers', 'Waiver journals for loan payments charged less penalty'],
  LOAN_ADJ: ['Loan Adjustment', 'Correct a member’s loan: the loan and the general ledger move together'],
  GLSL_ADJ: ['GL/SL Adjustment', 'The controlled exception: an administrator approves, and it may only bring a control account closer to its members'],
}

/** Two fields to a row, as the window's form. */
const formGrid = { display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 3, rowGap: 2, maxWidth: 940, mb: 2 } as const

/** The General Journal Transactions window. */
function JournalWindow({ initialTab, branchCode, find }: { initialTab?: string; branchCode: number; find: FindControl }) {
  const me = useMe()
  // a bookkeeper encodes and sends for review; approving, posting, reversing and the loan and GL/SL adjustments are an accountant's
  const reviews = mayReview(me)
  const [choice, setChoice] = useState<string>(() => BY_TAB[initialTab ?? ''] ?? '1')
  const typesQ = useQuery({ queryKey: ['backoffice-types', 1], queryFn: () => listBackOfficeTypes(1), staleTime: 10 * 60_000, retry: false })
  const types = typesQ.data && typesQ.data.length > 0 ? typesQ.data : FALLBACK
  const old = types.find((t) => String(t.id) === choice) ?? null
  // what the window does with the choice: make journals or memos, show the waivers, or (null) say the type is not made here
  const type: TypeId | null = choice === WAIVER ? 'WAIVER' : choice === LOAN_ADJ ? 'LOAN_ADJ' : choice === GLSL_ADJ ? 'GLSL_ADJ' : old?.entry === 'GJ' || old?.entry === 'DCM' ? old.entry : null
  const [openId, setOpenId] = useState<number | null>(null)
  const [dirty, setDirty] = useState(false)
  const { finding, setFinding, setCanFind, setCanSave } = find
  // a new count clears the form (Cancel, or after a choice), by mounting it afresh
  const [formKey, setFormKey] = useState(0)
  const entry = type === 'GJ' || type === 'DCM'
  // No New button: the form for a new entry is open whenever no saved entry is (Find, Page Up / Page Down or the list open one; Close goes back)
  const making = entry && openId === null
  const list = useQuery({ queryKey: ['backoffice', type, branchCode], queryFn: () => listOf(type as TypeId, branchCode), enabled: entry && branchCode > 0 })
  const entries = list.data ?? []
  const at = openId === null ? -1 : entries.findIndex((e) => e.id === openId)
  const shown = at >= 0 ? entries[at] : null

  useLeaveGuard(making && dirty ? 'The new entry has not been saved.' : null)
  // a move away from an entry being made asks first while it holds something typed
  const [discarding, setDiscarding] = useState<(() => void) | null>(null)
  const leaveNew = (move: () => void) => { if (making && dirty) setDiscarding(() => move); else move() }
  const choose = (c: string) => { if (c !== choice) leaveNew(() => { setChoice(c); setOpenId(null); setDirty(false) }) }
  const open = (id: number) => leaveNew(() => { setDirty(false); setOpenId(id) })
  const cancelNew = () => leaveNew(() => { setDirty(false); setFormKey((k) => k + 1) })
  // Page Up / Page Down: the entry above or below in the list (newest first), as in the old window
  const step = (d: -1 | 1) => {
    if (entries.length === 0) return
    const next = at < 0 ? (d === 1 ? 0 : entries.length - 1) : at + d
    if (next >= 0 && next < entries.length) open(entries[next].id)
  }
  usePageKeys(entry, step)
  useEffect(() => { setCanFind(entry); setCanSave(making) }, [entry, making, setCanFind, setCanSave])
  useEffect(() => { find.step.current = entry ? step : null })
  // New entry (Ctrl+N): from a saved entry back to a blank form, or the form cleared (asking first when something is typed); the cursor goes to its first field
  const fresh = () => leaveNew(() => { setOpenId(null); setDirty(false); setFormKey((k) => k + 1); focusForm('backoffice-entry') })
  useEffect(() => { find.fresh.current = entry ? fresh : null })
  const [title, subtitle] = type ? HEADS[type] : ['Journal Entry', 'This type is not made in this window']

  return (
    <>
      <SectionHeader icon={<FiFileText />} title={title} subtitle={subtitle} action={entry && (
        <Toolbar>
          {openId !== null && <ToolButton icon={<FiX />} label="Close" hint="Back to a new entry" onClick={() => setOpenId(null)} />}
          {shown && !making && <Typography variant="body2" sx={{ ml: 1 }} color="text.secondary">{at + 1} of {entries.length}</Typography>}
        </Toolbar>
      )} />

      <Box sx={formGrid}>
        <TypePicker fullWidth types={types} value={choice} onChange={choose} extras={reviews ? EXTRAS : EXTRAS.filter((x) => x.value === WAIVER)} />
        {entry && (
          <TextField size="small" label="Control No." value={making ? '' : shown?.reference ?? ''} placeholder={making ? 'Auto-assigned when saved' : 'Open or make an entry'}
            slotProps={{ input: { readOnly: true, startAdornment: <InputAdornment position="start"><FiHash aria-hidden /></InputAdornment> }, inputLabel: { shrink: true } }}
            sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'action.hover' } }} />
        )}
      </Box>
      {entry && !making && shown && (
        <Stack direction="row" spacing={3} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
          <EntryStepStatus status={shown.status} />
          {shown.reversal && <Chip size="small" variant="outlined" label="Reversal" />}
          <ReadOnly label="Transaction date" value={dateText(shown.date)} />
          <ReadOnly label="Made by" value={shown.createdBy} />
          {shown.approvedBy && <ReadOnly label="Approved by" value={shown.approvedBy} />}
          {shown.postedBy && <ReadOnly label="Posted by" value={shown.postedBy} />}
          {shown.documentNo && <ReadOnly label={type === 'GJ' ? 'Reference number' : 'Document'} value={shown.documentNo} />}
        </Stack>
      )}

      {type === 'WAIVER' && <PenaltyWaiversTab />}
      {type === 'LOAN_ADJ' && <LoanAdjustmentsTab branchCode={branchCode} />}
      {type === 'GLSL_ADJ' && <GlSlAdjustmentsTab branchCode={branchCode} />}
      {type === null && old && <NotMadeHere type={old} otherwise="Use a General Journal or a Debit/Credit Memo where one fits." />}
      {entry && making && (
        <NewEntry key={`${type}${branchCode}-${formKey}`} type={type as TypeId} branchCode={branchCode} onDirty={setDirty} onCancel={cancelNew}
          onSaved={(id) => { setDirty(false); setFormKey((k) => k + 1); void list.refetch().then(() => setOpenId(id)) }} />
      )}
      {entry && !making && shown && <EntryView type={type as TypeId} entry={shown} user={me.username} admin={me.admin} reviews={reviews} onChanged={() => void list.refetch()} onOpen={(id) => { void list.refetch().then(() => setOpenId(id)) }} />}
      {entry && !making && !shown && <Typography color="text.secondary">Opening the entry…</Typography>}
      {making && (
        <Panel sx={{ mt: 3 }}>
          <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>Recent {LABEL[type as TypeId]} entries</Typography>
          <EntryList entries={entries.slice(0, 12)} loading={list.isLoading} error={list.error as Error | null} onOpen={open} />
        </Panel>
      )}
      {finding && entry && <FindDialog entries={entries} loading={list.isLoading} error={list.error as Error | null} typeLabel={LABEL[type as TypeId] ?? ''}
        types={types.filter((t) => t.entry === 'GJ' || t.entry === 'DCM').map((t) => ({ value: String(t.id), label: t.name }))} type={choice} onType={choose}
        onClose={() => setFinding(false)} onOpen={(id) => { setFinding(false); open(id) }} />}
      {discarding && <DiscardDialog onKeep={() => setDiscarding(null)} onDiscard={() => { const move = discarding; setDiscarding(null); move() }} />}
    </>
  )
}

// ---- pieces of the window -----------------------------------------------------------------------------------------

// ---- making an entry ----------------------------------------------------------------------------------------------

interface DraftLine { kind: MemoKind; account: string; accountName: string; client: string; memberAccount: string; debit: string; credit: string }
const blankLine = (): DraftLine => ({ kind: 'LEDGER', account: '', accountName: '', client: '', memberAccount: '', debit: '', credit: '' })

/** A member line of a memo: the member's number, then a choice among that member's accounts of the line's kind. */
function MemberAccount({ branchCode, line, onChange }: { branchCode: number; line: DraftLine; onChange: (patch: Partial<DraftLine>) => void }) {
  const [looked, setLooked] = useState('')
  const id = Number(looked)
  const found = useQuery({ queryKey: ['memo-accounts', branchCode, id], queryFn: () => getMemoAccounts(branchCode, id), enabled: Number.isInteger(id) && id > 0, retry: false })
  const mine = (found.data?.accounts ?? []).filter((a) => a.kind === line.kind && a.status !== 17)
  const look = () => { if (line.client.trim() !== looked) { setLooked(line.client.trim()); onChange({ memberAccount: '' }) } }
  return (
    <Stack direction="row" spacing={1} sx={{ minWidth: 0 }}>
      <TextField size="small" label="Member ID" value={line.client} onChange={(e) => onChange({ client: e.target.value.replace(/\D/g, '') })} onBlur={look} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); look() } }} sx={{ width: 110 }} />
      <TextField
        select size="small" label={found.data ? found.data.clientName : 'Account'} value={line.memberAccount} onChange={(e) => onChange({ memberAccount: e.target.value })} sx={{ flex: 1, minWidth: 180 }}
        error={found.isError} helperText={found.isError ? 'No such member' : found.data && mine.length === 0 ? 'No account of this kind' : undefined} disabled={!found.data || mine.length === 0}
      >
        {mine.map((a) => <MenuItem key={`${a.typeCode}/${a.refNo}`} value={`${a.typeCode}/${a.refNo}`}>{a.type ?? 'Account'} {a.refText ?? a.refNo} · {money(a.balance)}</MenuItem>)}
      </TextField>
    </Stack>
  )
}

function NewEntry({ type, branchCode, onDirty, onSaved, onCancel }: { type: TypeId; branchCode: number; onDirty: (d: boolean) => void; onSaved: (id: number) => void; onCancel: () => void }) {
  const minimal = useTheme().look !== 'classic' // Minimal and Modern both use plain headings
  const memo = type === 'DCM'
  const me = useMe()
  const [reference, setReference] = useState('')
  const [date, setDate] = useState(today())
  const [description, setDescription] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([blankLine(), blankLine()])
  // A journal may not change a control account's balance (members' accounts would no longer add up to it); an administrator can, with a written reason.
  const [direct, setDirect] = useState(false)
  const [directReason, setDirectReason] = useState('')
  const touch = () => onDirty(true)
  const set = (i: number, patch: Partial<DraftLine>) => { touch(); setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l))) }
  const dr = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0)
  const cr = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0)
  const difference = Math.round((dr - cr) * 100) / 100
  const balanced = difference === 0 && dr > 0
  const lineDone = (l: DraftLine) => (l.kind === 'LEDGER' ? !!l.account.trim() : !!l.memberAccount) && (Number(l.debit) > 0) !== (Number(l.credit) > 0)
  const missing = [
    memo && description.trim().length < 5 ? 'the description (the reason and who authorised it)' : null,
    !lines.every(lineDone) ? 'every entry (an account and either a debit or a credit)' : null,
    !balanced ? 'equal debits and credits' : null,
    !memo && direct && directReason.trim().length < 10 ? 'why this journal changes a control account (at least 10 characters)' : null,
  ].filter(Boolean) as string[]
  const save = useMutation({
    onError: notifyError,
    meta: { done: memo ? 'Memo saved as a draft.' : 'Journal saved as a draft.' },
    mutationFn: async () => {
      if (memo) {
        const out = lines.map<MemoLineIn>((l) => {
          const [t, ref] = l.memberAccount.split('/')
          return l.kind === 'LEDGER'
            ? { kind: 'LEDGER', clientId: null, typeCode: null, refNo: null, accountCode: l.account.trim(), debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, note: null }
            : { kind: l.kind, clientId: Number(l.client) || null, typeCode: t ? Number(t) : null, refNo: ref ? Number(ref) : null, accountCode: null, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, note: null }
        })
        return (await createMemo({ branchCode, memoDate: date, description: description.trim(), lines: out })).id
      }
      return (await createJournal({ branchCode, reference: reference.trim(), journalDate: date, description: description.trim(),
        lines: lines.map((l) => ({ accountCode: l.account.trim(), debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 })),
        controlAccountReason: direct ? directReason.trim() : null })).id
    },
    onSuccess: onSaved,
  })
  const addLine = () => { touch(); setLines((ls) => [...ls, blankLine()]) }
  return (
    <Box component="form" id="backoffice-entry" onSubmit={(e) => { e.preventDefault(); if (missing.length === 0 && !save.isPending) save.mutate() }}>
      <Box sx={formGrid}>
        {memo
          ? <TextField size="small" label="Reference number" value="" placeholder="Auto-assigned when saved" slotProps={{ input: { readOnly: true, startAdornment: hashIcon }, inputLabel: { shrink: true } }} sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'action.hover' } }} />
          : <TextField size="small" label="Reference number (optional)" value={reference} placeholder="The source document’s number, e.g. JV 1023" onChange={(e) => { touch(); setReference(e.target.value) }}
              slotProps={{ htmlInput: { maxLength: 40 }, input: { startAdornment: hashIcon }, inputLabel: { shrink: true } }} />}
        <TextField size="small" type="date" label="Transaction date" required value={date} onChange={(e) => { touch(); setDate(e.target.value) }}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: memo ? { max: today() } : undefined }} />
      </Box>

      <Panel sx={{ p: 0, mb: 2, overflow: 'hidden' }}>
        {minimal
          ? <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center', px: 1.5, pt: 1.25, pb: 0.5 }}>
              <Typography variant="subtitle2" component="h3">{memo ? 'GL/SL Entries' : 'GL Entries'}</Typography>
              {memo && <InfoTip label="About GL/SL entries">On a member’s savings or share capital a debit takes money out and a credit puts it in. On a receivable, such as the canteen, a debit adds to what the member owes and a credit takes from it.</InfoTip>}
            </Stack>
          : <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', p: 1.5 }}>
              <IconTile icon={<FiList />} size={32} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" component="h3">{memo ? 'GL/SL Entries' : 'GL Entries'}</Typography>
                <Typography variant="body2" color="text.secondary">{memo ? 'On a member’s account a debit takes money out and a credit puts it in' : 'Add the affected accounts for this journal entry'}</Typography>
              </Box>
              <Button variant="outlined" startIcon={<FiPlus />} onClick={addLine}>Add entry</Button>
            </Stack>}
        <Table size="small" aria-label={memo ? 'GL/SL entries' : 'GL entries'}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 40 }} align="center">#</TableCell>
              {memo && <TableCell sx={{ width: 190 }}>Applies to</TableCell>}
              <TableCell>{memo ? 'Account / member' : 'Account'}</TableCell>
              <TableCell align="right" sx={{ width: 170 }}>Debit</TableCell>
              <TableCell align="right" sx={{ width: 170 }}>Credit</TableCell>
              <TableCell align="center" sx={{ width: 64 }}>Action</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.map((l, i) => (
              <TableRow key={i}>
                <TableCell align="center">{i + 1}</TableCell>
                {memo && (
                  <TableCell>
                    <TextField select size="small" fullWidth label="Applies to" value={l.kind} onChange={(e) => set(i, { kind: e.target.value as MemoKind, account: '', accountName: '', memberAccount: '' })}>
                      {KINDS.map(([k, label]) => <MenuItem key={k} value={k}>{label}</MenuItem>)}
                    </TextField>
                  </TableCell>
                )}
                <TableCell>
                  {l.kind === 'LEDGER'
                    ? <AccountPicker code={l.account} desc={l.accountName} label={`Entry ${i + 1} account`} width={380} showName placeholder="Select account number or name"
                        search={(q) => searchPostingAccounts(branchCode, q)} recentKey="coop.journalRecentAccounts"
                        onPick={(a) => set(i, { account: a?.code ?? '', accountName: a?.description ?? '' })} />
                    : <MemberAccount key={l.kind} branchCode={branchCode} line={l} onChange={(patch) => set(i, patch)} />}
                </TableCell>
                <TableCell><MoneyField size="small" label="Debit" value={l.debit} onValueChange={(v) => set(i, { debit: v })} fullWidth /></TableCell>
                <TableCell><MoneyField size="small" label="Credit" value={l.credit} onValueChange={(v) => set(i, { credit: v })} fullWidth /></TableCell>
                <TableCell align="center"><IconButton aria-label={`Remove entry ${i + 1}`} disabled={lines.length <= 2} onClick={() => { touch(); setLines((ls) => ls.filter((_, j) => j !== i)) }}><FiTrash2 /></IconButton></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Box sx={{ px: 1, py: 0.75 }}><Button startIcon={<FiPlus />} onClick={addLine} aria-label="Add another entry">Add entry</Button></Box>
        <Totals debit={dr} credit={cr} />
      </Panel>

      <TextField fullWidth multiline minRows={2} size="small" label={memo ? 'Description: the reason and who authorised it' : 'Description'} value={description}
        placeholder="Enter transaction description…" onChange={(e) => { touch(); setDescription(e.target.value) }}
        slotProps={{ htmlInput: { maxLength: memo ? 200 : 255 }, inputLabel: { shrink: true },
          input: { startAdornment: <InputAdornment position="start" sx={{ alignSelf: 'flex-start', mt: 1.25, color: 'text.secondary' }}><FiFileText aria-hidden /></InputAdornment> } }} />

      {!memo && me.admin && direct && (
        <Box sx={{ mt: 1.5 }}>
          <Typography variant="body2" sx={{ mb: 1 }} color="text.secondary">
            A journal changes the general ledger only, so a control account such as Savings Deposit would no longer equal the members&rsquo; accounts.
            Use a debit/credit memo to change members&rsquo; balances. Use this only for an opening balance or an approved correction; the reason is kept in the audit log.
          </Typography>
          <TextField fullWidth size="small" label="Why it changes a control account" value={directReason} required
            onChange={(e) => { touch(); setDirectReason(e.target.value) }} slotProps={{ htmlInput: { maxLength: 250 } }} />
        </Box>
      )}
      {missing.length > 0 && <Typography variant="body2" sx={{ mt: 1.5 }} color="text.secondary">To save, fill in {missing.join(', ')}.</Typography>}
      <Stack direction="row" spacing={1} sx={{ mt: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 240 }}>
          {!memo && me.admin && (
            <FormControlLabel
              control={<Checkbox size="small" checked={direct} onChange={(e) => { touch(); setDirect(e.target.checked) }} />}
              label={<Typography>This journal changes a control account directly (administrators only)</Typography>}
            />
          )}
        </Box>
        <Button variant="outlined" onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="contained" startIcon={<FiSave />} disabled={missing.length > 0 || save.isPending}>{memo ? 'Save memo' : 'Save journal entry'}</Button>
      </Stack>
    </Box>
  )
}

// ---- one saved entry ----------------------------------------------------------------------------------------------

function EntryView({ type, entry, user, admin, reviews, onChanged, onOpen }: { type: TypeId; entry: Entry; user: string; admin: boolean; reviews: boolean; onChanged: () => void; onOpen: (id: number) => void }) {
  const minimal = useTheme().look !== 'classic' // Minimal and Modern both use plain headings
  const qc = useQueryClient()
  const memo = type === 'DCM'
  const noun = memo ? 'memo' : 'journal'
  const detail = useQuery({ queryKey: ['backoffice-entry', type, entry.id], queryFn: () => detailOf(type, entry.id) })
  const [asking, setAsking] = useState<'cancel' | 'reverse' | null>(null)
  const [reason, setReason] = useState('')
  const done = () => { void qc.invalidateQueries({ queryKey: ['backoffice-entry', type, entry.id] }); onChanged() }
  const step = useMutation({
    onError: notifyError,
    meta: { done: (_, s) => ({ submit: `The ${noun} was sent for review.`, approve: 'Approved. A third person can now post it.', post: `The ${noun} was posted.` } as Record<string, string>)[s as string] ?? null },
    mutationFn: async (s: 'submit' | 'approve' | 'post'): Promise<unknown> => (memo ? memoStep(entry.id, s) : journalStep(entry.id, s)),
    onSuccess: done,
  })
  const ask = useMutation({
    onError: notifyError,
    meta: { done: (r) => (asking === 'cancel' ? `The ${noun} was cancelled.` : `Reversal draft ${(r as { reference: string }).reference} made. It goes through review and approval like any ${noun}.`) },
    mutationFn: async (): Promise<{ id: number; reference: string }> => (asking === 'cancel' ? cancelMemo(entry.id, reason.trim()) : memo ? reverseMemo(entry.id, reason.trim()) : reverseJournal(entry.id, reason.trim())),
    onSuccess: (r) => { const wasReverse = asking === 'reverse'; setAsking(null); setReason(''); done(); if (wasReverse && r.id !== entry.id) onOpen(r.id) },
  })
  const me = user.toLowerCase()
  const maker = entry.createdBy.toLowerCase() === me
  const approver = entry.approvedBy?.toLowerCase() === me
  const lines = detail.data?.lines ?? []
  const dr = lines.reduce((t, l) => t + l.debit, 0)
  const cr = lines.reduce((t, l) => t + l.credit, 0)
  const s = entry.status

  return (
    <>
      <Panel sx={{ p: 0, mb: 2, overflow: 'hidden' }}>
        <Stack direction="row" spacing={1.5} sx={minimal ? { alignItems: 'center', px: 1.5, pt: 1.25, pb: 0.5 } : { alignItems: 'center', p: 1.5 }}>
          {!minimal && <IconTile icon={<FiList />} size={32} />}
          <Typography variant="subtitle2" component="h3">{memo ? 'GL/SL Entries' : 'GL Entries'}</Typography>
        </Stack>
        <Table size="small" aria-label={memo ? 'GL/SL entries' : 'GL entries'}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 32 }}>#</TableCell><TableCell>Account</TableCell>
              {memo && <><TableCell>Member ID</TableCell><TableCell>Name of member</TableCell></>}
              <TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {detail.isLoading && <TableRow><TableCell colSpan={memo ? 6 : 4}>Loading…</TableCell></TableRow>}
            {detail.error && <TableRow><TableCell colSpan={memo ? 6 : 4}><Alert severity="error">{(detail.error as Error).message}</Alert></TableCell></TableRow>}
            {lines.map((l, i) => (
              <TableRow key={i}>
                <TableCell>{i + 1}</TableCell>
                <TableCell>{l.account}{l.title ? <Typography variant="body2" component="span" sx={{ ml: 1 }} color="text.secondary">{l.title}</Typography> : null}</TableCell>
                {memo && <><TableCell>{l.clientId ?? ''}</TableCell><TableCell>{l.clientName ?? ''}</TableCell></>}
                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.debit ? money(l.debit) : ''}</TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.credit ? money(l.credit) : ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {detail.data && <Totals debit={dr} credit={cr} />}
      </Panel>

      <Panel sx={{ mb: 2 }}>
        <Typography variant="caption" color="text.secondary">Description</Typography>
        <Typography sx={{ whiteSpace: 'pre-wrap', mb: 1.5 }}>{entry.description || '—'}</Typography>
        {detail.data?.cancelReason && <Alert severity="info" sx={{ mb: 1.5 }}>Cancelled: {detail.data.cancelReason}</Alert>}
        {s === 'FOR_REVIEW' && maker && <Alert severity="info" sx={{ mb: 1.5 }}>Someone other than the person who made this {noun} has to approve it.</Alert>}
        {memo && s === 'APPROVED' && (maker || approver) && <Alert severity="info" sx={{ mb: 1.5 }}>A third person, who neither made nor approved it, has to post it.</Alert>}
        {asking && <TextField fullWidth autoFocus size="small" label={asking === 'cancel' ? 'Reason for cancelling' : 'Reason for the reversal'} value={reason} onChange={(e) => setReason(e.target.value)} sx={{ mb: 1.5 }} />}
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', flexWrap: 'wrap', rowGap: 1 }}>
          {asking && <Button onClick={() => { setAsking(null); setReason('') }}>Back</Button>}
          {memo && ['DRAFT', 'FOR_REVIEW', 'APPROVED'].includes(s) && !asking && (maker || admin) && <Button color="warning" onClick={() => setAsking('cancel')}>Cancel memo</Button>}
          {s === 'DRAFT' && !asking && <Button variant="contained" disabled={step.isPending} onClick={() => step.mutate('submit')}>Send for review</Button>}
          {s === 'FOR_REVIEW' && !asking && (
            <Gated allowed={reviews && !maker} reason={reviews ? `You made this ${noun}. Someone else has to approve it.` : BOOKKEEPER_ONLY}>
              <Button variant="contained" disabled={step.isPending} onClick={() => step.mutate('approve')}>Approve</Button>
            </Gated>
          )}
          {s === 'APPROVED' && !asking && (
            <Gated allowed={reviews && (!memo || (!maker && !approver))} reason={reviews ? 'You made or approved this memo. A third person has to post it.' : BOOKKEEPER_ONLY}>
              <ConfirmButton variant="contained" disabled={step.isPending} onConfirm={() => step.mutate('post')} title={`Post ${noun} ${entry.reference}?`}
                message={<>It writes <b>{money(entry.total)}</b> {memo ? 'to members’ accounts and the ledger' : 'to the general ledger'}, dated {fmtDate(entry.date)}. A posted {noun} cannot be edited; a mistake is corrected with a reversal.</>}>Post</ConfirmButton>
            </Gated>
          )}
          {s === 'POSTED' && !asking && reviews && <Button color="warning" onClick={() => setAsking('reverse')}>Reverse…</Button>}
          {asking && <Button variant="contained" color="warning" disabled={ask.isPending || reason.trim().length < 3} onClick={() => ask.mutate()}>{asking === 'cancel' ? 'Cancel the memo' : 'Make the reversal draft'}</Button>}
        </Stack>
      </Panel>

      <Panel>
        <Typography variant="subtitle2" component="p" sx={{ mb: 1 }}>Supporting documents</Typography>
        <DocumentsPanel entityType="JOURNAL" entityId={entry.reference} />
      </Panel>
    </>
  )
}

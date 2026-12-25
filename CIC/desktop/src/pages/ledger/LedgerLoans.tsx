import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FiPlus } from 'react-icons/fi'
import {
  addLedgerLoan, changeLoanStatus, getLedgerLoan, listLedgerLoans, listLedgerMembers, recordFee, recordPayment, replaceSchedule, reverseEntry,
  type Instalment, type LedgerEntry, type LedgerLoan, type LedgerLoanRow, type LoanShow,
} from '../../api'
import { useNotice } from '../../notices'
import { card, MONO } from '../../theme'
import { ReasonDialog } from '../../ui/ReasonDialog'
import { Figure, Pager, Table, type Column } from '../../ui/Table'
import { parseSchedule } from './schedulePaste'
import { fullName, KIND, modeWord, MODES, money, statusWord, today } from './words'

const COLUMNS: Column<LedgerLoanRow>[] = [
  { key: 'c', label: 'CIC contract no.', value: (l) => <Box component="span" sx={MONO}>{l.contract_no}</Box> },
  { key: 'm', label: 'Member', value: (l) => `${fullName(l)} (${l.branch}-${l.member_no})` },
  { key: 't', label: 'Loan', value: (l) => `${l.loan_type_name ?? `Type ${l.loan_type}`} · ref ${l.reference_no}` },
  { key: 'r', label: 'Released', value: (l) => l.released_on },
  { key: 'a', label: 'Amount', align: 'right', value: (l) => money(l.amount) },
  { key: 'b', label: 'Balance', align: 'right', value: (l) => money(l.balance) },
  { key: 's', label: 'Schedule', value: (l) => (l.has_schedule ? 'Yes' : <Box component="span" sx={{ color: 'warning.main' }}>Missing</Box>) },
  { key: 'st', label: 'Status', value: (l) => statusWord(l.status) },
]

const SCHEDULE_COLUMNS: Column<Instalment>[] = [
  { key: 'n', label: 'No.', align: 'right', value: (i) => i.seq },
  { key: 'd', label: 'Due', value: (i) => i.dueOn },
  { key: 'p', label: 'Principal', align: 'right', value: (i) => money(i.principal) },
  { key: 'i', label: 'Interest', align: 'right', value: (i) => money(i.interest) },
]

/** Pasting a schedule copied from the cooperative's system: shows what was read before it is saved. */
function SchedulePaste({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const r = parseSchedule(value)
  const p = r.rows.reduce((s, i) => s + i.principal, 0)
  return (
    <Box>
      <TextField label="Schedule (paste from your system: due date, principal, interest a line)" value={value} onChange={(e) => onChange(e.target.value)} fullWidth multiline minRows={5} maxRows={12}
        slotProps={{ htmlInput: { sx: { ...MONO, fontSize: 13 } } }} />
      <Typography variant="body2" color={r.problems.length ? 'error' : 'text.secondary'} sx={{ mt: 0.5 }}>
        {r.problems.length ? r.problems.slice(0, 3).join(' ') : value.trim() ? `${r.rows.length} instalments read, principal ${money(p)}.` : 'Headings and total lines are skipped.'}
      </Typography>
    </Box>
  )
}

/** A new loan: the member, its terms as in the cooperative's system, and its schedule. */
function NewLoan({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (l: LedgerLoan) => void }) {
  const [who, setWho] = useState('')
  const [member, setMember] = useState<{ branch: number; member_no: number; name: string } | null>(null)
  const [f, setF] = useState({ loanType: '', loanTypeName: '', referenceNo: '', cicContractType: '', amount: '', releasedOn: today(), maturesOn: '', paymentMode: '4' })
  const [schedule, setSchedule] = useState('')
  useEffect(() => { if (open) { setWho(''); setMember(null); setSchedule(''); setF((x) => ({ ...x, loanType: '', loanTypeName: '', referenceNo: '', amount: '', maturesOn: '' })) } }, [open])
  const found = useQuery({ queryKey: ['ledger-members', who, 0], queryFn: () => listLedgerMembers(who, 0), enabled: open && who.trim().length > 1 && !member })
  const parsed = parseSchedule(schedule)
  const note = useNotice()
  const save = useMutation({
    mutationFn: () => addLedgerLoan({
      branch: member!.branch, memberNo: member!.member_no, loanType: Number(f.loanType), loanTypeName: f.loanTypeName, referenceNo: Number(f.referenceNo),
      cicContractType: f.cicContractType ? Number(f.cicContractType) : null, amount: Number(f.amount.replace(/,/g, '')), releasedOn: f.releasedOn, maturesOn: f.maturesOn,
      paymentMode: f.paymentMode, schedule: parsed.rows,
    }),
    onSuccess: onSaved,
    onError: note.error,
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const ready = !!member && !!f.loanType && !!f.referenceNo && !!f.amount && !!f.releasedOn && parsed.problems.length === 0
  return (
    <Dialog open={open} onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="md" aria-labelledby="new-loan-title">
      <DialogTitle id="new-loan-title">New loan</DialogTitle>
      <DialogContent>
        <Box sx={{ mt: 1, mb: 2 }}>
          {member
            ? <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><Chip label={`${member.name} (${member.branch}-${member.member_no})`} onDelete={() => setMember(null)} /></Stack>
            : <>
                <TextField label="Member (name or number)" value={who} onChange={(e) => setWho(e.target.value)} sx={{ width: 340 }} autoFocus />
                {found.data && (
                  <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1, flexWrap: 'wrap' }}>
                    {found.data.items.slice(0, 8).map((m) => (
                      <Chip key={`${m.branch}-${m.member_no}`} label={`${fullName(m)} (${m.branch}-${m.member_no})`} onClick={() => setMember({ branch: m.branch, member_no: m.member_no, name: fullName(m) })} />
                    ))}
                    {found.data.items.length === 0 && <Typography variant="body2" color="text.secondary">Not in the ledger. Add the member first (Members).</Typography>}
                  </Stack>
                )}
              </>}
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 1.5, mb: 2 }}>
          <TextField label="Loan type code" value={f.loanType} onChange={(e) => setF({ ...f, loanType: e.target.value.replace(/\D/g, '') })} required />
          <TextField label="Loan type name" value={f.loanTypeName} onChange={set('loanTypeName')} />
          <TextField label="Reference no." value={f.referenceNo} onChange={(e) => setF({ ...f, referenceNo: e.target.value.replace(/\D/g, '') })} required />
          <TextField label="CIC contract type" value={f.cicContractType} onChange={(e) => setF({ ...f, cicContractType: e.target.value.replace(/\D/g, '') })} />
          <TextField label="Amount granted" value={f.amount} onChange={set('amount')} required />
          <TextField label="Released on" type="date" value={f.releasedOn} onChange={set('releasedOn')} slotProps={{ inputLabel: { shrink: true } }} required />
          <TextField label="Matures on" type="date" value={f.maturesOn} onChange={set('maturesOn')} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label="Pays" select value={f.paymentMode} onChange={set('paymentMode')}>{MODES.map(([c, w]) => <MenuItem key={c} value={c}>{w}</MenuItem>)}</TextField>
        </Box>
        <SchedulePaste value={schedule} onChange={setSchedule} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button variant="contained" disabled={!ready || save.isPending} onClick={() => save.mutate()}>Add the loan</Button>
      </DialogActions>
    </Dialog>
  )
}

/** One loan: where it stands, its payments (record, reverse), its status and its schedule. */
function LoanPanel({ id }: { id: number }) {
  const qc = useQueryClient()
  const note = useNotice()
  const [asOf, setAsOf] = useState('')
  const [part, setPart] = useState<'entries' | 'schedule' | 'status'>('entries')
  const [pay, setPay] = useState({ paidOn: today(), principal: '', interest: '', receiptNo: '', note: '' })
  const [fee, setFee] = useState<{ on: string; amount: string; note: string } | null>(null)
  const [reversing, setReversing] = useState<LedgerEntry | null>(null)
  const [statusOpen, setStatusOpen] = useState(false)
  const [newStatus, setNewStatus] = useState('Current')
  const [statusOn, setStatusOn] = useState(today())
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [schedule, setSchedule] = useState('')
  const q = useQuery({ queryKey: ['ledger-loan', id, asOf], queryFn: () => getLedgerLoan(id, asOf || undefined) })
  const l = q.data
  const fresh = (text: string) => {
    note.done(text)
    void qc.invalidateQueries({ queryKey: ['ledger-loan', id] }); void qc.invalidateQueries({ queryKey: ['ledger-loans'] }); void qc.invalidateQueries({ queryKey: ['ledger'] })
  }
  const amount = (v: string) => Number(v.replace(/,/g, '') || 0)
  const paying = useMutation({
    mutationFn: () => recordPayment(id, { ...pay, principal: amount(pay.principal), interest: amount(pay.interest) }),
    onSuccess: () => { fresh(`Payment recorded on ${l?.contract_no}.`); setPay({ ...pay, principal: '', interest: '', receiptNo: '', note: '' }) },
    onError: note.error,
  })
  const reverse = useMutation({ mutationFn: (reason: string) => reverseEntry(reversing!.id, reason), onSuccess: () => { fresh(reversing?.kind === 'FEE' ? 'Fee reversed.' : 'Payment reversed.'); setReversing(null) }, onError: note.error })
  const charging = useMutation({
    mutationFn: () => recordFee(id, { chargedOn: fee!.on, amount: amount(fee!.amount), note: fee!.note }),
    onSuccess: () => { fresh(`Fee added to ${l?.contract_no}.`); setFee(null) }, onError: note.error,
  })
  const status = useMutation({ mutationFn: (reason: string) => changeLoanStatus(id, newStatus, statusOn, reason), onSuccess: () => { fresh('Status changed.'); setStatusOpen(false) }, onError: note.error })
  const parsed = parseSchedule(schedule)
  const sched = useMutation({ mutationFn: (reason: string) => replaceSchedule(id, parsed.rows, reason), onSuccess: () => { fresh('Schedule saved.'); setScheduleOpen(false); setSchedule('') }, onError: note.error })
  if (q.error) return <Alert severity="error">{(q.error as Error).message}</Alert>
  if (!l) return null
  const fg = l.figures
  const closed = l.closed_through

  const ENTRY_COLUMNS: Column<LedgerEntry>[] = [
    { key: 'd', label: 'Date', value: (e) => e.entry_on },
    { key: 'k', label: 'Entry', value: (e) => KIND[e.kind] + (e.reversed_by ? ' (reversed)' : '') },
    { key: 'p', label: 'Principal', align: 'right', value: (e) => money(e.principal) },
    { key: 'i', label: 'Interest and fees paid', align: 'right', value: (e) => (Number(e.interest) ? money(e.interest) : '') },
    { key: 'f', label: 'Fee charged', align: 'right', value: (e) => (Number(e.fee) ? money(e.fee) : '') },
    { key: 'r', label: 'Receipt', value: (e) => e.receipt_no ?? '' },
    { key: 'n', label: 'Note', value: (e) => e.note ?? (e.batch_ref ? `Upload ${e.batch_ref}` : '') },
    { key: 'by', label: 'By', value: (e) => e.created_by },
    { key: 'x', label: '', value: (e) => ((e.kind === 'PAYMENT' || e.kind === 'FEE') && !e.reversed_by ? <Button size="small" color="error" onClick={() => setReversing(e)}>Reverse</Button> : null) },
  ]

  return (
    <Box component="section" aria-labelledby="ledger-loan-title" sx={{ ...card, p: 2 }}>
      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'baseline', mb: 1.5, flexWrap: 'wrap' }}>
        <Typography id="ledger-loan-title" variant="h5" component="h2" sx={MONO}>{l.contract_no}</Typography>
        <Typography variant="body2" color="text.secondary">{l.member_name} ({l.branch}-{l.member_no}) · {l.loan_type_name ?? `Type ${l.loan_type}`} · ref {l.reference_no} · {modeWord(l.payment_mode)}</Typography>
        <Box sx={{ flex: 1 }} />
        <TextField label="As at" type="date" value={asOf || l.as_of} onChange={(e) => setAsOf(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 160 }} />
      </Stack>
      <Stack direction="row" spacing={3} useFlexGap sx={{ flexWrap: 'wrap', mb: 2 }}>
        <Figure label="Amount granted" value={money(l.amount)} />
        <Figure label="Principal balance" value={money(l.balance)} />
        <Figure label="Status" value={l.paid_off_on ? `Paid off ${l.paid_off_on}` : statusWord(l.status)} />
        <Figure label="Last payment" value={l.last_payment_on ? `${l.last_payment_on} · ${money(l.last_payment_amount)}` : 'None'} />
        {fg && <Figure label="Principal past due" value={fg.pastDue > 0 ? `${money(fg.pastDue)} · ${fg.daysPastDue} days` : 'None'} tone={fg.pastDue > 0 ? 'error' : undefined} />}
        {fg && <Figure label="Unpaid interest and fees" value={fg.unpaidCharges > 0 ? money(fg.unpaidCharges) : 'None'} tone={fg.unpaidCharges > 0 ? 'error' : undefined} />}
        {fg && <Figure label="Next due" value={fg.nextDue ? `${fg.nextDue} · ${money(fg.nextAmount)}` : 'None left'} />}
        {fg && <Figure label="Instalments unpaid" value={`${fg.unpaid} of ${fg.instalments}`} />}
      </Stack>
      {!fg && <Alert severity="warning" sx={{ mb: 2 }}>No schedule yet: the file leaves out this loan&apos;s instalments and past-due figures. Paste it under Schedule.</Alert>}

      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, mb: 2 }}>
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>Record a payment (as on the receipt)</Typography>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField label="Paid on" type="date" value={pay.paidOn} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 160 }} />
          <TextField label="Principal" value={pay.principal} onChange={(e) => setPay({ ...pay, principal: e.target.value })} sx={{ width: 140 }} />
          <TextField label="Interest and fees" value={pay.interest} onChange={(e) => setPay({ ...pay, interest: e.target.value })} sx={{ width: 150 }} />
          <TextField label="Receipt no." value={pay.receiptNo} onChange={(e) => setPay({ ...pay, receiptNo: e.target.value })} sx={{ width: 150 }} />
          <TextField label="Note" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} sx={{ width: 200 }} />
          <Button variant="contained" disabled={paying.isPending || amount(pay.principal) + amount(pay.interest) <= 0 || !pay.paidOn} onClick={() => paying.mutate()}>Record</Button>
        </Stack>
        {closed && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>Months up to {closed} are closed: their file was generated.</Typography>}
      </Box>

      <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
        <Tabs value={part} onChange={(_, v: typeof part) => setPart(v)} sx={{ flex: 1 }}>
          <Tab value="entries" label={`Entries (${l.entries.length})`} /><Tab value="schedule" label={`Schedule (${l.schedule.length})`} /><Tab value="status" label="Status changes" />
        </Tabs>
        {part === 'entries' && !l.paid_off_on && <Button onClick={() => setFee({ on: today(), amount: '', note: '' })}>Add a fee or penalty</Button>}
        {part === 'schedule' && <Button onClick={() => setScheduleOpen(true)}>{l.schedule.length ? 'Replace the schedule' : 'Paste the schedule'}</Button>}
        {part === 'status' && <Button onClick={() => { setNewStatus(l.status === null ? 'Written off' : 'Current'); setStatusOn(today()); setStatusOpen(true) }}>Change the status</Button>}
      </Stack>
      {part === 'entries' && <Table rows={l.entries} columns={ENTRY_COLUMNS} rowKey={(e) => String(e.id)} label="Entries" empty="No entries." />}
      {part === 'schedule' && <Table rows={l.schedule} columns={SCHEDULE_COLUMNS} rowKey={(i) => String(i.seq)} label="Schedule" empty="No schedule yet." />}
      {part === 'status' && <Table rows={l.statuses} rowKey={(_, i) => String(i)} label="Status changes" empty="Current since it was released." columns={[
        { key: 'd', label: 'From', value: (s) => s.status_on }, { key: 's', label: 'Status', value: (s) => statusWord(s.status) },
        { key: 'r', label: 'Reason', value: (s) => s.reason }, { key: 'b', label: 'By', value: (s) => s.created_by },
      ]} />}

      {fee && <ReasonDialog open title="Add a fee or penalty" confirm="Add" optional intro="As your own system charged it. It is owed until a payment covers it, and the file for the CIC includes it."
        canSubmit={!!fee.on && amount(fee.amount) > 0} busy={charging.isPending} onCancel={() => setFee(null)} onConfirm={() => charging.mutate()}>
        <Stack direction="row" spacing={1.5} sx={{ mb: 2 }}>
          <TextField label="Charged on" type="date" value={fee.on} onChange={(e) => setFee({ ...fee, on: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
          <TextField label="Amount" value={fee.amount} onChange={(e) => setFee({ ...fee, amount: e.target.value })} sx={{ width: 150 }} />
          <TextField label="Note" value={fee.note} onChange={(e) => setFee({ ...fee, note: e.target.value })} sx={{ flex: 1 }} />
        </Stack>
      </ReasonDialog>}
      <ReasonDialog open={!!reversing} title={reversing?.kind === 'FEE' ? 'Reverse the fee?' : 'Reverse the payment?'} confirm="Reverse"
        intro={reversing?.kind === 'FEE' ? `The fee of ${money(reversing.fee)} on ${reversing.entry_on} is undone by an entry of the opposite amount. The fee stays on record.` : reversing ? `The payment of ${money(-reversing.principal)} principal and ${money(reversing.interest)} interest and fees on ${reversing.entry_on}${reversing.receipt_no ? ` (receipt ${reversing.receipt_no})` : ''} is undone by an entry of the opposite amount. The payment stays on record.` : ''}
        busy={reverse.isPending} onCancel={() => setReversing(null)} onConfirm={(r) => reverse.mutate(r)} />
      <ReasonDialog open={statusOpen} title="Change the status" confirm="Change" intro="The file as at any later cut-off carries the new status."
        busy={status.isPending} onCancel={() => setStatusOpen(false)} onConfirm={(r) => status.mutate(r)}>
        <Stack direction="row" spacing={1.5} sx={{ mb: 2 }}>
          <TextField label="Status" select value={newStatus} onChange={(e) => setNewStatus(e.target.value)} sx={{ width: 200 }}>
            {['Current', 'Written off', 'Litigation'].map((s) => <MenuItem key={s} value={s}>{s === 'Litigation' ? 'In litigation' : s}</MenuItem>)}
          </TextField>
          <TextField label="From" type="date" value={statusOn} onChange={(e) => setStatusOn(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
        </Stack>
      </ReasonDialog>
      <ReasonDialog open={scheduleOpen} title={l.schedule.length ? 'Replace the schedule' : 'Paste the schedule'} confirm="Save the schedule" optional={!l.schedule.length}
        intro="Copy the loan's schedule from your system. The principal of the instalments must add up to the amount granted."
        canSubmit={parsed.rows.length > 0 && parsed.problems.length === 0}
        busy={sched.isPending} onCancel={() => setScheduleOpen(false)} onConfirm={(r) => sched.mutate(r)}>
        <Box sx={{ mb: 2 }}><SchedulePaste value={schedule} onChange={setSchedule} /></Box>
      </ReasonDialog>
    </Box>
  )
}

/** The loans kept in the ledger. */
export default function LedgerLoans({ openId, onOpen }: { openId: number | null; onOpen: (id: number | null) => void }) {
  const qc = useQueryClient()
  const note = useNotice()
  const [q, setQ] = useState('')
  const [show, setShow] = useState<LoanShow>('open')
  const [page, setPage] = useState(0)
  const [adding, setAdding] = useState(false)
  const list = useQuery({ queryKey: ['ledger-loans', q, show, page], queryFn: () => listLedgerLoans(q, show, page), placeholderData: keepPreviousData })
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box component="section" aria-label="Ledger loans" sx={{ ...card, p: 2 }}>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ mb: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField label="Find by member (name or number)" value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} sx={{ width: 300 }} />
          <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v: LoanShow | null) => { if (v) { setShow(v); setPage(0) } }} aria-label="Show">
            <ToggleButton value="open">With a balance</ToggleButton><ToggleButton value="noschedule">No schedule</ToggleButton><ToggleButton value="all">All</ToggleButton>
          </ToggleButtonGroup>
          <Box sx={{ flex: 1 }} />
          <Pager page={page} size={50} total={list.data?.total ?? 0} onPage={setPage} />
          <Button variant="contained" startIcon={<FiPlus />} onClick={() => setAdding(true)}>New loan</Button>
        </Stack>
        {list.error && <Alert severity="error">{(list.error as Error).message}</Alert>}
        {list.data && <Table rows={list.data.items} columns={COLUMNS} rowKey={(l) => String(l.id)} label="Loans" maxHeight={300}
          selected={openId === null ? null : String(openId)} onRowClick={(l) => onOpen(l.id)} empty="No loan found." />}
      </Box>
      {openId !== null && <LoanPanel key={openId} id={openId} />}
      <NewLoan open={adding} onClose={() => setAdding(false)} onSaved={(l) => {
        note.done(`Loan ${l.contract_no} added.`); setAdding(false); onOpen(l.id)
        void qc.invalidateQueries({ queryKey: ['ledger-loans'] }); void qc.invalidateQueries({ queryKey: ['ledger'] })
      }} />
    </Box>
  )
}

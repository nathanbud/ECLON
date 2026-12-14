import { Box, Button, Chip, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FiCheck, FiRotateCcw, FiSave, FiSend, FiX } from 'react-icons/fi'
import {
  cancelLoanAdjustment, createLoanAdjustment, getAdjustableLoans, getLoanAdjustment, listLoanAdjustments, loanAdjustmentStep, previewLoanAdjustment, reverseLoanAdjustment,
  type AdjustableLoan, type LoanAdjustment, type LoanAdjustmentKind, type LoanAdjustmentLine, type LoanAdjustmentRequest, type LoanPart,
} from './api'
import { ReasonDialog } from './appleUi'
import { Panel, ReadOnly, ToolButton, Toolbar } from './BackOfficeParts'
import DocumentsPanel from './DocumentsPanel'
import { EntryStepStatus } from './EntryStepStatus'
import MoneyField from './MoneyField'
import { useMe } from './session'
import { Alert } from './ui/Alert'
import { ConfirmButton } from './ui/dialogs'
import { money } from './ui/format'
import { LoadingRow } from './ui/Loading'
import { notifyError } from './ui/notices'
import { useLeaveGuard } from './leaveGuard'

/** The kinds a person makes, in the words the screen uses; a reversal is made with Reverse… on a posted one. */
const KINDS: { value: Exclude<LoanAdjustmentKind, 'REVERSAL'>; label: string; note: string }[] = [
  { value: 'REALLOCATE', label: 'Correct a payment’s split', note: 'An amount credited to the wrong part (principal, interest or penalty) of the same loan' },
  { value: 'MOVE_PAYMENT', label: 'Move a payment to another loan', note: 'An amount credited to the wrong loan or the wrong member' },
  { value: 'RECLASSIFY', label: 'Reclassify the loan', note: 'Past due, in litigation, restructured, or back to current' },
  { value: 'WRITE_OFF', label: 'Write off', note: 'An uncollectible past-due loan, on the board’s authority; an administrator approves' },
]
const PARTS: [LoanPart, string][] = [['PRINCIPAL', 'Principal'], ['INTEREST', 'Interest'], ['PENALTY', 'Penalty']]
const STATUSES: [number, string][] = [[11, 'Current'], [12, 'Past due'], [13, 'In litigation'], [14, 'Restructured']]

const loanLabel = (l: AdjustableLoan) => `${l.type} #${l.refNo} · ${l.statusWords} · ${money(l.outstanding)} outstanding`
const keyOf = (l: AdjustableLoan) => `${l.typeCode}/${l.refNo}`

/** A member number and that member's loans, to choose one. */
function LoanChooser({ label, branchCode, client, onClient, loanKey, onLoan }: {
  label: string; branchCode: number; client: string; onClient: (v: string) => void; loanKey: string; onLoan: (key: string, loan: AdjustableLoan | null) => void
}) {
  const id = Number(client) || 0
  const loans = useQuery({ queryKey: ['adjustable-loans', branchCode, id], queryFn: () => getAdjustableLoans(branchCode, id), enabled: id > 0, retry: false })
  const list = loans.data?.loans ?? []
  return (
    <>
      <TextField size="small" label={`${label}: member number`} value={client} inputMode="numeric"
        onChange={(e) => { onClient(e.target.value.replace(/\D/g, '')); onLoan('', null) }}
        error={!!loans.error} helperText={loans.error ? (loans.error as Error).message : loans.data?.clientName ?? ' '} />
      <TextField select size="small" label={`${label}: loan`} value={list.some((l) => keyOf(l) === loanKey) ? loanKey : ''} disabled={list.length === 0}
        onChange={(e) => onLoan(e.target.value, list.find((l) => keyOf(l) === e.target.value) ?? null)}
        helperText={id > 0 && loans.isSuccess && list.length === 0 ? 'This member has no loans.' : ' '}>
        {list.map((l) => <MenuItem key={keyOf(l)} value={keyOf(l)}>{loanLabel(l)}</MenuItem>)}
      </TextField>
    </>
  )
}

function Lines({ lines, q }: { lines: LoanAdjustmentLine[]; q?: { isLoading: boolean; isError: boolean; error: unknown } }) {
  const debit = lines.reduce((s, l) => s + l.debit, 0), credit = lines.reduce((s, l) => s + l.credit, 0)
  return (
    <Table size="small" aria-label="Ledger lines">
      <TableHead>
        <TableRow>
          <TableCell>Account</TableCell><TableCell>Member and loan</TableCell><TableCell>Part</TableCell>
          <TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {q && <LoadingRow q={q} what="the lines" />}
        {lines.map((l) => (
          <TableRow key={l.lineNo}>
            <TableCell>{l.account ?? '—'}{l.accountTitle ? <Typography variant="body2" component="span" color="text.secondary" sx={{ ml: 1 }}>{l.accountTitle}</Typography> : null}</TableCell>
            <TableCell>{l.clientId ? `${l.clientId} ${l.clientName ?? ''} · ${l.loanType ?? 'Loan'} #${l.refNo}` : 'Ledger account'}</TableCell>
            <TableCell>{l.part ?? ''}</TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.debit ? money(l.debit) : ''}</TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.credit ? money(l.credit) : ''}</TableCell>
          </TableRow>
        ))}
        {lines.length > 0 && (
          <TableRow>
            <TableCell colSpan={3}><Typography variant="subtitle2" component="p">Total</Typography></TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}><Typography variant="subtitle2" component="p">{money(debit)}</Typography></TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}><Typography variant="subtitle2" component="p">{money(credit)}</Typography></TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  )
}

function NewAdjustment({ branchCode, onSaved }: { branchCode: number; onSaved: (id: number) => void }) {
  const [kind, setKind] = useState<Exclude<LoanAdjustmentKind, 'REVERSAL'>>('REALLOCATE')
  const [client, setClient] = useState('')
  const [loanKey, setLoanKey] = useState('')
  const [loan, setLoan] = useState<AdjustableLoan | null>(null)
  const [toClient, setToClient] = useState('')
  const [toKey, setToKey] = useState('')
  const [toLoan, setToLoan] = useState<AdjustableLoan | null>(null)
  const [from, setFrom] = useState<LoanPart>('INTEREST')
  const [to, setTo] = useState<LoanPart>('PRINCIPAL')
  const [toStatus, setToStatus] = useState(12)
  const [amount, setAmount] = useState('')
  const [authority, setAuthority] = useState('')
  const [reason, setReason] = useState('')
  const dirty = !!(client || amount || reason || authority)
  useLeaveGuard(dirty ? 'The loan adjustment has not been saved.' : null)

  const req: LoanAdjustmentRequest | null = loan ? {
    branchCode, kind, clientId: Number(client), typeCode: loan.typeCode, refNo: loan.refNo,
    fromPart: kind === 'REALLOCATE' || kind === 'MOVE_PAYMENT' ? from : null, toPart: kind === 'REALLOCATE' || kind === 'MOVE_PAYMENT' ? to : null,
    toClientId: kind === 'MOVE_PAYMENT' && toLoan ? Number(toClient) : null, toTypeCode: kind === 'MOVE_PAYMENT' ? toLoan?.typeCode ?? null : null,
    toRefNo: kind === 'MOVE_PAYMENT' ? toLoan?.refNo ?? null : null, toStatus: kind === 'RECLASSIFY' ? toStatus : null,
    amount: kind === 'RECLASSIFY' ? null : Number(amount) || null, authority: kind === 'WRITE_OFF' ? authority : null, reason,
  } : null
  // the lines and what stops it, worked out by the server as the person types
  const [debounced, setDebounced] = useState(req)
  const reqText = JSON.stringify(req)
  useEffect(() => { const t = setTimeout(() => setDebounced(req), 300); return () => clearTimeout(t) }, [reqText]) // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useQuery({ queryKey: ['loan-adjustment-preview', debounced], queryFn: () => previewLoanAdjustment(debounced!), enabled: debounced !== null, retry: false, placeholderData: keepPreviousData })
  const ready = !!preview.data?.ready && JSON.stringify(debounced) === reqText

  const save = useMutation({ meta: { done: 'Loan adjustment saved as a draft. Send it for review when it is right.' },
    mutationFn: () => createLoanAdjustment(req!), onSuccess: (a) => onSaved(a.id), onError: notifyError })

  const writeOff = kind === 'WRITE_OFF'
  return (
    <Panel>
      <Box component="form" id="loan-adjustment-entry" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate() }}
        sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 3, rowGap: 1.5, maxWidth: 940 }}>
        <TextField select size="small" label="What to do" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} sx={{ gridColumn: '1 / -1' }}
          helperText={KINDS.find((k) => k.value === kind)?.note}>
          {KINDS.map((k) => <MenuItem key={k.value} value={k.value}>{k.label}</MenuItem>)}
        </TextField>
        <LoanChooser label={kind === 'MOVE_PAYMENT' ? 'Credited wrongly' : 'Loan'} branchCode={branchCode} client={client} onClient={setClient} loanKey={loanKey}
          onLoan={(k, l) => { setLoanKey(k); setLoan(l); if (writeOff && l) setAmount(String(l.outstanding)) }} />
        {(kind === 'REALLOCATE' || kind === 'MOVE_PAYMENT') && (
          <TextField select size="small" label="Credited to" value={from} onChange={(e) => setFrom(e.target.value as LoanPart)}
            helperText={loan ? `Paid so far: principal ${money(loan.released - loan.outstanding)}, interest ${money(loan.interestPaid)}, penalty ${money(loan.penaltyPaid)}` : ' '}>
            {PARTS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
        )}
        {kind === 'MOVE_PAYMENT' && (
          <LoanChooser label="Belongs to" branchCode={branchCode} client={toClient} onClient={setToClient} loanKey={toKey} onLoan={(k, l) => { setToKey(k); setToLoan(l) }} />
        )}
        {(kind === 'REALLOCATE' || kind === 'MOVE_PAYMENT') && (
          <TextField select size="small" label="Belongs to part" value={to} onChange={(e) => setTo(e.target.value as LoanPart)} helperText=" ">
            {PARTS.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
        )}
        {kind === 'RECLASSIFY' && (
          <TextField select size="small" label="Move the loan to" value={toStatus} onChange={(e) => setToStatus(Number(e.target.value))}
            helperText={loan ? `Now ${loan.statusWords}; the ${money(loan.outstanding)} principal moves to that status’s receivable account` : ' '}>
            {STATUSES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
          </TextField>
        )}
        {kind !== 'RECLASSIFY' && <MoneyField size="small" label="Amount" value={amount} onValueChange={setAmount} helperText=" " />}
        {writeOff && <TextField size="small" label="Board resolution or authority" value={authority} onChange={(e) => setAuthority(e.target.value)} placeholder="e.g. BR 2026-14" helperText=" " />}
        <TextField multiline minRows={2} size="small" label="Why" value={reason} onChange={(e) => setReason(e.target.value)} sx={{ gridColumn: '1 / -1' }}
          placeholder="e.g. OR 10234 of 3 December was split as interest; it was principal" slotProps={{ htmlInput: { maxLength: 500 } }} />
      </Box>

      <Box sx={{ mt: 2 }}>
        <Typography variant="overline" color="text.secondary">What it will post</Typography>
        {!req && <Typography variant="body2" color="text.secondary">Choose the member’s loan to see the lines.</Typography>}
        {req && <Lines lines={preview.data?.lines ?? []} q={{ isLoading: preview.isLoading, isError: false, error: null }} />}
        {req && preview.data && preview.data.problems.length > 0 && (
          <Alert severity="warning" sx={{ mt: 1 }}>{preview.data.problems.map((p) => <div key={p}>{p}</div>)}</Alert>
        )}
        {preview.error && <Alert severity="error" sx={{ mt: 1 }}>{(preview.error as Error).message}</Alert>}
      </Box>
      <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: 'flex-end' }}>
        <Button type="submit" form="loan-adjustment-entry" variant="contained" startIcon={<FiSave />} disabled={!ready || save.isPending}>Save loan adjustment</Button>
      </Stack>
    </Panel>
  )
}

function AdjustmentView({ id, onClose, onOpen }: { id: number; onClose: () => void; onOpen: (id: number) => void }) {
  const me = useMe()
  const qc = useQueryClient()
  const detail = useQuery({ queryKey: ['loan-adjustment', id], queryFn: () => getLoanAdjustment(id) })
  const [asking, setAsking] = useState<'cancel' | 'reverse' | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['loan-adjustment', id] }); void qc.invalidateQueries({ queryKey: ['loan-adjustments'] }) }
  const step = useMutation({ mutationFn: (s: 'submit' | 'approve' | 'post') => loanAdjustmentStep(id, s), onSuccess: refresh, onError: notifyError,
    meta: { done: (_: unknown, s: unknown) => (s === 'submit' ? 'Sent for review.' : s === 'approve' ? 'Approved. A third person posts it.' : 'Posted to the loan and the general ledger.') } })
  const ask = useMutation({
    mutationFn: (reason: string) => (asking === 'cancel' ? cancelLoanAdjustment(id, reason) : reverseLoanAdjustment(id, reason)),
    onSuccess: (a) => { setAsking(null); refresh(); if (a.id !== id) onOpen(a.id) },
  })
  const d = detail.data
  if (detail.error) return <Alert severity="error">{(detail.error as Error).message}</Alert>
  if (!d) return <Typography color="text.secondary">Opening the loan adjustment…</Typography>
  const a = d.summary
  const mine = a.createdBy.toLowerCase() === me.username.toLowerCase()
  const total = d.lines.reduce((s, l) => s + l.debit, 0)
  return (
    <Box>
      <Toolbar>
        <ToolButton icon={<FiX />} label="Close" hint="Back to a new loan adjustment" onClick={onClose} />
      </Toolbar>
      <Stack direction="row" spacing={3} sx={{ my: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <ReadOnly label="Control No." value={a.reference} />
        <EntryStepStatus status={a.status} />
        <Chip size="small" variant="outlined" label={a.kindWords} />
        <ReadOnly label="Loan" value={`${a.clientId} ${a.clientName ?? ''} · ${a.loanType ?? 'Loan'} #${a.refNo}`} />
        <ReadOnly label="Made by" value={a.createdBy} />
        {a.approvedBy && <ReadOnly label="Approved by" value={a.approvedBy} />}
        {a.postedBy && <ReadOnly label="Posted by" value={a.postedBy} />}
        {a.documentNo && <ReadOnly label="Journal" value={a.documentNo} />}
        {a.authority && <ReadOnly label="Authority" value={a.authority} />}
      </Stack>
      <Typography variant="body2" sx={{ mb: 1 }}>{a.reason}</Typography>
      {d.cancelReason && <Alert severity="info" sx={{ mb: 1 }}>Cancelled: {d.cancelReason}</Alert>}
      <Lines lines={d.lines} />
      {d.problems.length > 0 && <Alert severity="warning" sx={{ mt: 1 }}>{d.problems.map((p) => <div key={p}>{p}</div>)}</Alert>}
      <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {a.status === 'DRAFT' && (mine || me.admin) && <Button startIcon={<FiSend />} variant="contained" disabled={step.isPending} onClick={() => step.mutate('submit')}>Send for review</Button>}
        {a.status === 'FOR_REVIEW' && !mine && <Button startIcon={<FiCheck />} variant="contained" disabled={step.isPending} onClick={() => step.mutate('approve')}>Approve</Button>}
        {a.status === 'APPROVED' && !mine && a.approvedBy?.toLowerCase() !== me.username.toLowerCase() && (
          <ConfirmButton variant="contained" title="Post the loan adjustment?" confirmLabel="Post" disabled={step.isPending} onConfirm={() => step.mutate('post')}
            message={<>It writes <b>{money(total)}</b> to the loan of {a.clientName ?? `member ${a.clientId}`} and to the general ledger, dated today’s business date. A posted adjustment cannot be edited; a mistake is corrected with a reversal.</>}>Post</ConfirmButton>
        )}
        {['DRAFT', 'FOR_REVIEW', 'APPROVED'].includes(a.status) && (mine || me.admin) && <Button startIcon={<FiX />} onClick={() => setAsking('cancel')}>Cancel…</Button>}
        {a.status === 'POSTED' && a.kind !== 'REVERSAL' && !a.reversed && <Button startIcon={<FiRotateCcw />} onClick={() => setAsking('reverse')}>Reverse…</Button>}
      </Stack>
      <ReasonDialog open={asking !== null} title={asking === 'cancel' ? 'Cancel the loan adjustment?' : 'Reverse the loan adjustment?'}
        intro={asking === 'cancel' ? 'Nothing was posted, so nothing changes in the ledger.' : 'A new adjustment with the lines swapped is made as a draft; it goes through review, approval and posting like this one.'}
        confirm={asking === 'cancel' ? 'Cancel it' : 'Make the reversal'} danger={asking === 'cancel'} busy={ask.isPending} error={ask.error ? (ask.error as Error).message : null}
        onCancel={() => { setAsking(null); ask.reset() }} onConfirm={(r) => ask.mutate(r)} />
      <Panel>
        <Typography variant="subtitle2" component="p" sx={{ mb: 1 }}>Supporting documents</Typography>
        <DocumentsPanel entityType="LOAN_ADJUSTMENT" entityId={a.reference} />
      </Panel>
    </Box>
  )
}

/**
 * Loan adjustments (Back Office > Loan Adjustment): the one way to correct a loan after it is posted. The person chooses what to do, the loan and why; the
 * server builds the lines, so the loan and the general ledger move together. Made, approved and posted by three different people; a write-off is approved by
 * an administrator. A posted one is reversed, never edited.
 */
export default function LoanAdjustmentsTab({ branchCode }: { branchCode: number }) {
  const [openId, setOpenId] = useState<number | null>(null)
  const [formKey, setFormKey] = useState(0)
  const list = useQuery({ queryKey: ['loan-adjustments', branchCode], queryFn: () => listLoanAdjustments(branchCode), enabled: branchCode > 0 })
  const rows: LoanAdjustment[] = list.data ?? []
  return (
    <Box>
      {openId === null
        ? <NewAdjustment key={formKey} branchCode={branchCode} onSaved={(id) => { setFormKey((k) => k + 1); void list.refetch(); setOpenId(id) }} />
        : <AdjustmentView id={openId} onClose={() => setOpenId(null)} onOpen={setOpenId} />}
      <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: 'block', mt: 3 }}>Recent loan adjustments</Typography>
      <Table size="small" aria-label="Loan adjustments">
        <TableHead>
          <TableRow>
            <TableCell>Control No.</TableCell><TableCell>What</TableCell><TableCell>Loan</TableCell><TableCell align="right">Amount</TableCell>
            <TableCell>Status</TableCell><TableCell>Made by</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          <LoadingRow q={list} what="the loan adjustments" />
          {list.isSuccess && rows.length === 0 && <TableRow><TableCell colSpan={6}><Typography variant="body2" color="text.secondary">No loan adjustments yet.</Typography></TableCell></TableRow>}
          {rows.map((a) => (
            <TableRow key={a.id} hover tabIndex={0} selected={a.id === openId} aria-label={`Open ${a.reference}`} sx={{ cursor: 'pointer' }}
              onClick={() => setOpenId(a.id)} onKeyDown={(k) => { if (k.key === 'Enter') { k.preventDefault(); setOpenId(a.id) } }}>
              <TableCell>{a.reference}</TableCell>
              <TableCell>{a.kindWords}</TableCell>
              <TableCell>{a.clientId} {a.clientName ?? ''} · {a.loanType ?? 'Loan'} #{a.refNo}</TableCell>
              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{a.amount != null ? money(a.amount) : ''}</TableCell>
              <TableCell><EntryStepStatus status={a.status} /></TableCell>
              <TableCell>{a.createdBy}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  )
}

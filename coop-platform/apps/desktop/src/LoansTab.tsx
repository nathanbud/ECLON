import { alpha, Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Switch, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography } from '@mui/material'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { DetailPanel } from './profile/fields'
import { fmtDate } from './profile/format'
import TransactionDialog, { txRowProps, type TxKey } from './TransactionDialog'
import PrintInvoice from './ServiceInvoice'
import LoanProfileDialog from './LoanProfileDialog'
import { askFoOverride, checkLoanPayment, getLoanDetail, getLoans, postLoanPayment, type LoanItem, type LoanPaymentBreakdown, type LoanPaymentReceipt, type LoanScheduleRow } from './api'
import ChequeFields, { chequeSum, chequesToApi, type ChequeRow } from './ChequeFields'
import MoneyField from './MoneyField'
import { moneyOr, tabular } from './ui/format'
import { useRequestKey } from './ui/requestKey'
import { notifyError } from './ui/notices'
import { Loading } from './ui/Loading'
import { Hinted } from './appleUi'
import { LIGHT } from './glass'
import { SURFACE_RADIUS } from './theme'

const money = (n: number | null | undefined) => moneyOr(n, '—')
const num = tabular

const stateLabel: Record<LoanScheduleRow['state'], string> = { PAID: 'Paid', PARTIAL: 'Part paid', PAST_DUE: 'Past due', UPCOMING: 'Upcoming' }
const stateColor: Record<LoanScheduleRow['state'], 'success' | 'warning' | 'error' | 'default'> = { PAID: 'success', PARTIAL: 'warning', PAST_DUE: 'error', UPCOMING: 'default' }

/** A member's loans: what is owed, what is late, and the schedule and ledger behind each. New applications are made only from the Loan Application tile. */
export default function LoansTab({ branchCode, clientId }: { branchCode: number; clientId: number; teller?: boolean }) {
  const [paid, setPaid] = useState(false)
  const [open, setOpen] = useState<LoanItem | null>(null)
  const [profile, setProfile] = useState<LoanItem | null>(null)
  const { data, error, isLoading } = useQuery({ queryKey: ['member-loans', branchCode, clientId, paid], queryFn: () => getLoans(branchCode, clientId, paid), staleTime: 60_000 })
  if (error) return <Alert severity="error">{(error as Error).message}</Alert>
  if (isLoading) return <Loading what="the loans" />
  const isOpen = (l: LoanItem) => open?.typeCode === l.typeCode && open.refNo === l.refNo
  const toggle = (l: LoanItem) => setOpen(isOpen(l) ? null : l)
  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
        {data && (
          <>
            <Figure label="Outstanding principal" value={money(data.totalOutstanding)} />
            <Figure label="Past due" value={data.totalPastDue > 0 ? money(data.totalPastDue) : 'None'} tone={data.totalPastDue > 0 ? 'error' : undefined} />
            <Figure label={paid ? 'Loans' : 'Loans with a balance'} value={String(data.loans.length)} />
          </>
        )}
        <FormControlLabel sx={{ ml: 'auto', alignSelf: 'center' }} control={<Switch size="small" checked={paid} onChange={(e) => setPaid(e.target.checked)} />} label="Show paid loans" />
      </Box>
      {data && data.loans.length === 0 && <Typography color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>{paid ? 'This member has no loans.' : 'This member has no loans with a balance.'}</Typography>}
      {data && data.loans.length > 0 && (
        <Box component="ul" aria-label="Loans" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 0.75 }}>
          {data.loans.map((l) => <LoanCard key={`${l.typeCode}-${l.refNo}`} l={l} selected={isOpen(l)} onOpen={() => toggle(l)} />)}
        </Box>
      )}
      {open && <LoanDetail key={`${open.typeCode}-${open.refNo}`} branchCode={branchCode} clientId={clientId} loan={open} onClose={() => setOpen(null)} onProfile={() => setProfile(open)} />}
      {profile && <LoanProfileDialog branchCode={branchCode} clientId={clientId} typeCode={profile.typeCode} refNo={profile.refNo} onClose={() => setProfile(null)} />}
    </>
  )
}

export function LoanPaymentDialog({ clientId, loan, initialAmount = '', initialExplanation = '', onClose }: { clientId: number; loan: LoanItem; initialAmount?: string; initialExplanation?: string; onClose: () => void }) {
  const requestKey = useRequestKey() // one key for this posting: a second press, a retry or a confirm does not post twice
  const qc = useQueryClient()
  const [amount, setAmount] = useState(initialAmount)
  const [receiptNo, setReceiptNo] = useState('')
  const [explanation, setExplanation] = useState(initialExplanation)
  const [check, setCheck] = useState<LoanPaymentBreakdown | null>(null)
  const [receipt, setReceipt] = useState<LoanPaymentReceipt | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [askConfirm, setAskConfirm] = useState(false)
  // empty = take the suggested penalty; a typed figure that differs needs a supervisor
  const [penaltyText, setPenaltyText] = useState('')
  const [cheques, setCheques] = useState<ChequeRow[]>([])
  const value = Number(amount)
  const valid = amount.trim() !== '' && Number.isFinite(value) && value > 0
  const penaltyTyped = penaltyText.trim() !== '' && Number.isFinite(Number(penaltyText)) ? Number(penaltyText) : undefined
  const body = { clientId, typeCode: loan.typeCode, refNo: loan.refNo, amount: value, explanation, receiptNo, penalty: penaltyTyped, cheques: chequesToApi(cheques) }
  const chequesTotal = chequeSum(cheques)

  // the server works the split out (penalty, then interest on the days since interest was last paid, then principal); look again as the amount or penalty changes, and while a supervisor decides
  const waiting = check?.approval?.status === 'PENDING'
  useEffect(() => {
    if (!valid || receipt) { setCheck(null); return }
    let live = true
    const run = () => { checkLoanPayment(body).then((c) => { if (live) setCheck(c) }).catch((e: Error) => { if (live) setError(e.message) }) }
    const t = setTimeout(run, 400)
    const poll = waiting ? setInterval(run, 4000) : undefined
    return () => { live = false; clearTimeout(t); if (poll) clearInterval(poll) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valid, value, penaltyTyped, waiting, receipt, chequesTotal])

  const ask = async () => {
    const a = check?.approval
    if (!a) return
    setBusy(true); setError(null)
    try {
      await askFoOverride({ draftId: null, kind: a.kind, description: a.description, amount: a.amount, limitAmount: null })
      setCheck(await checkLoanPayment(body))
    } catch (e) { notifyError(e) } finally { setBusy(false) }
  }

  const submit = async (confirmDuplicate: boolean) => {
    setBusy(true); setError(null)
    try {
      setReceipt(await postLoanPayment({ ...body, confirmDuplicate }, requestKey))
      qc.invalidateQueries({ queryKey: ['member-loans'] })
      qc.invalidateQueries({ queryKey: ['member-loan'] })
    } catch (e) {
      const msg = (e as Error).message
      // a possible duplicate asks here (Post anyway); any other refusal pops up
      const duplicate = msg.includes('confirm it')
      setAskConfirm(duplicate)
      if (duplicate) setError(msg); else notifyError(msg)
    } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{receipt ? 'Payment posted' : 'Take a loan payment'}</DialogTitle>
      <DialogContent>
        {!receipt && (
          <Box sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
            <Box sx={{ fontSize: 13 }}>{loan.type ?? `Type ${loan.typeCode}`} #{loan.refNo} · owes {money(loan.outstanding)} · {loan.interestRate?.toFixed(2)}% a year</Box>
            <MoneyField label="Amount" autoFocus value={amount} onValueChange={(v) => { setAmount(v); setAskConfirm(false); setError(null) }} slotProps={{ htmlInput: { min: 0, step: '0.01' } }} />
            <ChequeFields rows={cheques} onChange={(r) => { setCheques(r); setAskConfirm(false); setError(null) }} total={value > 0 ? value : 0} />
            {check && (
              <Table size="small" aria-label="How the payment is split">
                <TableBody>
                  <TableRow><TableCell>Interest due ({check.days} days since {fmtDate(check.interestFrom)})</TableCell><TableCell align="right" sx={num}>{money(check.interestDue)}</TableCell></TableRow>
                  <TableRow><TableCell>Goes to penalty</TableCell><TableCell align="right" sx={num}>{money(check.penalty)}</TableCell></TableRow>
                  <TableRow><TableCell>Goes to interest</TableCell><TableCell align="right" sx={num}>{money(check.interest)}</TableCell></TableRow>
                  <TableRow><TableCell>Goes to principal</TableCell><TableCell align="right" sx={num}>{money(check.principal)}</TableCell></TableRow>
                  <TableRow><TableCell sx={{ fontWeight: 700 }}>Principal left</TableCell><TableCell align="right" sx={{ fontWeight: 700, ...num }}>{money(check.balanceAfter)}</TableCell></TableRow>
                  <TableRow><TableCell>To pay it off today</TableCell><TableCell align="right" sx={num}>{money(check.payoff)}</TableCell></TableRow>
                </TableBody>
              </Table>
            )}
            {check && (check.daysPastDue > 0 || check.penalty > 0) && (
              <TextField label="Penalty" type="number" value={penaltyText} onChange={(e) => { setPenaltyText(e.target.value); setAskConfirm(false); setError(null) }}
                slotProps={{ htmlInput: { min: 0, step: '0.01' } }}
                placeholder={check.suggestedPenalty == null ? '0.00' : check.suggestedPenalty.toFixed(2)}
                helperText={check.suggestedPenalty == null
                  ? 'No suggestion for this type of penalty: type the penalty. Any amount needs a supervisor.'
                  : `Suggested ${money(check.suggestedPenalty)} (${check.daysPastDue} days late, grace ${check.graceDays}). It matches the old system in simple cases only; a different figure needs a supervisor.`} />
            )}
            {check?.approval && (
              <Alert severity={check.approval.status === 'APPROVED' ? 'success' : check.approval.status === 'REJECTED' ? 'error' : 'warning'}>
                A supervisor has to allow this: {check.approval.title}.{' '}
                <strong>{check.approval.status === 'APPROVED' ? 'Allowed.' : check.approval.status === 'PENDING' ? 'Waiting for a supervisor...' : check.approval.status === 'REJECTED' ? 'Refused. You can ask again.' : 'Not asked yet.'}</strong>
              </Alert>
            )}
            {check && check.problems.map((p) => <Alert key={p} severity="error">{p}</Alert>)}
            <Hinted tip="Up to 8 letters or digits. Left empty, the system numbers it."><TextField label="Receipt number (optional)" value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} /></Hinted>
            <TextField label="Explanation (optional)" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="LOAN PAYMENT" />
            <Box sx={{ fontSize: 12 }}>Cash goes into your own drawer and is posted to the ledger at once.</Box>
          </Box>
        )}
        {receipt && (
          <Box sx={{ display: 'grid', gap: 0.5, pt: 1, fontSize: 13 }}>
            <Box>Receipt <strong>{receipt.documentNo}</strong> (control {receipt.controlNo}) dated {fmtDate(receipt.date)}</Box>
            <Box>{receipt.clientName}</Box>
            <Box>{receipt.loan}</Box>
            <Box>Received <strong>{money(receipt.amount)}</strong>: {receipt.penalty > 0 ? `penalty ${money(receipt.penalty)}, ` : ''}interest {money(receipt.interest)}, principal {money(receipt.principal)}</Box>
            <Box>Principal left <strong>{money(receipt.balanceAfter)}</strong></Box>
            <Box>By {receipt.cashier}</Box>
          </Box>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        {receipt ? (
          <>
            <PrintInvoice documentNo={receipt.documentNo} controlNo={receipt.controlNo} date={fmtDate(receipt.date) ?? receipt.date} member={receipt.clientName} cashier={receipt.cashier}
              lines={[{ label: 'Loan', value: receipt.loan }, { label: 'Payment received', value: money(receipt.amount), bold: true },
                ...(receipt.penalty > 0 ? [{ label: 'Penalty', value: money(receipt.penalty) }] : []), { label: 'Interest', value: money(receipt.interest) }, { label: 'Principal', value: money(receipt.principal) },
                { label: 'Principal left', value: money(receipt.balanceAfter) }]} />
            <Button onClick={onClose}>Close</Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            {askConfirm
              ? <Button variant="contained" color="warning" disabled={busy} onClick={() => submit(true)}>Post anyway</Button>
              : check?.approval && (check.approval.status === 'NONE' || check.approval.status === 'REJECTED') && check.problems.length === 0
                ? <Button variant="contained" disabled={busy} onClick={ask}>Ask a supervisor</Button>
                : <Button variant="contained" disabled={busy || !valid || !check || !check.ready} onClick={() => submit(false)}>Post payment</Button>}
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}

/** One summary figure above the list: a small label and the amount. */
function Figure({ label, value, tone }: { label: string; value: string; tone?: 'error' }) {
  return (
    <Box sx={(t) => ({
      px: 1.5, py: 1, minWidth: 150, borderRadius: `${SURFACE_RADIUS}px`, border: 1,
      borderColor: tone ? alpha(t.palette[tone].main, 0.4) : 'divider', bgcolor: tone ? alpha(t.palette[tone].main, 0.06) : 'transparent',
    })}>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ fontWeight: 600 }}>{label}</Typography>
      <Typography variant="h6" component="p" color={tone ? `${tone}.main` : 'text.primary'} sx={num}>{value}</Typography>
    </Box>
  )
}

/**
 * One loan as a full-width card: its name and terms, how much of the principal is repaid, what is owed and what falls due next. The whole card opens the loan's
 * detail (click, Enter or Space); the Loan profile is opened from there.
 */
function LoanCard({ l, selected, onOpen }: { l: LoanItem; selected: boolean; onOpen: () => void }) {
  const name = l.type ?? `Type ${l.typeCode}`
  const repaid = l.amount > 0 ? Math.min(100, Math.max(0, ((l.amount - l.outstanding) / l.amount) * 100)) : 0
  const late = l.pastDuePrincipal > 0
  const terms = [`${l.terms} ${l.termUnit?.toLowerCase() ?? ''}`.trim(), l.paymentMode?.toLowerCase(), l.interestRate == null ? null : `${l.interestRate.toFixed(2)}%`].filter(Boolean).join(' · ')
  return (
    <Box component="li">
    <Box role="button" tabIndex={0} aria-label={`Open ${name} #${l.refNo}`} aria-pressed={selected}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
      sx={(t) => ({
        display: 'grid', alignItems: 'center', columnGap: 2, rowGap: 1, px: 1.5, py: 1.25, cursor: 'pointer',
        gridTemplateColumns: { xs: '1fr', md: 'minmax(220px, 1.5fr) minmax(170px, 1fr) minmax(130px, auto) minmax(140px, auto)' },
        borderRadius: `${SURFACE_RADIUS}px`, border: 1,
        borderColor: selected ? 'primary.main' : late ? alpha(t.palette.error.main, 0.4) : 'divider',
        bgcolor: selected ? alpha(t.palette.primary.main, 0.08) : t.palette.mode === 'dark' ? 'rgba(255,255,255,0.03)' : LIGHT.paper,
        transition: 'border-color 120ms, background-color 120ms',
        '&:hover': { borderColor: selected ? 'primary.main' : 'text.disabled' },
        '&:focus-visible': { outline: `3px solid ${alpha(t.palette.primary.main, 0.5)}`, outlineOffset: 1 },
      })}>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Typography variant="subtitle2" component="p">{name}</Typography>
          <Typography variant="body2" component="span" color="text.secondary" sx={num}>#{l.refNo}</Typography>
          <Chip size="small" label={l.statusName} color={l.status === 11 ? 'success' : l.status === 12 || l.status === 13 ? 'error' : 'default'} variant="outlined" />
          {l.restructured && <Chip size="small" label="Restructured" variant="outlined" />}
        </Box>
        <Typography variant="body2" color="text.secondary">Released {fmtDate(l.date) ?? '—'}{terms && ` · ${terms}`}</Typography>
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <LinearProgress variant="determinate" value={repaid} color={late ? 'error' : 'success'} aria-label={`${name} #${l.refNo} repaid`}
          sx={{ height: 6, borderRadius: 3, bgcolor: 'action.hover' }} />
        <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 0.5, ...num }}>{money(l.amount - l.outstanding)} of {money(l.amount)} repaid</Typography>
      </Box>
      <Box sx={{ textAlign: { md: 'right' } }}>
        <Typography variant="caption" component="p" color="text.secondary">Outstanding</Typography>
        <Typography variant="subtitle2" component="p" sx={num}>{money(l.outstanding)}</Typography>
        {late && <Typography variant="caption" component="p" color="error" sx={num}>{money(l.pastDuePrincipal)} past due · {l.daysPastDue} d</Typography>}
      </Box>
      <Box sx={{ textAlign: { md: 'right' } }}>
        <Typography variant="caption" component="p" color="text.secondary">Next due</Typography>
        {l.nextDueDate
          ? <><Typography variant="subtitle2" component="p">{fmtDate(l.nextDueDate)}</Typography><Typography variant="caption" component="p" color="text.secondary" sx={num}>{money((l.nextDuePrincipal ?? 0) + (l.nextDueInterest ?? 0))}</Typography></>
          : <Typography variant="subtitle2" component="p" color="text.secondary">—</Typography>}
      </Box>
    </Box>
    </Box>
  )
}

function LoanDetail({ branchCode, clientId, loan, onClose, onProfile }: { branchCode: number; clientId: number; loan: LoanItem; onClose: () => void; onProfile: () => void }) {
  const [tab, setTab] = useState(0)
  const [tx, setTx] = useState<TxKey | null>(null)
  const { data, error } = useQuery({ queryKey: ['member-loan', branchCode, clientId, loan.typeCode, loan.refNo], queryFn: () => getLoanDetail(branchCode, clientId, loan.typeCode, loan.refNo) })
  const l = data?.loan ?? loan
  const facts: [string, string][] = [
    ['Released', fmtDate(l.date) ?? '—'], ['First due', fmtDate(l.firstDue) ?? '—'], ['Matures', fmtDate(l.maturity) ?? '—'], ['Interest', `${l.interestRate == null ? '—' : l.interestRate.toFixed(2)}% · ${l.amortization ?? '—'}`],
    ['Purpose', l.purpose ?? '—'], ['Collateral', l.collateral ? `${l.collateral}${l.collateralAmount ? ` · ${money(l.collateralAmount)}` : ''}` : '—'],
    ['Principal paid', money(l.principalPaid)], ['Interest paid', money(l.interestPaid)], ['Last payment', fmtDate(l.lastPayment) ?? '—'], ['Renewals', String(l.renewals)],
  ]
  return (
    <DetailPanel title={`${l.type ?? `Type ${l.typeCode}`} #${l.refNo} · ${l.statusName} · ${money(l.amount)} · owes ${money(l.outstanding)}`} onClose={onClose}>
        {error && <Alert severity="error">{(error as Error).message}</Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '4px 16px', mb: 1.5, fontSize: 13 }}>
          {facts.map(([k, v]) => <Box key={k}><Typography variant="body2" component="span" color="text.secondary">{k}: </Typography>{v}</Box>)}
        </Box>
        {l.pastDuePrincipal > 0 && <Alert severity="warning" sx={{ mb: 1 }}>Principal past due {money(l.pastDuePrincipal)}; the oldest unpaid instalment is {l.daysPastDue} days late.</Alert>}
        {data && data.coMakers.length > 0 && <Box sx={{ fontSize: 13, mb: 1 }}>Co-makers: {data.coMakers.map((c) => c.name ?? `client ${c.clientId}`).join('; ')}</Box>}
        {data?.remarks && <Box sx={{ fontSize: 13, mb: 1 }}>Remarks: {data.remarks}</Box>}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ flex: 1 }}><Tab label="Schedule" /><Tab label="Ledger" /></Tabs>
          <Button size="small" variant="outlined" onClick={onProfile}>Loan profile</Button>
        </Box>
        {data && tab === 0 && (
          <Table size="small" aria-label="Repayment schedule">
            <TableHead><TableRow><TableCell>Due</TableCell><TableCell align="right">Principal</TableCell><TableCell align="right">Interest</TableCell><TableCell align="right">Balance after</TableCell><TableCell>Status</TableCell></TableRow></TableHead>
            <TableBody>
              {data.schedule.map((r) => (
                <TableRow key={r.dueDate}>
                  <TableCell>{fmtDate(r.dueDate)}</TableCell>
                  <TableCell align="right" sx={num}>{money(r.principalDue)}</TableCell><TableCell align="right" sx={num}>{money(r.interestDue)}</TableCell><TableCell align="right" sx={num}>{money(r.principalBalance)}</TableCell>
                  <TableCell>
                    <Chip size="small" label={stateLabel[r.state]} color={stateColor[r.state]} variant={r.state === 'UPCOMING' ? 'outlined' : 'filled'} />
                    {r.state === 'PARTIAL' || (r.state === 'PAST_DUE' && r.principalPaid > 0) ? ` ${money(r.principalPaid)} paid` : ''}
                  </TableCell>
                </TableRow>
              ))}
              {data.schedule.length === 0 && <TableRow><TableCell colSpan={5}>There is no repayment schedule for this loan.</TableCell></TableRow>}
            </TableBody>
          </Table>
        )}
        {data && tab === 1 && (
          <>
            {data.entriesTruncated && <Alert severity="warning" sx={{ mb: 1 }}>Only the first 1,000 entries are shown.</Alert>}
            <Table size="small" aria-label="Loan ledger">
              <TableHead>
                <TableRow><TableCell>Date</TableCell><TableCell>Entry</TableCell><TableCell>TR</TableCell><TableCell>Document</TableCell><TableCell>Cheque</TableCell><TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell><TableCell align="right">Principal balance</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {data.entries.map((e, i) => (
                  <TableRow key={`${e.documentNo}-${e.event}-${i}`} {...txRowProps({ date: e.date, transactionCode: e.transactionCode, controlNo: e.controlNo }, setTx)}>
                    <TableCell>{fmtDate(e.date)}</TableCell><TableCell>{e.eventName ?? `Event ${e.event}`}</TableCell><TableCell>{e.transaction ?? `Type ${e.transactionCode}`}</TableCell><TableCell>{e.documentNo ?? '—'}</TableCell>
                    <TableCell>{e.chequeNo ? `${e.chequeNo} · ${e.chequeCleared ? (e.clearedOn ? `cleared ${fmtDate(e.clearedOn)}` : 'cleared') : 'not cleared'}` : ''}</TableCell>
                    <TableCell align="right" sx={num}>{e.debit ? money(e.debit) : ''}</TableCell><TableCell align="right" sx={num}>{e.credit ? money(e.credit) : ''}</TableCell>
                    <TableCell align="right" sx={num}>{e.principalBalance == null ? '' : money(e.principalBalance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      {tx && <TransactionDialog id={{ branchCode, clientId }} tx={tx} onClose={() => setTx(null)} />}
    </DetailPanel>
  )
}

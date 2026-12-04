import {
  alpha, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Radio, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { getLoans, getMember, type LoanDetail, type LoanItem, type LoanLedgerEntry, type LoanScheduleRow, type Member } from '../api'
import { useBranding } from '../BrandBlock'
import { openLoanWindow } from '../detachedWindow'
import { WorksheetActions } from '../LoanProfileDialog'
import { fmtDate } from '../profile/format'
import PrintInvoice from '../ServiceInvoice'
import { useMe } from '../session'
import TransactionDialog, { txKeyOf, type TxKey } from '../TransactionDialog'
import { Segmented } from '../appleUi'
import { moneyOr, tabular } from '../ui/format'
import { LoadingRow } from '../ui/Loading'
import { PrintButton, PrintSheet, sheetCell, sheetNum } from '../ui/PrintSheet'
import { LOAN_TOOLS, loanToolFor, TOOLS_TAB_KEYS, type LoanToolId } from './tools'

const money = (n: number | null | undefined) => moneyOr(n, '—')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const daysBetween = (from: string, to: string) => Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86_400_000)
const loanName = (l: LoanItem) => `${l.type ?? `Type ${l.typeCode}`} #${l.refNo}`
export const memberName = (m: Member | undefined) => (m ? m.accountName || [m.firstName, m.middleName, m.lastName, m.suffix].filter(Boolean).join(' ') : '')
export const memberAddress = (m: Member | undefined) => (m ? [m.houseNo, m.subdivision, m.street, m.barangay, m.city, m.province].filter(Boolean).join(', ') : '')

/** What the tools work on: the loan, its detail once loaded, and a way to show the loan's Schedule (0), Ledger (1) or Tools (2) tab. */
export interface LoanToolsContext { branchCode: number; clientId: number; loan: LoanItem; detail: LoanDetail | undefined; showTab: (t: 0 | 1 | 2) => void }

/**
 * The loan's tools and their keys: returns `run` (for the Tools tab's list) and the dialog of the tool that is open. The keys work while the loan is on
 * screen and no dialog is open.
 */
export function useLoanTools(ctx: LoanToolsContext) {
  const [open, setOpen] = useState<LoanToolId | null>(null)
  const ref = useRef(ctx)
  ref.current = ctx
  const run = (id: LoanToolId) => {
    if (ref.current.loan.refNo <= 0) return // the loan has not loaded yet
    if (id === 'schedule') ref.current.showTab(0)
    else if (id === 'ledger') ref.current.showTab(1)
    else setOpen(id)
  }
  const runRef = useRef(run)
  runRef.current = run
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const id = loanToolFor(e)
      if (!id || document.querySelector('.MuiDialog-root')) return
      e.preventDefault()
      if (id === 'tools') ref.current.showTab(2)
      else runRef.current(id)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  const dialog = open ? <ToolDialog id={open} ctx={ctx} onClose={() => setOpen(null)} /> : null
  return { run, dialog }
}

/** The Tools tab: each tool as a row with what it does and its key. */
export function LoanToolsList({ onRun }: { onRun: (id: LoanToolId) => void }) {
  return (
    <Box>
      <Box component="ul" aria-label="Loan tools" sx={{ listStyle: 'none', m: 0, p: 0.75, display: 'grid', gap: 0.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        {LOAN_TOOLS.map((t) => (
          <Box component="li" key={t.id}>
            <Box component="button" type="button" onClick={() => onRun(t.id)} aria-keyshortcuts={t.keys.replace('Shift+Alt', 'Alt+Shift')}
              sx={(th) => ({
                all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 1.5, px: 1.25, py: 1, borderRadius: 1,
                '&:hover': { bgcolor: th.palette.action.hover }, '&:focus-visible': { outline: `3px solid ${alpha(th.palette.primary.main, 0.5)}` },
              })}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" component="span" sx={{ display: 'block' }}>{t.label}</Typography>
                <Typography variant="body2" component="span" color="text.secondary" sx={{ display: 'block' }}>{t.note}</Typography>
              </Box>
              <Box component="kbd" sx={(th) => ({ flex: 'none', fontFamily: 'inherit', typography: 'caption', fontWeight: 600, color: 'text.secondary', px: 0.75, py: 0.25, borderRadius: 0.75, border: 1, borderColor: 'divider', bgcolor: th.palette.action.hover })}>{t.keys}</Box>
            </Box>
          </Box>
        ))}
      </Box>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ px: 2, pb: 1 }}>{TOOLS_TAB_KEYS} opens this tab; Alt+1 and Alt+2 open Schedule and Ledger.</Typography>
    </Box>
  )
}

function Shell({ title, onClose, children, actions, wide }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  return (
    <Dialog open onClose={onClose} maxWidth={wide ? 'md' : 'sm'} fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>{children}</DialogContent>
      <DialogActions>{actions}<Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  )
}

function ToolDialog({ id, ctx, onClose }: { id: LoanToolId; ctx: LoanToolsContext; onClose: () => void }) {
  const { branchCode: b, clientId: c, loan: l, detail: d } = ctx
  if (id === 'worksheet') return <Shell title="Interest and penalties worksheet" onClose={onClose}><Box sx={{ pt: 1 }}><WorksheetActions branchCode={b} clientId={c} typeCode={l.typeCode} refNo={l.refNo} /></Box></Shell>
  if (id === 'history') return <HistoryDialog ctx={ctx} onClose={onClose} />
  if (!d) return <Shell title="Loan tools" onClose={onClose}><Typography>The loan is still loading. Try again in a moment.</Typography></Shell>
  if (id === 'letters') return <LettersDialog ctx={ctx} d={d} onClose={onClose} />
  if (id === 'printSchedule') return <SchedulePrintDialog ctx={ctx} d={d} onClose={onClose} />
  if (id === 'payments') return <PaymentsDialog ctx={ctx} d={d} onClose={onClose} />
  if (id === 'report') return <ReportDialog ctx={ctx} d={d} onClose={onClose} />
  if (id === 'daysLate' || id === 'paymentsLate') return <DelaysDialog ctx={ctx} d={d} focus={id} onClose={onClose} />
  if (id === 'receipt') return <ReceiptDialog ctx={ctx} d={d} onClose={onClose} />
  return null
}

function useMember(b: number, c: number) {
  return useQuery({ queryKey: ['member-for-print', b, c], queryFn: () => getMember(b, c), staleTime: 5 * 60_000, retry: false })
}

/** The heading every printed page starts with: the cooperative, the page's title, the member and the loan. */
function SheetHead({ title, member, l, date }: { title: string; member: Member | undefined; l: LoanItem; date?: string }) {
  const coop = useBranding().name
  return (
    <Box sx={{ mb: 2 }}>
      <Typography sx={{ fontWeight: 700, textAlign: 'center', fontSize: '13pt' }}>{coop}</Typography>
      <Typography sx={{ fontWeight: 700, textAlign: 'center', letterSpacing: '0.06em', mb: 1.5 }}>{title.toUpperCase()}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 16px', fontSize: '10pt' }}>
        <span>Member: <b>{memberName(member) || `No. ${l.refNo}`}</b></span><span>Loan: <b>{loanName(l)}</b></span>
        <span>Released: {fmtDate(l.date) ?? '—'} · {money(l.amount)}</span><span>Term: {l.terms} {l.termUnit?.toLowerCase() ?? ''}, {l.interestRate == null ? '—' : `${l.interestRate.toFixed(2)}%`}</span>
        {date && <span>As of: {fmtDate(date)}</span>}
      </Box>
    </Box>
  )
}

// ---- Notices and letters (draft wording) ----

type LetterKind = 'notice' | 'demand' | 'comaker'
const LETTERS: { value: LetterKind; label: string }[] = [{ value: 'notice', label: 'Past-due notice' }, { value: 'demand', label: 'Demand letter' }, { value: 'comaker', label: 'Notice to co-maker' }]

function LettersDialog({ ctx, d, onClose }: { ctx: LoanToolsContext; d: LoanDetail; onClose: () => void }) {
  const { loan: l } = ctx
  const member = useMember(ctx.branchCode, ctx.clientId).data
  const coop = useBranding().name
  const [kind, setKind] = useState<LetterKind>('notice')
  const [date, setDate] = useState(today())
  const [coMaker, setCoMaker] = useState(0)
  const late = d.schedule.filter((r) => r.state === 'PAST_DUE')
  const pastDue = l.pastDuePrincipal > 0
  const cm = d.coMakers[coMaker]
  const why = !pastDue ? 'This loan has nothing past due, so there is nothing to give notice of.'
    : kind === 'comaker' && d.coMakers.length === 0 ? 'This loan has no co-makers.' : null
  const to = kind === 'comaker' ? { name: cm?.name ?? '', address: cm?.address ?? '' } : { name: memberName(member), address: memberAddress(member) }
  const oldest = late[0]?.dueDate
  const figures = <>{late.length} unpaid {late.length === 1 ? 'instalment' : 'instalments'} with {money(l.pastDuePrincipal)} in principal past due, the oldest due on {fmtDate(oldest) ?? '—'} and now {l.daysPastDue} days late</>
  const loanLine = <>your {l.type ?? 'loan'} (loan no. {l.refNo}), released on {fmtDate(l.date) ?? '—'} for {money(l.amount)}</>
  return (
    <Shell title="Notices and letters" onClose={onClose} wide actions={<PrintButton disabled={!!why} />}>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', pt: 1, mb: 1.5 }}>
        <Segmented label="Letter" value={kind} onChange={setKind} options={LETTERS} />
        <TextField type="date" label="Date of the letter" value={date} onChange={(e) => setDate(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
        {kind === 'comaker' && d.coMakers.length > 1 && (
          <TextField select label="Co-maker" value={coMaker} onChange={(e) => setCoMaker(Number(e.target.value))} sx={{ minWidth: 220 }}>
            {d.coMakers.map((x, i) => <MenuItem key={i} value={i}>{x.name ?? `Member ${x.clientId}`}</MenuItem>)}
          </TextField>
        )}
      </Box>
      <Typography role="status" variant="body2" color="warning.main" sx={{ mb: 1 }}>Draft wording: the cooperative must approve these letters before they are sent. Interest and penalties are not stated; they are computed on the day of payment.</Typography>
      {why && <Typography role="alert" variant="body2" color="error" sx={{ mb: 1 }}>{why}</Typography>}
      <PrintSheet label="Letter">
        <Box sx={{ fontSize: '11pt', lineHeight: 1.55, '& p': { m: 0, mb: 1.25 } }}>
          <Typography sx={{ fontWeight: 700, fontSize: '13pt', textAlign: 'center' }}>{coop}</Typography>
          <Typography sx={{ textAlign: 'center', letterSpacing: '0.06em', mb: 3, fontWeight: 700 }}>{LETTERS.find((x) => x.value === kind)!.label.toUpperCase()}</Typography>
          <p>{fmtDate(date)}</p>
          <p><b>{to.name || '________________'}</b><br />{to.address || '________________'}</p>
          <p>Dear {to.name || 'Member'}:</p>
          {kind === 'notice' && <>
            <p>Our records show that {loanLine} has {figures}.</p>
            <p>Please pay the amount past due at the cooperative’s office within ten (10) days from receipt of this notice. If you have already paid, please disregard this notice, and accept our thanks.</p>
            <p>If you are having difficulty with your payments, please talk to us so that we can look at the options available to you.</p>
          </>}
          {kind === 'demand' && <>
            <p>Despite earlier reminders, {loanLine} remains unpaid: it has {figures}. The principal still owed on the loan is {money(l.outstanding)}.</p>
            <p>We therefore formally demand that you pay the amount past due, with the interest and penalties due on the day of payment, within fifteen (15) days from receipt of this letter.</p>
            <p>If it is not paid within that time, the cooperative may take the steps allowed by your loan agreement and by law to collect it, which may include asking your co-makers to pay and acting on any collateral.</p>
          </>}
          {kind === 'comaker' && <>
            <p>You signed as co-maker of the {l.type ?? 'loan'} (loan no. {l.refNo}) of <b>{memberName(member) || 'the member'}</b>, released on {fmtDate(l.date) ?? '—'} for {money(l.amount)}. The loan has {figures}.</p>
            <p>We ask for your help in reminding the borrower to settle the amount past due. As co-maker, you may be asked to pay it under the terms of the loan agreement if it remains unpaid.</p>
          </>}
          <p>For questions, please visit or contact the cooperative’s office.</p>
          <p style={{ marginTop: 32 }}>Very truly yours,</p>
          <Box sx={{ mt: 5, width: 240, borderTop: '1px solid #000', pt: 0.5, fontSize: '10pt' }}>Credit and Collection</Box>
        </Box>
      </PrintSheet>
    </Shell>
  )
}

// ---- Amortization schedule (print) ----

function SchedulePrintDialog({ ctx, d, onClose }: { ctx: LoanToolsContext; d: LoanDetail; onClose: () => void }) {
  const member = useMember(ctx.branchCode, ctx.clientId).data
  const rows = d.schedule
  const sum = (f: (r: LoanScheduleRow) => number) => rows.reduce((n, r) => n + f(r), 0)
  return (
    <Shell title="Amortization schedule (print)" onClose={onClose} wide actions={<PrintButton disabled={rows.length === 0} />}>
      {rows.length === 0 && <Typography role="alert" color="error" sx={{ mb: 1 }}>This loan has no repayment schedule to print.</Typography>}
      <PrintSheet label="Amortization schedule">
        <SheetHead title="Amortization schedule" member={member} l={ctx.loan} />
        <table>
          <thead><tr><th style={sheetCell}>No.</th><th style={sheetCell}>Due</th><th style={sheetNum}>Principal</th><th style={sheetNum}>Interest</th><th style={sheetNum}>Instalment</th><th style={sheetNum}>Balance after</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.dueDate}><td style={sheetCell}>{i + 1}</td><td style={sheetCell}>{fmtDate(r.dueDate)}</td><td style={sheetNum}>{money(r.principalDue)}</td><td style={sheetNum}>{money(r.interestDue)}</td><td style={sheetNum}>{money(r.principalDue + r.interestDue)}</td><td style={sheetNum}>{money(r.principalBalance)}</td></tr>
            ))}
            <tr style={{ fontWeight: 700 }}><td style={sheetCell} /><td style={sheetCell}>Total</td><td style={sheetNum}>{money(sum((r) => r.principalDue))}</td><td style={sheetNum}>{money(sum((r) => r.interestDue))}</td><td style={sheetNum}>{money(sum((r) => r.principalDue + r.interestDue))}</td><td style={sheetCell} /></tr>
          </tbody>
        </table>
        <Box sx={{ display: 'flex', gap: 4, mt: 6 }}>
          {['Borrower', 'Co-maker', 'Approved by'].map((s) => <Box key={s} sx={{ flex: 1, borderTop: '1px solid #000', textAlign: 'center', pt: 0.5, fontSize: '10pt' }}>{s}</Box>)}
        </Box>
      </PrintSheet>
    </Shell>
  )
}

// ---- Loan history ----

function HistoryDialog({ ctx, onClose }: { ctx: LoanToolsContext; onClose: () => void }) {
  const q = useQuery({ queryKey: ['member-loans', ctx.branchCode, ctx.clientId, true], queryFn: () => getLoans(ctx.branchCode, ctx.clientId, true), retry: false })
  const same = (x: LoanItem) => x.typeCode === ctx.loan.typeCode && x.refNo === ctx.loan.refNo
  return (
    <Shell title="Loan history" onClose={onClose} wide>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>All of the member’s loans, paid ones too. Choose one to open it in its own window.</Typography>
      <Table size="small" aria-label="Loan history">
        <TableHead><TableRow><TableCell>Loan</TableCell><TableCell>Status</TableCell><TableCell>Released</TableCell><TableCell align="right">Amount</TableCell><TableCell align="right">Outstanding</TableCell><TableCell>Last payment</TableCell></TableRow></TableHead>
        <TableBody>
          <LoadingRow q={q} what="the loans" />
          {q.data?.loans.map((x) => (
            <TableRow key={`${x.typeCode}-${x.refNo}`} hover tabIndex={0} sx={{ cursor: 'pointer' }} aria-label={`Open ${loanName(x)} in its own window`}
              onClick={() => openLoanWindow({ branchCode: ctx.branchCode, clientId: ctx.clientId, typeCode: x.typeCode, refNo: x.refNo })}
              onKeyDown={(e) => { if (e.key === 'Enter') openLoanWindow({ branchCode: ctx.branchCode, clientId: ctx.clientId, typeCode: x.typeCode, refNo: x.refNo }) }}>
              <TableCell>{loanName(x)}{same(x) && <Chip size="small" color="primary" variant="outlined" label="This loan" sx={{ ml: 1 }} />}</TableCell>
              <TableCell>{x.statusName}</TableCell><TableCell>{fmtDate(x.date) ?? '—'}</TableCell>
              <TableCell align="right" sx={tabular}>{money(x.amount)}</TableCell><TableCell align="right" sx={tabular}>{money(x.outstanding)}</TableCell>
              <TableCell>{fmtDate(x.lastPayment) ?? '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Shell>
  )
}

// ---- Payments (history, receipts) ----

interface Payment { key: string; date: string; documentNo: string | null; transaction: string | null; entry: LoanLedgerEntry; principal: number; interest: number; other: number; total: number }

/** The payments on a loan: its credit entries, one row per transaction (principal is event 11, interest 23; anything else is other charges). Newest first. */
export function paymentsOf(entries: LoanLedgerEntry[]): Payment[] {
  const by = new Map<string, Payment>()
  for (const e of entries) {
    if (!e.credit) continue
    const key = `${e.date}|${e.documentNo ?? ''}|${e.transactionCode}|${e.controlNo ?? ''}`
    const p = by.get(key) ?? { key, date: e.date, documentNo: e.documentNo, transaction: e.transaction, entry: e, principal: 0, interest: 0, other: 0, total: 0 }
    if (e.event === 11) p.principal += e.credit
    else if (e.event === 23) p.interest += e.credit
    else p.other += e.credit
    p.total += e.credit
    by.set(key, p)
  }
  return [...by.values()].sort((a, b) => b.date.localeCompare(a.date))
}

function PaymentsTable({ payments, label, pick }: { payments: Payment[]; label: string; pick: { selected?: string; onPick: (p: Payment) => void; radio?: boolean } }) {
  const sum = (f: (p: Payment) => number) => payments.reduce((n, p) => n + f(p), 0)
  return (
    <Table size="small" aria-label={label}>
      <TableHead><TableRow>{pick.radio && <TableCell padding="checkbox" />}<TableCell>Date</TableCell><TableCell>Receipt / document</TableCell><TableCell>Transaction</TableCell><TableCell align="right">Principal</TableCell><TableCell align="right">Interest</TableCell><TableCell align="right">Other</TableCell><TableCell align="right">Total</TableCell></TableRow></TableHead>
      <TableBody>
        {payments.length === 0 && <TableRow><TableCell colSpan={8}>No payment has been posted to this loan yet.</TableCell></TableRow>}
        {payments.map((p) => (
          <TableRow key={p.key} hover selected={pick.selected === p.key} tabIndex={0} sx={{ cursor: 'pointer' }} aria-label={`Payment of ${fmtDate(p.date)}, ${p.documentNo ?? 'no document'}`}
            onClick={() => pick.onPick(p)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.onPick(p) } }}>
            {pick.radio && <TableCell padding="checkbox"><Radio size="small" checked={pick.selected === p.key} tabIndex={-1} slotProps={{ input: { 'aria-hidden': true } }} /></TableCell>}
            <TableCell>{fmtDate(p.date)}</TableCell><TableCell>{p.documentNo ?? '—'}</TableCell><TableCell>{p.transaction ?? '—'}</TableCell>
            <TableCell align="right" sx={tabular}>{p.principal ? money(p.principal) : ''}</TableCell><TableCell align="right" sx={tabular}>{p.interest ? money(p.interest) : ''}</TableCell>
            <TableCell align="right" sx={tabular}>{p.other ? money(p.other) : ''}</TableCell><TableCell align="right" sx={{ fontWeight: 600, ...tabular }}>{money(p.total)}</TableCell>
          </TableRow>
        ))}
        {payments.length > 0 && (
          <TableRow sx={{ '& td': { fontWeight: 600 } }}>
            {pick.radio && <TableCell />}<TableCell colSpan={3}>Total ({payments.length} {payments.length === 1 ? 'payment' : 'payments'})</TableCell>
            <TableCell align="right" sx={tabular}>{money(sum((p) => p.principal))}</TableCell><TableCell align="right" sx={tabular}>{money(sum((p) => p.interest))}</TableCell>
            <TableCell align="right" sx={tabular}>{money(sum((p) => p.other))}</TableCell><TableCell align="right" sx={tabular}>{money(sum((p) => p.total))}</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  )
}

function PaymentsDialog({ ctx, d, onClose }: { ctx: LoanToolsContext; d: LoanDetail; onClose: () => void }) {
  const [tx, setTx] = useState<TxKey | null>(null)
  return (
    <Shell title="Loan payment history" onClose={onClose} wide>
      {d.entriesTruncated && <Typography role="status" variant="body2" color="warning.main" sx={{ mb: 1 }}>Only the payments among the first 1,000 ledger entries are shown.</Typography>}
      <PaymentsTable payments={paymentsOf(d.entries)} label="Loan payments" pick={{ onPick: (p) => setTx(txKeyOf({ date: p.entry.date, transactionCode: p.entry.transactionCode, controlNo: p.entry.controlNo })) }} />
      {tx && <TransactionDialog id={{ branchCode: ctx.branchCode, clientId: ctx.clientId }} tx={tx} onClose={() => setTx(null)} />}
    </Shell>
  )
}

function ReceiptDialog({ ctx, d, onClose }: { ctx: LoanToolsContext; d: LoanDetail; onClose: () => void }) {
  const me = useMe()
  const member = useMember(ctx.branchCode, ctx.clientId).data
  const payments = paymentsOf(d.entries)
  const [picked, setPicked] = useState<string | undefined>(payments[0]?.key)
  const p = payments.find((x) => x.key === picked)
  const lines = p ? [
    ...(p.principal ? [{ label: `Principal, ${loanName(ctx.loan)}`, value: money(p.principal) }] : []),
    ...(p.interest ? [{ label: 'Interest', value: money(p.interest) }] : []),
    ...(p.other ? [{ label: 'Other charges', value: money(p.other) }] : []),
    { label: 'Total', value: money(p.total), bold: true },
  ] : []
  return (
    <Shell title="Transaction receipt" onClose={onClose} wide
      actions={p && <PrintInvoice title="TRANSACTION RECEIPT (COPY)" documentNo={p.documentNo ?? '—'} controlNo={p.entry.controlNo ?? 0} date={fmtDate(p.date) ?? p.date}
        member={memberName(member) || `Member ${ctx.clientId}`} lines={lines} cashier={`Reprinted by ${me.name}`} />}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Choose the payment to print a receipt for. It prints as a copy, with who reprinted it.</Typography>
      <PaymentsTable payments={payments} label="Payments to print a receipt for" pick={{ selected: picked, onPick: (x) => setPicked(x.key), radio: true }} />
    </Shell>
  )
}

// ---- Transaction report (this loan) ----

function ReportDialog({ ctx, d, onClose }: { ctx: LoanToolsContext; d: LoanDetail; onClose: () => void }) {
  const member = useMember(ctx.branchCode, ctx.clientId).data
  const first = d.entries.reduce<string | null>((m, e) => (m == null || e.date < m ? e.date : m), null)
  const [from, setFrom] = useState(first ?? ctx.loan.date ?? today())
  const [to, setTo] = useState(today())
  const bad = !from || !to || from > to
  const rows = bad ? [] : d.entries.filter((e) => e.date >= from && e.date <= to)
  const before = [...d.entries].filter((e) => e.date < from && e.principalBalance != null).pop()
  const debit = rows.reduce((n, e) => n + (e.debit || 0), 0)
  const credit = rows.reduce((n, e) => n + (e.credit || 0), 0)
  return (
    <Shell title="Transaction report" onClose={onClose} wide actions={<PrintButton disabled={bad} />}>
      <Box sx={{ display: 'flex', gap: 1.5, pt: 1, mb: 1.5, flexWrap: 'wrap' }}>
        <TextField type="date" label="From" value={from} onChange={(e) => setFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
        <TextField type="date" label="To" value={to} onChange={(e) => setTo(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }}
          error={bad} helperText={bad ? 'Must be on or after From.' : ' '} />
      </Box>
      <PrintSheet label="Transaction report">
        <SheetHead title="Loan transaction report" member={member} l={ctx.loan} />
        <Typography sx={{ fontSize: '10pt', mb: 1 }}>{fmtDate(from)} to {fmtDate(to)} · principal balance at the start: {before ? money(before.principalBalance) : money(0)}</Typography>
        <table>
          <thead><tr><th style={sheetCell}>Date</th><th style={sheetCell}>Entry</th><th style={sheetCell}>Transaction</th><th style={sheetCell}>Document</th><th style={sheetNum}>Debit</th><th style={sheetNum}>Credit</th><th style={sheetNum}>Principal balance</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td style={sheetCell} colSpan={7}>Nothing was posted to this loan in these dates.</td></tr>}
            {rows.map((e, i) => (
              <tr key={i}><td style={sheetCell}>{fmtDate(e.date)}</td><td style={sheetCell}>{e.eventName ?? `Event ${e.event}`}</td><td style={sheetCell}>{e.transaction ?? `Type ${e.transactionCode}`}</td><td style={sheetCell}>{e.documentNo ?? '—'}</td>
                <td style={sheetNum}>{e.debit ? money(e.debit) : ''}</td><td style={sheetNum}>{e.credit ? money(e.credit) : ''}</td><td style={sheetNum}>{e.principalBalance == null ? '' : money(e.principalBalance)}</td></tr>
            ))}
            <tr style={{ fontWeight: 700 }}><td style={sheetCell} colSpan={4}>Total ({rows.length} {rows.length === 1 ? 'entry' : 'entries'})</td><td style={sheetNum}>{money(debit)}</td><td style={sheetNum}>{money(credit)}</td><td style={sheetCell} /></tr>
          </tbody>
        </table>
      </PrintSheet>
    </Shell>
  )
}

// ---- Days and payments delayed ----

function DelaysDialog({ ctx, d, focus, onClose }: { ctx: LoanToolsContext; d: LoanDetail; focus: 'daysLate' | 'paymentsLate'; onClose: () => void }) {
  const l = ctx.loan
  const now = today()
  const late = d.schedule.filter((r) => r.state === 'PAST_DUE')
  const unpaid = late.reduce((n, r) => n + Math.max(0, r.principalDue - r.principalPaid), 0)
  const big = (label: string, value: string, sub: string, on: boolean) => (
    <Box role="group" aria-label={label} sx={(t) => ({ flex: 1, minWidth: 200, p: 1.5, borderRadius: 1.25, border: on ? 2 : 1, borderColor: on ? 'primary.main' : 'divider', bgcolor: on ? alpha(t.palette.primary.main, 0.05) : undefined })}>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ fontWeight: 600 }}>{label}</Typography>
      <Typography variant="h3" component="p" color={late.length > 0 ? 'error' : 'text.primary'} sx={tabular}>{value}</Typography>
      <Typography variant="body2" color="text.secondary">{sub}</Typography>
    </Box>
  )
  return (
    <Shell title={focus === 'daysLate' ? 'Number of days delayed' : 'Number of payments delayed'} onClose={onClose} wide>
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', pt: 1, mb: 2 }}>
        {big('Days delayed', String(l.daysPastDue), late.length ? `The oldest unpaid instalment was due ${fmtDate(late[0].dueDate)}.` : 'No instalment is late.', focus === 'daysLate')}
        {big('Payments delayed', String(late.length), late.length ? `of ${d.schedule.length} instalments · ${money(unpaid)} principal unpaid` : `of ${d.schedule.length} instalments`, focus === 'paymentsLate')}
      </Box>
      {late.length > 0 && (
        <Table size="small" aria-label="Late instalments">
          <TableHead><TableRow><TableCell>Due</TableCell><TableCell align="right">Days late</TableCell><TableCell align="right">Principal due</TableCell><TableCell align="right">Paid</TableCell><TableCell align="right">Unpaid</TableCell></TableRow></TableHead>
          <TableBody>
            {late.map((r) => (
              <TableRow key={r.dueDate}><TableCell>{fmtDate(r.dueDate)}</TableCell><TableCell align="right" sx={tabular}>{Math.max(0, daysBetween(r.dueDate, now))}</TableCell>
                <TableCell align="right" sx={tabular}>{money(r.principalDue)}</TableCell><TableCell align="right" sx={tabular}>{r.principalPaid ? money(r.principalPaid) : ''}</TableCell>
                <TableCell align="right" sx={{ color: 'error.main', ...tabular }}>{money(Math.max(0, r.principalDue - r.principalPaid))}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 1 }}>Days late are counted to today ({fmtDate(now)}); the server’s figure counts to the business day.</Typography>
    </Shell>
  )
}

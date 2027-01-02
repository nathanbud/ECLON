import { Box, Button, InputAdornment, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { Explained } from './ui/Explained'
import { Alert } from './ui/Alert'
import { heldBack, tellerCode } from './tellerRights'
import { FiCheckCircle, FiRepeat } from 'react-icons/fi'
import { IconChip } from './appleUi'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { checkLoanPayment, getFoSetup, getLoans, getSavings, getShares, type LoanItem, type SavingsAccount, type ReceivableAccount, type ShareAccount } from './api'
import { loanDue, loanQuickAmounts } from './tellerLoanDue'
import { fmtDate } from './profile/format'
import type { Id } from './clients'
import { glass } from './glass'
import { LoanPaymentDialog } from './LoansTab'
import MoneyField from './MoneyField'
import { SavingsCashDialog } from './profile/Savings'
import { ReceivablePaymentDialog, useReceivables } from './profile/Receivables'
import { SharePaymentDialog, ShareWithdrawalDialog } from './profile/ShareCapital'
import { money } from './ui/format'

export type TellerKind = 'savings' | 'share' | 'loan' | 'receivable'
export type TellerMode = 'deposit' | 'withdraw' | 'payment'
export interface TellerPreset { kind: TellerKind; mode: TellerMode; seq: number }
/** Which accounts the panel offers: one kind (chosen under Go to account), time deposits (posted in their own section), or all. */
export type TellerOnly = TellerKind | 'td' | null

const KIND_NAMES: Record<TellerKind | 'td', string> = { savings: 'Savings accounts', share: 'Share capital accounts', loan: 'Loans', receivable: 'Receivables', td: 'Time deposits' }
const NONE_OF_KIND: Record<TellerKind, string> = { savings: 'This member has no active savings account.', share: 'This member has no active share capital account.', loan: 'This member has no loan with a balance to pay.', receivable: 'This member owes nothing on a receivable.' }

const MODES: Record<TellerKind, { value: TellerMode; label: string }[]> = {
  savings: [{ value: 'deposit', label: 'Deposit' }, { value: 'withdraw', label: 'Withdraw' }],
  share: [{ value: 'payment', label: 'Payment' }, { value: 'withdraw', label: 'Withdraw' }],
  loan: [{ value: 'payment', label: 'Payment' }],
  receivable: [{ value: 'payment', label: 'Payment' }],
}
const QUICK = [500, 1000, 5000, 10000]

/** A typical remark for each kind of transaction, as the cooperative's tellers write them; only a hint, the box stays empty until typed in. */
const REMARK_EXAMPLE: Record<TellerKind, Partial<Record<TellerMode, string>>> = {
  savings: { deposit: 'e.g. monthly savings deposit', withdraw: 'e.g. withdrawal for tuition fees' },
  share: { payment: 'e.g. additional share capital', withdraw: 'e.g. partial withdrawal of share capital' },
  loan: { payment: 'e.g. amortization for this month' },
  receivable: { payment: 'e.g. canteen for last week' },
}

interface Option { key: string; kind: TellerKind; label: string; sub: string; savings?: SavingsAccount; share?: ShareAccount; loan?: LoanItem; receivable?: ReceivableAccount }

/**
 * One panel for the teller's cash transactions on a member: choose the account, what to do with it, the amount (quick buttons for the usual ones) and a remark, then Post.
 * Posting opens the same confirmation as before with everything filled in, because that is where the receipt number, cheques, holds, limits and supervisor approvals are handled.
 */
/**
 * Under a loan payment's amount: what makes up what is due (past due, interest to today, penalty), and a word when the amount typed leaves arrears or
 * is more than the loan takes. Statuses stay on screen; the payment's own check says the rest when posting.
 */
function LoanDueLine({ due, value }: { due: ReturnType<typeof loanDue>; value: number }) {
  const parts = [
    due.pastDue > 0 && `Past due ₱${money(due.pastDue)} (${due.daysPastDue} day${due.daysPastDue === 1 ? '' : 's'})`,
    due.interest > 0 && `Interest to today ₱${money(due.interest)}`,
    due.insurance > 0 && `Insurance ₱${money(due.insurance)}`,
    due.penalty > 0 && `Penalty ₱${money(due.penalty)}`,
    `Pay-off ₱${money(due.payoff)}`,
  ].filter(Boolean) as string[]
  const typed = Number.isFinite(value) && value > 0
  const short = typed && due.dueToday > 0 && value < due.dueToday
  const over = typed && value > due.payoff
  return (
    <Box sx={{ display: 'grid', gap: 0.25 }}>
      <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {parts.join(' · ')}{due.exact ? '' : ' (interest to today and any penalty are worked out when posting)'}
      </Typography>
      {short && <Typography variant="caption" color="warning.main" sx={{ fontWeight: 600 }}>₱{money(due.dueToday - value)} less than what is due today; the rest stays past due.</Typography>}
      {over && <Typography variant="caption" color="error.main" sx={{ fontWeight: 600 }}>More than the pay-off of ₱{money(due.payoff)}; the payment will be refused.</Typography>}
    </Box>
  )
}

/** A small heading over a part of the form. */
const Label = ({ children }: { children: string }) => <Typography variant="body2" sx={{ fontWeight: 600, mt: 0.5 }} color="text.secondary">{children}</Typography>

export default function TellerTransaction({ id, preset, only = null, onShowAll }: { id: Id; preset: TellerPreset | null; only?: TellerOnly; onShowAll?: () => void }) {
  const savings = useQuery({ queryKey: ['member-savings', id], queryFn: () => getSavings(id.branchCode, id.clientId), staleTime: 60_000 })
  const shares = useQuery({ queryKey: ['member-shares', id], queryFn: () => getShares(id.branchCode, id.clientId), staleTime: 60_000 })
  const loans = useQuery({ queryKey: ['member-loans', id.branchCode, id.clientId, false], queryFn: () => getLoans(id.branchCode, id.clientId, false), staleTime: 60_000 })
  const receivables = useReceivables(id)

  const options = useMemo<Option[]>(() => [
    ...(savings.data?.accounts ?? []).filter((a) => a.status === 15).map((a): Option => ({ key: `s-${a.typeCode}-${a.refNo}`, kind: 'savings', label: `${a.type ?? 'Savings'} ${a.refNoText ?? a.refNo}`, sub: `Available ${money(a.available)}`, savings: a })),
    ...(shares.data?.accounts ?? []).filter((a) => a.status === 15).map((a): Option => ({ key: `c-${a.typeCode}-${a.refNo}`, kind: 'share', label: `${a.type ?? 'Share capital'} ${a.refNoText ?? a.refNo}`, sub: `Balance ${money(a.balance)}`, share: a })),
    ...(loans.data?.loans ?? []).filter((l) => l.outstanding > 0 && l.status !== 13).map((l): Option => ({ key: `l-${l.typeCode}-${l.refNo}`, kind: 'loan', label: `${l.type ?? 'Loan'} #${l.refNo}`, sub: `Outstanding ${money(l.outstanding)}`, loan: l })),
    ...(receivables.data?.accounts ?? []).filter((a) => a.balance > 0).map((a): Option => ({ key: `r-${a.typeCode}-${a.refNo}`, kind: 'receivable', label: a.type ?? 'Receivable', sub: `Owes ${money(a.balance)}`, receivable: a })),
  ], [savings.data, shares.data, loans.data, receivables.data])

  const [optKey, setOptKey] = useState('')
  const [mode, setMode] = useState<TellerMode>('deposit')
  const [amount, setAmount] = useState('')
  const [remarks, setRemarks] = useState('')
  const [dialog, setDialog] = useState<null | { option: Option; mode: TellerMode; amount: string; remarks: string }>(null)

  // a kind chosen under Go to account narrows the list to that kind
  const offered = useMemo(() => (only && only !== 'td' ? options.filter((o) => o.kind === only) : options), [options, only])
  const option = offered.find((o) => o.key === optKey) ?? offered[0]
  const modes = option ? MODES[option.kind] : []
  const activeMode = modes.some((m) => m.value === mode) ? mode : modes[0]?.value

  // A quick action (Deposit, Withdraw, Share capital, Loan payment) picks the first account of that kind and the matching action.
  useEffect(() => {
    if (!preset) return
    const first = offered.find((o) => o.kind === preset.kind)
    if (first) setOptKey(first.key)
    setMode(preset.mode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset?.seq])

  // the rights the teller window loaded when it opened: a kind of posting this person may not create is said here, before the amount is typed
  const { data: setup } = useQuery({ queryKey: ['fo-setup'], queryFn: getFoSetup, staleTime: 5 * 60_000 })
  const code = option && activeMode ? tellerCode(option.kind, activeMode) : null
  // what the account lacks (front office access, a department, the right, a cash drawer) holds Post back; it is said in full only at the top
  const blockedBy = code == null ? '' : heldBack(setup, code)
  const allowed = !blockedBy
  const value = Number(amount)
  // a loan payment: what the member owes today, from the same check the payment uses (interest to today, the suggested penalty, the pay-off)
  const payingLoan = option?.kind === 'loan' && activeMode === 'payment' ? option.loan : undefined
  const check = useQuery({
    queryKey: ['loan-due', id.clientId, payingLoan?.typeCode, payingLoan?.refNo],
    queryFn: () => checkLoanPayment({ clientId: id.clientId, typeCode: payingLoan!.typeCode, refNo: payingLoan!.refNo, amount: 0 }),
    enabled: !!payingLoan && allowed, staleTime: 30_000, retry: false,
  })
  const due = payingLoan ? loanDue(payingLoan, check.data) : null
  const owing = option?.receivable?.balance
  const quick = due ? loanQuickAmounts(due) : owing ? [{ label: 'All owed', amount: owing }] : null
  const ok = allowed && !!option && !!activeMode && Number.isFinite(value) && value > 0 && !(owing && value > owing)
  const loading = savings.isLoading || shares.isLoading || loans.isLoading

  return (
    <Box component="section" aria-label="Transaction" sx={(t) => ({ p: 1.75, mb: 1.25, ...glass(t) })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.25 }}>
        <IconChip icon={<FiRepeat />} />
        <Typography variant="h6" component="h2" sx={{ flex: 1 }}>Transaction</Typography>
        {only && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
            <Typography variant="body2" color="text.secondary" noWrap>{KIND_NAMES[only]}</Typography>
            {onShowAll && <Button size="small" onClick={onShowAll} sx={{ minHeight: 22, py: 0, px: 0.75 }}>Show all</Button>}
          </Box>
        )}
      </Box>
      {only === 'td' && (
        <Alert severity="info">Time deposits are placed, renewed, paid out and have their interest withdrawn in the Time Deposits section below.</Alert>
      )}
      {only !== 'td' && !loading && options.length === 0 && <Alert severity="info">This member has no active account to post to.</Alert>}
      {only && only !== 'td' && !loading && options.length > 0 && offered.length === 0 && <Alert severity="info">{NONE_OF_KIND[only]}</Alert>}
      {only !== 'td' && offered.length > 0 && (
        <Box sx={{ display: 'grid', gap: 0.75 }}>
          <Label>Account</Label>
          <TextField select size="small" hiddenLabel value={option?.key ?? ''} onChange={(e) => setOptKey(e.target.value)} slotProps={{ htmlInput: { 'aria-label': 'Account' } }}>
            {offered.map((o) => <MenuItem key={o.key} value={o.key}><Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 2 }}><span>{o.label}</span><Box component="span" sx={{ color: 'text.secondary', fontSize: 12 }}>{o.sub}</Box></Box></MenuItem>)}
          </TextField>
          <Label>Transaction type</Label>
          <ToggleButtonGroup exclusive fullWidth size="small" value={activeMode} aria-label="What to do" onChange={(_, v) => { if (v) setMode(v) }}>
            {modes.map((m) => <ToggleButton key={m.value} value={m.value} sx={{ textTransform: 'none' }}>{m.label}</ToggleButton>)}
          </ToggleButtonGroup>
          <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
            <Label>Amount</Label>
            {due && (
              <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }} aria-live="polite">
                {check.isLoading ? 'Working out what is due…'
                  : due.dueToday > 0 ? <>Due today <Box component="b" sx={{ color: due.pastDue > 0 ? 'error.main' : 'text.primary' }}>₱{money(due.dueToday)}</Box></>
                  : due.next ? <>Next due {fmtDate(due.next.date)}: <b>₱{money(due.next.amount)}</b></>
                  : 'Nothing is due'}
              </Typography>
            )}
          </Box>
          <MoneyField
            hiddenLabel value={amount} onValueChange={setAmount} placeholder="0.00"
            sx={{ '& .MuiOutlinedInput-input': { fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em' } }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start">₱</InputAdornment> }, htmlInput: { 'aria-label': 'Amount' } }}
          />
          {due && <LoanDueLine due={due} value={value} />}
          {owing && value > owing ? <Typography variant="caption" color="error.main" sx={{ fontWeight: 600 }}>More than the ₱{money(owing)} owed.</Typography> : null}
          <Box sx={{ display: 'grid', gap: 0.75, gridTemplateColumns: quick && quick.length > 0 ? `repeat(${quick.length}, minmax(0, 1fr)) auto` : `repeat(${QUICK.length + 1}, minmax(0, 1fr))` }}>
            {quick && quick.length > 0
              // a loan or receivable: the figures the member owes, so the teller picks one instead of typing it
              ? quick.map((q) => (
                <Button key={q.label} size="small" variant={Number(amount) === q.amount ? 'contained' : 'outlined'} onClick={() => setAmount(q.amount.toFixed(2))}
                  aria-label={`${q.label}, ₱${money(q.amount)}`} sx={{ minWidth: 0, px: 0.75, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {q.label} · ₱{money(q.amount)}
                </Button>
              ))
              : QUICK.map((q) => <Button key={q} size="small" variant="outlined" onClick={() => setAmount(q.toFixed(2))} sx={{ minWidth: 0, px: 0.5, fontVariantNumeric: 'tabular-nums' }}>₱{q.toLocaleString()}</Button>)}
            <Button size="small" variant="outlined" onClick={() => setAmount('')} sx={{ minWidth: 0, px: 0.75 }}>Clear</Button>
          </Box>
          <Label>Remarks (optional)</Label>
          <TextField size="small" hiddenLabel value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={(option && activeMode && REMARK_EXAMPLE[option.kind][activeMode]) || 'e.g. what the member said it is for'} slotProps={{ htmlInput: { 'aria-label': 'Remarks (optional)' } }} />
          {/* a missing right is said once, in the notice at the top of the window (TellerRightsNotice); here Post only says why it is held back */}
          <Box sx={{ display: 'grid', mt: 0.75 }}>
            <Explained id="teller-post-why" why={blockedBy}>
              <Button variant="contained" size="large" startIcon={<FiCheckCircle />} disabled={!ok} onClick={() => option && activeMode && setDialog({ option, mode: activeMode, amount, remarks })}
                aria-describedby={blockedBy ? 'teller-post-why' : undefined} sx={{ width: '100%' }}>
                Post {activeMode === 'withdraw' ? 'withdrawal' : activeMode === 'deposit' ? 'deposit' : 'payment'}{ok ? ` of ${money(value)}` : ''}
              </Button>
            </Explained>
          </Box>
        </Box>
      )}
      {dialog?.option.savings && (
        <SavingsCashDialog id={id} account={dialog.option.savings} mode={dialog.mode === 'withdraw' ? 'withdraw' : 'deposit'} initialAmount={dialog.amount} initialExplanation={dialog.remarks}
          onClose={() => { setDialog(null); setAmount(''); setRemarks('') }} />
      )}
      {dialog?.option.share && dialog.mode !== 'withdraw' && (
        <SharePaymentDialog id={id} account={dialog.option.share} initialAmount={dialog.amount} initialExplanation={dialog.remarks} onClose={() => { setDialog(null); setAmount(''); setRemarks('') }} />
      )}
      {dialog?.option.share && dialog.mode === 'withdraw' && (
        <ShareWithdrawalDialog id={id} account={dialog.option.share} initialAmount={dialog.amount} initialExplanation={dialog.remarks} onClose={() => { setDialog(null); setAmount(''); setRemarks('') }} />
      )}
      {dialog?.option.receivable && (
        <ReceivablePaymentDialog id={id} account={dialog.option.receivable} initialAmount={dialog.amount} initialExplanation={dialog.remarks} onClose={() => { setDialog(null); setAmount(''); setRemarks('') }} />
      )}
      {dialog?.option.loan && (
        <LoanPaymentDialog clientId={id.clientId} loan={dialog.option.loan} initialAmount={dialog.amount} initialExplanation={dialog.remarks} onClose={() => { setDialog(null); setAmount(''); setRemarks('') }} />
      )}
    </Box>
  )
}

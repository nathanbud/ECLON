import { type Id } from '../clients'
import TransactionDialog, { txRowProps, type TxKey } from '../TransactionDialog'
import { useState } from 'react'
import { getShareHistory, getShares, postSharePayment, postShareWithdrawal, type ShareAccount, type SharePaymentReceipt, type ShareWithdrawalOut } from '../api'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Table, TableBody, TableCell, TableHead, TableRow, TextField, FormControlLabel, Switch, Typography } from '@mui/material'
import { Alert } from '../ui/Alert'
import { DetailPanel, EmptyState } from './fields'
import { FiInfo } from 'react-icons/fi'
import { CoMakerNote } from './CoMakerNote'
import { fmtDate, peso } from './format'
import ChequeFields, { chequeSum, chequesToApi, type ChequeRow } from '../ChequeFields'
import MoneyField from '../MoneyField'
import PrintInvoice from '../ServiceInvoice'
import { useRequestKey } from '../ui/requestKey'
import { notifyError } from '../ui/notices'
import { Loading } from '../ui/Loading'
import { Hinted } from '../appleUi'
import { AccountCard, CardFigure, CardList, Figure, FigureRow } from '../ui/AccountCard'
import { tabular } from '../ui/format'

export function ShareCapitalTab({ id }: { id: Id; teller?: boolean }) {
  const [open, setOpen] = useState<{ typeCode: number; refNo: number } | null>(null)
  const [showClosed, setShowClosed] = useState(false)
  const { data, error, isLoading } = useQuery({ queryKey: ['member-shares', id], queryFn: () => getShares(id.branchCode, id.clientId), staleTime: 60_000 })
  if (error) return <Alert severity="error">{(error as Error).message}</Alert>
  if (isLoading) return <Loading what="the share capital" />
  if (!data || data.accounts.length === 0) return <EmptyState icon={<FiInfo />} title="No share capital" hint="This member has no share capital accounts." />
  const closedCount = data.accounts.filter((a) => a.status !== 15).length
  const shown = showClosed ? data.accounts : data.accounts.filter((a) => a.status === 15)
  const held = data.accounts.reduce((n, a) => n + a.held, 0)
  const isOpen = (a: ShareAccount) => open?.typeCode === a.typeCode && open.refNo === a.refNo
  const toggle = (a: ShareAccount) => setOpen(isOpen(a) ? null : { typeCode: a.typeCode, refNo: a.refNo })
  return (
    <>
      <CoMakerNote id={id} />
      <FigureRow end={closedCount > 0 && <FormControlLabel control={<Switch size="small" checked={showClosed} onChange={(_, v) => setShowClosed(v)} />} label={`Show closed and dormant accounts (${closedCount})`} />}>
        <Figure label="Total share capital" value={peso(data.totalBalance)} />
        {held > 0 && <Figure label="On hold" value={peso(held)} />}
      </FigureRow>
      <CardList label="Share capital accounts">
        {shown.map((a) => <ShareCard key={`${a.typeCode}-${a.refNo}`} a={a} selected={isOpen(a)} onOpen={() => toggle(a)} />)}
      </CardList>
      {open && <ShareHistory key={`${open.typeCode}-${open.refNo}`} id={id} typeCode={open.typeCode} refNo={open.refNo} onClose={() => setOpen(null)} />}
    </>
  )
}

/**
 * One share capital account as a full-width card, as on the Loans and Savings tabs: its name, number and status with when it opened and last moved; how far
 * the balance is towards the type's minimum share capital; and the balance with what is held.
 */
function ShareCard({ a, selected, onOpen }: { a: ShareAccount; selected: boolean; onOpen: () => void }) {
  const name = a.type ?? `Type ${a.typeCode}`
  const no = a.refNoText ?? String(a.refNo)
  const facts = [a.opened && `Opened ${fmtDate(a.opened)}`, a.lastActivity && `last activity ${fmtDate(a.lastActivity)}`].filter(Boolean).join(' · ')
  const min = a.minimumBalance ?? 0
  const reached = a.balance >= min
  const pct = min > 0 ? Math.min(100, Math.max(0, (a.balance / min) * 100)) : 100
  return (
    <AccountCard name={`Open ${name} ${no}`} selected={selected} onOpen={onOpen} columns="minmax(220px, 1.5fr) minmax(170px, 1fr) minmax(140px, auto)">
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Typography variant="subtitle2" component="p">{name}</Typography>
          <Typography variant="body2" component="span" color="text.secondary" sx={tabular}>{no}</Typography>
          <Chip size="small" variant="outlined" label={a.statusName} color={a.status === 15 ? 'success' : 'default'} />
        </Box>
        {facts && <Typography variant="body2" color="text.secondary">{facts}</Typography>}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        {min > 0 ? (
          <>
            <LinearProgress variant="determinate" value={pct} color={reached ? 'success' : 'warning'} aria-label={`${name} ${no} towards the minimum`}
              sx={{ height: 6, borderRadius: 3, bgcolor: 'action.hover' }} />
            <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 0.5, ...tabular }}>
              {reached ? `Minimum of ${peso(min)} reached` : `${peso(min - a.balance)} short of the ${peso(min)} minimum`}
            </Typography>
          </>
        ) : <Typography variant="caption" component="p" color="text.secondary">No minimum for this type</Typography>}
      </Box>
      <CardFigure label="Balance" value={peso(a.balance)} sub={a.held > 0 ? `${peso(a.held)} on hold` : undefined} />
    </AccountCard>
  )
}

export function SharePaymentDialog({ id, account, initialAmount = '', initialExplanation = '', onClose }: { id: Id; account: ShareAccount; initialAmount?: string; initialExplanation?: string; onClose: () => void }) {
  const requestKey = useRequestKey() // one key for this posting: a second press, a retry or a confirm does not post twice
  const qc = useQueryClient()
  const [amount, setAmount] = useState(initialAmount)
  const [receiptNo, setReceiptNo] = useState('')
  const [explanation, setExplanation] = useState(initialExplanation)
  const [receipt, setReceipt] = useState<SharePaymentReceipt | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [askConfirm, setAskConfirm] = useState(false)
  const [cheques, setCheques] = useState<ChequeRow[]>([])
  const value = Number(amount)
  const valid = amount.trim() !== '' && Number.isFinite(value) && value > 0 && chequeSum(cheques) <= value + 0.001

  const submit = async (confirmDuplicate: boolean) => {
    setBusy(true); setError(null)
    try {
      const r = await postSharePayment({ clientId: id.clientId, typeCode: account.typeCode, refNo: account.refNo, amount: value, explanation, receiptNo, confirmDuplicate, cheques: chequesToApi(cheques) }, requestKey)
      setReceipt(r)
      qc.invalidateQueries({ queryKey: ['member-shares'] })
      qc.invalidateQueries({ queryKey: ['member-share-history'] })
    } catch (e) {
      const msg = (e as Error).message
      // a possible duplicate asks here (Post anyway); any other refusal pops up
      const duplicate = msg.includes('confirm it')
      setAskConfirm(duplicate)
      if (duplicate) setError(msg); else notifyError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{receipt ? 'Payment posted' : 'Post a cash payment'}</DialogTitle>
      <DialogContent>
        {!receipt && (
          <Box sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
            <Box sx={{ fontSize: 13 }}>{account.type ?? 'Share capital'} {account.refNoText ?? account.refNo} · balance {peso(account.balance)}</Box>
            <MoneyField label="Amount" autoFocus value={amount} onValueChange={(v) => setAmount(v)} slotProps={{ htmlInput: { min: 0, step: '0.01' } }} />
            <ChequeFields rows={cheques} onChange={(r) => { setCheques(r); setAskConfirm(false); setError(null) }} total={valid || value > 0 ? value : 0} />
            <Hinted tip="Up to 8 letters or digits. Left empty, the system numbers it."><TextField label="Receipt number (optional)" value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} /></Hinted>
            <TextField label="Explanation (optional)" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="SC" />
            <Box sx={{ fontSize: 12 }}>Cash and cheques go into your own drawer and are posted to the ledger at once.</Box>
          </Box>
        )}
        {receipt && (
          <Box sx={{ display: 'grid', gap: 0.5, pt: 1, fontSize: 13 }}>
            <Box>Receipt <strong>{receipt.documentNo}</strong> (control {receipt.controlNo}) dated {receipt.date}</Box>
            <Box>{receipt.clientName}</Box>
            <Box>{receipt.account}</Box>
            <Box>Paid <strong>{peso(receipt.amount)}</strong>, new balance <strong>{peso(receipt.balanceAfter)}</strong></Box>
            <Box>Received by {receipt.cashier}</Box>
          </Box>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        {receipt ? (
          <>
            <PrintInvoice documentNo={receipt.documentNo} controlNo={receipt.controlNo} date={receipt.date} member={receipt.clientName} cashier={receipt.cashier}
              lines={[{ label: 'Account', value: receipt.account }, { label: 'Share capital payment', value: peso(receipt.amount), bold: true }, { label: 'New balance', value: peso(receipt.balanceAfter) }]} />
            <Button onClick={onClose}>Close</Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            {askConfirm
              ? <Button variant="contained" color="warning" disabled={busy} onClick={() => submit(true)}>Post anyway</Button>
              : <Button variant="contained" disabled={busy || !valid} onClick={() => submit(false)}>Post payment</Button>}
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}

export function ShareWithdrawalDialog({ id, account, initialAmount = '', initialExplanation = '', onClose }: { id: Id; account: ShareAccount; initialAmount?: string; initialExplanation?: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [amount, setAmount] = useState(initialAmount)
  const [explanation, setExplanation] = useState(initialExplanation)
  const [done, setDone] = useState<ShareWithdrawalOut | null>(null)
  const [busy, setBusy] = useState(false)
  const value = Number(amount)
  const valid = amount.trim() !== '' && Number.isFinite(value) && value > 0

  const submit = async () => {
    setBusy(true)
    try {
      setDone(await postShareWithdrawal({ clientId: id.clientId, typeCode: account.typeCode, refNo: account.refNo, amount: value, explanation }))
      qc.invalidateQueries({ queryKey: ['loan-releases'] })
    } catch (e) {
      notifyError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{done ? 'Withdrawal voucher created' : 'Withdraw share capital'}</DialogTitle>
      <DialogContent>
        {!done && (
          <Box sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
            <Box sx={{ fontSize: 13 }}>{account.type ?? 'Share capital'} {account.refNoText ?? account.refNo} · balance {peso(account.balance)}{account.held ? ` · on hold ${peso(account.held)} (co-maker) · available ${peso(account.balance - account.held)}` : ''}</Box>
            <MoneyField label="Amount" autoFocus value={amount} onValueChange={(v) => setAmount(v)} slotProps={{ htmlInput: { min: 0, step: '0.01' } }} />
            <TextField label="Explanation (optional)" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="SC WITHDRAWAL" />
            <Box sx={{ fontSize: 12 }}>This creates a Cash Voucher that credits the member's vouchers-payable account. Nothing is posted until two other people approve and post it on the Disburse tab.</Box>
          </Box>
        )}
        {done && (
          <Box sx={{ display: 'grid', gap: 0.5, pt: 1, fontSize: 13 }}>
            <Box>Voucher <strong>{done.documentNo}</strong> (control {done.controlNo}) for {done.clientName}</Box>
            <Box>Withdrawal <strong>{peso(done.amount)}</strong>; capital left after it posts <strong>{peso(done.availableAfter)}</strong></Box>
            <Box>It now waits for approval and posting on the Disburse tab.</Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {done ? <Button onClick={onClose}>Close</Button> : (
          <>
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button variant="contained" disabled={busy || !valid} onClick={submit}>Create voucher</Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}

function ShareHistory({ id, typeCode, refNo, onClose }: { id: Id; typeCode: number; refNo: number; onClose: () => void }) {
  const [page, setPage] = useState(0)
  const [tx, setTx] = useState<TxKey | null>(null)
  const size = 25
  const { data, error } = useQuery({ queryKey: ['member-share-history', id, typeCode, refNo, page], queryFn: () => getShareHistory(id.branchCode, id.clientId, typeCode, refNo, page, size) })
  return (
    <DetailPanel
      title={data ? `${data.account.type ?? 'Share capital'} ${data.account.refNoText ?? ''}` : 'Share capital'} onClose={onClose}
      footer={<>
        {data && <Box sx={{ flex: 1, fontSize: 13 }}>{data.totalEntries} entries</Box>}
        <Button disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
        <Button disabled={!data || (page + 1) * size >= data.totalEntries} onClick={() => setPage(page + 1)}>Older</Button>
      </>}
    >
        {error && <Alert severity="error">{(error as Error).message}</Alert>}
        {data && (
          <Table size="small" aria-label="Share capital entries">
            <TableHead>
              <TableRow><TableCell>Date</TableCell><TableCell>TR</TableCell><TableCell>Document</TableCell><TableCell>Cheque</TableCell><TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell><TableCell align="right">Balance</TableCell></TableRow>
            </TableHead>
            <TableBody>
              {data.entries.map((e, i) => (
                <TableRow key={`${e.documentNo}-${i}`} {...txRowProps(e, setTx)}>
                  <TableCell>{fmtDate(e.date) ?? '—'}</TableCell><TableCell>{e.transaction ?? `Code ${e.transactionCode}`}</TableCell><TableCell>{e.documentNo ?? '—'}</TableCell>
                  <TableCell>{e.chequeNo ? `${e.chequeNo} · ${e.chequeCleared ? (e.clearedOn ? `cleared ${fmtDate(e.clearedOn)}` : 'cleared') : 'not cleared'}` : ''}</TableCell>
                  <TableCell align="right" sx={{ color: 'error.main', fontVariantNumeric: 'tabular-nums' }}>{e.amount < 0 ? peso(-e.amount) : ''}</TableCell><TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{e.amount > 0 ? peso(e.amount) : ''}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{peso(e.balanceAfter)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      {tx && <TransactionDialog id={id} tx={tx} onClose={() => setTx(null)} />}
    </DetailPanel>
  )
}

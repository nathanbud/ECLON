import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiInfo, FiShoppingBag } from 'react-icons/fi'
import { getReceivableHistory, getReceivables, postReceivablePayment, type ReceivableAccount, type ReceivableReceipt } from '../api'
import { Hinted } from '../appleUi'
import { type Id } from '../clients'
import MoneyField from '../MoneyField'
import PrintInvoice from '../ServiceInvoice'
import TransactionDialog, { txRowProps, type TxKey } from '../TransactionDialog'
import { AccountCard, CardFigure, CardList, Figure, FigureRow } from '../ui/AccountCard'
import { Alert } from '../ui/Alert'
import { tabular } from '../ui/format'
import { LoadingBlock } from '../ui/Loading'
import { notifyError } from '../ui/notices'
import { useRequestKey } from '../ui/requestKey'
import { DetailPanel, EmptyState } from './fields'
import { fmtDate, peso } from './format'

/** What the member owes apart from loans; the tab, the tag at the top of the profile, the teller window and the loan application read the same answer. */
export const useReceivables = (id: Id | null) =>
  useQuery({ queryKey: ['member-receivables', id?.branchCode, id?.clientId], queryFn: () => getReceivables(id!.branchCode, id!.clientId), staleTime: 60_000, retry: false, enabled: id != null })

const nameOf = (a: ReceivableAccount) => a.type ?? `Type ${a.typeCode}`

/** "Owes ₱850.00 · Canteen", shown only while something is owed. */
export function OwesChip({ id, onOpen }: { id: Id; onOpen?: () => void }) {
  const q = useReceivables(id)
  const owing = (q.data?.accounts ?? []).filter((a) => a.balance > 0)
  if (owing.length === 0) return null
  const total = owing.reduce((n, a) => n + a.balance, 0)
  return (
    <Chip size="small" variant="outlined" color="warning" icon={<FiShoppingBag size={13} />} label={`Owes ${peso(total)} · ${owing.length === 1 ? nameOf(owing[0]) : `${owing.length} accounts`}`}
      {...(onOpen ? { onClick: onOpen } : {})} />
  )
}

/** Accounts > Receivables: a card per account (the canteen and any other store credit), its charges and payments under it. Read only: payments are taken at the teller window. */
export function ReceivablesTab({ id }: { id: Id; teller?: boolean }) {
  const q = useReceivables(id)
  const [open, setOpen] = useState<string | null>(null)
  const [paid, setPaid] = useState(false)
  if (!q.data) return <LoadingBlock q={q} what="the receivables" />
  const all = q.data.accounts
  if (all.length === 0) return <EmptyState icon={<FiInfo />} title="Nothing owed" hint="This member has no canteen or other store credit." />
  const settled = all.filter((a) => a.balance === 0).length
  const shown = paid || settled === all.length ? all : all.filter((a) => a.balance !== 0)
  const key = (a: ReceivableAccount) => `${a.typeCode}/${a.refNo}`
  const opened = shown.find((a) => key(a) === open)
  return (
    <>
      <FigureRow end={settled > 0 && settled < all.length && <FormControlLabel control={<Switch size="small" checked={paid} onChange={(_, v) => setPaid(v)} />} label={`Show paid accounts (${settled})`} />}>
        <Figure label="Total owed" value={peso(q.data.totalOwed)} tone={q.data.totalOwed > 0 ? 'warning' : undefined} />
      </FigureRow>
      <CardList label="Receivable accounts">
        {shown.map((a) => {
          const over = a.limit != null && a.balance > a.limit
          return (
            <AccountCard key={key(a)} name={`Open ${nameOf(a)}`} selected={open === key(a)} onOpen={() => setOpen(open === key(a) ? null : key(a))} columns="minmax(220px, 1.5fr) minmax(170px, 1fr) minmax(140px, auto)">
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle2" component="p">{nameOf(a)}</Typography>
                <Typography variant="body2" color="text.secondary">{a.lastActivity ? `Last entry ${fmtDate(a.lastActivity)}` : 'No entries yet'}</Typography>
              </Box>
              <Typography variant="body2" color="text.secondary">{a.oldestUnpaid ? `Oldest unpaid since ${fmtDate(a.oldestUnpaid)}` : 'Fully paid'}</Typography>
              <CardFigure label="Owes" value={peso(a.balance)} sub={a.limit == null ? undefined : over ? `Over the limit of ${peso(a.limit)}` : `Limit ${peso(a.limit)}`} subTone={over ? 'error' : undefined} />
            </AccountCard>
          )
        })}
      </CardList>
      {opened && <History key={key(opened)} id={id} account={opened} onClose={() => setOpen(null)} />}
    </>
  )
}

const SIZE = 25

function History({ id, account, onClose }: { id: Id; account: ReceivableAccount; onClose: () => void }) {
  const [page, setPage] = useState(0)
  const [tx, setTx] = useState<TxKey | null>(null)
  const q = useQuery({ queryKey: ['member-receivables', id.branchCode, id.clientId, account.typeCode, account.refNo, page],
    queryFn: () => getReceivableHistory(id.branchCode, id.clientId, account.typeCode, account.refNo, page, SIZE) })
  return (
    <DetailPanel title={`${nameOf(account)}: charges and payments`} onClose={onClose}
      footer={<>
        {q.data && <Typography variant="body2" sx={{ flex: 1 }}>{q.data.totalEntries} entries</Typography>}
        <Button disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
        <Button disabled={!q.data || (page + 1) * SIZE >= q.data.totalEntries} onClick={() => setPage(page + 1)}>Older</Button>
      </>}>
      <LoadingBlock q={q} what="the charges and payments" />
      {q.data && (
        <Table size="small" aria-label={`${nameOf(account)} entries`}>
          <TableHead><TableRow><TableCell>Date</TableCell><TableCell>Transaction</TableCell><TableCell>Document</TableCell><TableCell align="right">Charge</TableCell><TableCell align="right">Payment</TableCell><TableCell align="right">Owes</TableCell></TableRow></TableHead>
          <TableBody>
            {q.data.entries.map((e, i) => (
              <TableRow key={`${e.documentNo}-${i}`} {...txRowProps(e, setTx)}>
                <TableCell>{fmtDate(e.date)}</TableCell><TableCell>{e.transaction ?? `Code ${e.transactionCode}`}</TableCell><TableCell>{e.documentNo ?? '—'}</TableCell>
                <TableCell align="right" sx={tabular}>{e.amount > 0 ? peso(e.amount) : ''}</TableCell><TableCell align="right" sx={tabular}>{e.amount < 0 ? peso(-e.amount) : ''}</TableCell>
                <TableCell align="right" sx={tabular}>{peso(e.balanceAfter)}</TableCell>
              </TableRow>
            ))}
            {q.data.entries.length === 0 && <TableRow><TableCell colSpan={6}><Typography color="text.secondary">No entries yet.</Typography></TableCell></TableRow>}
          </TableBody>
        </Table>
      )}
      {tx && <TransactionDialog id={id} tx={tx} onClose={() => setTx(null)} />}
    </DetailPanel>
  )
}

/** The teller's confirmation of a cash payment on a receivable, then its receipt. */
export function ReceivablePaymentDialog({ id, account, initialAmount = '', initialExplanation = '', onClose }: { id: Id; account: ReceivableAccount; initialAmount?: string; initialExplanation?: string; onClose: () => void }) {
  const requestKey = useRequestKey() // one key for this posting: a second press, a retry or a confirm does not post twice
  const qc = useQueryClient()
  const [amount, setAmount] = useState(initialAmount)
  const [receiptNo, setReceiptNo] = useState('')
  const [explanation, setExplanation] = useState(initialExplanation)
  const [receipt, setReceipt] = useState<ReceivableReceipt | null>(null)
  const [duplicate, setDuplicate] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const value = Number(amount)
  const over = value > account.balance

  const submit = async (confirmDuplicate: boolean) => {
    setBusy(true); setDuplicate(null)
    try {
      setReceipt(await postReceivablePayment({ clientId: id.clientId, typeCode: account.typeCode, refNo: account.refNo, amount: value, explanation, receiptNo, confirmDuplicate }, requestKey))
      void qc.invalidateQueries({ queryKey: ['member-receivables'] })
    } catch (e) {
      const msg = (e as Error).message
      if (msg.includes('confirm it')) setDuplicate(msg); else notifyError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{receipt ? 'Payment posted' : 'Post a cash payment'}</DialogTitle>
      <DialogContent>
        {receipt ? (
          <Box sx={{ display: 'grid', gap: 0.5, pt: 1 }}>
            <Typography>Receipt <strong>{receipt.documentNo}</strong> (control {receipt.controlNo}) dated {receipt.date}</Typography>
            <Typography>{receipt.clientName}</Typography>
            <Typography>{receipt.account}</Typography>
            <Typography>Paid <strong>{peso(receipt.amount)}</strong>, still owes <strong>{peso(receipt.balanceAfter)}</strong></Typography>
            <Typography>Received by {receipt.cashier}</Typography>
          </Box>
        ) : (
          <Box sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
            <Typography>{nameOf(account)} · owes {peso(account.balance)}</Typography>
            <MoneyField label="Amount" autoFocus value={amount} onValueChange={setAmount} error={over} helperText={over ? `More than the ${peso(account.balance)} owed` : undefined} />
            <Hinted tip="Up to 8 letters or digits. Left empty, the system numbers it."><TextField label="Receipt number (optional)" value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} /></Hinted>
            <TextField label="Explanation (optional)" value={explanation} onChange={(e) => setExplanation(e.target.value)} />
            <Typography variant="body2" color="text.secondary">The cash goes into your own drawer and is posted to the ledger at once.</Typography>
            {duplicate && <Alert severity="error">{duplicate}</Alert>}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {receipt ? (
          <>
            <PrintInvoice documentNo={receipt.documentNo} controlNo={receipt.controlNo} date={receipt.date} member={receipt.clientName} cashier={receipt.cashier}
              lines={[{ label: 'Account', value: receipt.account }, { label: 'Payment', value: peso(receipt.amount), bold: true }, { label: 'Still owes', value: peso(receipt.balanceAfter) }]} />
            <Button onClick={onClose}>Close</Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            {duplicate
              ? <Button variant="contained" color="warning" disabled={busy || over} onClick={() => submit(true)}>Post anyway</Button>
              : <Button variant="contained" disabled={busy || !(value > 0) || over} onClick={() => submit(false)}>Post payment</Button>}
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}

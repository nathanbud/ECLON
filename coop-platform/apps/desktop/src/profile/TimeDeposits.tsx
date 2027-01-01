import { type Id } from '../clients'
import { CASH_RECEIPT, CASH_VOUCHER } from '../tellerRights'
import { RightButton } from '../ui/RightButton'
import TransactionDialog, { txRowProps, type TxKey } from '../TransactionDialog'
import { useState, type ReactNode } from 'react'
import { getTimeDepositHistory, getTimeDeposits, type TimeDeposit } from '../api'
import { useQuery } from '@tanstack/react-query'
import { Box, Button, Chip, FormControlLabel, Switch, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { Alert } from '../ui/Alert'
import { FiInfo, FiPlus } from 'react-icons/fi'
import { CoMakerNote } from './CoMakerNote'
import { DetailPanel, EmptyState } from './fields'
import { fmtDate, peso } from './format'
import TimeDepositPlaceDialog from '../TimeDepositPlaceDialog'
import TimeDepositInterestDialog from '../TimeDepositInterestDialog'
import { Loading } from '../ui/Loading'
import { AboutNote } from '../appleUi'
import { AccountCard, CardBar, CardFigure, CardList, Figure, FigureRow } from '../ui/AccountCard'
import { tabular } from '../ui/format'
import TimeDepositCloseDialog from '../TimeDepositCloseDialog'

const TD_STATUS: Record<string, string> = { ACTIVE: 'Running', MATURED: 'Matured', CLOSED: 'Closed', NO_LEDGER: 'Certificate only' }

const DAY = 86_400_000
const days = (from: string, to: string) => Math.round((new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / DAY)

/**
 * One certificate as a full-width card, as on the other account tabs: its name, certificate number and status with when it was placed, the term and the
 * rate; how far the term has run; the balance with the interest accrued; and the interest estimated at maturity.
 */
function DepositCard({ d, today, selected, onOpen, actions }: { d: TimeDeposit; today: string; selected: boolean; onOpen: () => void; actions?: ReactNode }) {
  const name = d.type ?? `Type ${d.typeCode}`
  const no = d.certificate ?? String(d.refNo)
  const facts = [d.placed && `Placed ${fmtDate(d.placed)}`, `${d.termDays} days`, d.ratePercent != null && `${d.ratePercent.toFixed(2)}%`].filter(Boolean).join(' · ')
  const run = d.placed && d.maturity ? Math.max(1, days(d.placed, d.maturity)) : null
  const left = d.maturity ? days(today, d.maturity) : null
  const pct = run && d.placed ? (days(d.placed, today) / run) * 100 : d.status === 'ACTIVE' ? 0 : 100
  const tone = d.status === 'MATURED' ? 'warning' : d.status === 'ACTIVE' ? 'success' : 'default'
  const balance = d.status === 'NO_LEDGER' ? (d.principal == null ? '—' : peso(d.principal)) : peso(d.balance)
  return (
    <AccountCard name={`Open ${name} ${no}`} selected={selected} onOpen={onOpen} actions={actions}
      columns="minmax(220px, 1.5fr) minmax(170px, 1fr) minmax(130px, auto) minmax(150px, auto)">
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Typography variant="subtitle2" component="p">{name}</Typography>
          <Typography variant="body2" component="span" color="text.secondary" sx={tabular}>{no}</Typography>
          <Chip size="small" variant="outlined" label={TD_STATUS[d.status] ?? d.status} color={tone} />
        </Box>
        <Typography variant="body2" color="text.secondary">{facts}</Typography>
      </Box>
      {d.maturity
        ? <CardBar value={d.status === 'ACTIVE' ? pct : 100} tone={d.status === 'MATURED' ? 'warning' : 'success'} label={`${name} ${no} term`}>
            {d.status === 'ACTIVE' && left != null && left > 0 ? `Matures ${fmtDate(d.maturity)} · ${left} ${left === 1 ? 'day' : 'days'} left` : `Matured ${fmtDate(d.maturity)}`}
          </CardBar>
        : <Typography variant="caption" component="p" color="text.secondary">No maturity date</Typography>}
      <CardFigure label="Balance" value={balance} sub={[d.held > 0 && `${peso(d.held)} on hold`, d.accruedInterest && `${peso(d.accruedInterest)} accrued`].filter(Boolean).join(' · ') || undefined} />
      <CardFigure label="Interest at maturity" value={d.estimatedInterest == null ? '—' : peso(d.estimatedInterest)} sub="estimate" />
    </AccountCard>
  )
}

/** Time deposits of the member, read only. The old master row is never closed when a certificate is paid out, so the status is worked out from the ledger. */
export function TimeDepositsTab({ id, teller = false }: { id: Id; teller?: boolean }) {
  const [showClosed, setShowClosed] = useState(false)
  const [open, setOpen] = useState<{ typeCode: number; refNo: number } | null>(null)
  const [placing, setPlacing] = useState(false)
  const [closing, setClosing] = useState<{ d: TimeDeposit; mode: 'PAYOUT' | 'RENEW' } | null>(null)
  const [interestFor, setInterestFor] = useState<TimeDeposit | null>(null)
  const { data, error, isLoading } = useQuery({ queryKey: ['member-time-deposits', id, showClosed], queryFn: () => getTimeDeposits(id.branchCode, id.clientId, showClosed), staleTime: 60_000 })
  if (error) return <Alert severity="error">{(error as Error).message}</Alert>
  if (isLoading) return <Loading what="the time deposits" />
  const isOpen = (d: TimeDeposit) => open?.typeCode === d.typeCode && open.refNo === d.refNo
  const toggle = (d: TimeDeposit) => setOpen(isOpen(d) ? null : { typeCode: d.typeCode, refNo: d.refNo })
  const matured = data?.deposits.filter((d) => d.status === 'MATURED').length ?? 0
  /** The teller's own buttons on a certificate: interest out of a running Lock In, pre-terminate a running one, pay out or renew a matured one. */
  const actionsFor = (d: TimeDeposit) => {
    if (!teller) return undefined
    // only the types the cooperative named Lock In or Short Term are paid out or renewed here
    const handled = d.kind != null
    const b = <>
      {d.status === 'ACTIVE' && d.kind === 'LOCK_IN' && <RightButton code={CASH_VOUCHER} size="small" onClick={() => setInterestFor(d)}>Withdraw interest</RightButton>}
      {d.status === 'ACTIVE' && handled && <RightButton code={CASH_VOUCHER} size="small" color="warning" onClick={() => setClosing({ d, mode: 'PAYOUT' })}>Pre-terminate</RightButton>}
      {d.status === 'MATURED' && handled && <><RightButton code={CASH_VOUCHER} size="small" onClick={() => setClosing({ d, mode: 'PAYOUT' })}>Pay out</RightButton><RightButton code={CASH_VOUCHER} size="small" onClick={() => setClosing({ d, mode: 'RENEW' })}>Renew</RightButton></>}
    </>
    return (d.status === 'ACTIVE' || d.status === 'MATURED') && handled ? b : undefined
  }
  return (
    <>
      <CoMakerNote id={id} />
      <FigureRow end={
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {teller && <RightButton code={CASH_RECEIPT} size="small" variant="outlined" startIcon={<FiPlus />} onClick={() => setPlacing(true)}>Place a time deposit</RightButton>}
          <FormControlLabel control={<Switch size="small" checked={showClosed} onChange={(_, v) => setShowClosed(v)} />} label="Show closed certificates" />
          <AboutNote>
            Interest at maturity is an estimate: the rate over the term on a 30-day month, 360-day year. A renewal also carries a 10.00 certificate fee. A running Lock In pays its
            interest by the year on request (Withdraw interest, from an anniversary on). A matured certificate is paid out or renewed, and a running one pre-terminated (a termination
            charge, and interest at a reduced rate for the days held), only when someone asks for it here; the voucher then waits on the Front Office Disburse tab. The TD Maturities
            tab of the Front Office lists what is due.
          </AboutNote>
        </Box>
      }>
        {data && data.deposits.length > 0 && (
          <>
            <Figure label="Total time deposits" value={peso(data.totalBalance)} />
            <Figure label="Accrued interest" value={data.totalAccrued ? peso(data.totalAccrued) : 'None'} />
            {matured > 0 && <Figure label="Matured, waiting" value={String(matured)} tone="warning" />}
          </>
        )}
      </FigureRow>
      {!data || data.deposits.length === 0 ? <EmptyState icon={<FiInfo />} title="No time deposits" hint="This member has no running time deposit certificates." /> : (
        <CardList label="Time deposits">
          {data.deposits.map((d) => <DepositCard key={`${d.typeCode}-${d.refNo}`} d={d} today={data.asOf} selected={isOpen(d)} onOpen={() => toggle(d)} actions={actionsFor(d)} />)}
        </CardList>
      )}
      {open && <TimeDepositHistory key={`${open.typeCode}-${open.refNo}`} id={id} typeCode={open.typeCode} refNo={open.refNo} onClose={() => setOpen(null)} />}
      {placing && <TimeDepositPlaceDialog clientId={id.clientId} onClose={() => setPlacing(false)} />}
      {interestFor && <TimeDepositInterestDialog clientId={id.clientId} typeCode={interestFor.typeCode} refNo={interestFor.refNo}
        label={`${interestFor.type ?? 'Time deposit'} ${interestFor.certificate ?? interestFor.refNo}`} onClose={() => setInterestFor(null)} />}
      {closing && <TimeDepositCloseDialog clientId={id.clientId} typeCode={closing.d.typeCode} refNo={closing.d.refNo} initialMode={closing.mode}
        label={`${closing.d.type ?? 'Time deposit'} ${closing.d.certificate ?? closing.d.refNo}`} onClose={() => setClosing(null)} />}
    </>
  )
}

function TimeDepositHistory({ id, typeCode, refNo, onClose }: { id: Id; typeCode: number; refNo: number; onClose: () => void }) {
  const [page, setPage] = useState(0)
  const [tx, setTx] = useState<TxKey | null>(null)
  const size = 25
  const { data, error } = useQuery({ queryKey: ['member-td-history', id, typeCode, refNo, page], queryFn: () => getTimeDepositHistory(id.branchCode, id.clientId, typeCode, refNo, page, size) })
  const num = { fontVariantNumeric: 'tabular-nums' } as const
  return (
    <DetailPanel
      title={data ? `${data.deposit.type ?? 'Time deposit'} ${data.deposit.certificate ?? ''}` : 'Time deposit'} onClose={onClose}
      footer={data && data.totalEntries > size ? <>
        <Box sx={{ flex: 1 }} />
        <Button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Newer</Button>
        <Button disabled={(page + 1) * size >= data.totalEntries} onClick={() => setPage((p) => p + 1)}>Older</Button>
      </> : undefined}
    >
        {error && <Alert severity="error">{(error as Error).message}</Alert>}
        {data && data.entries.length === 0 && <Alert severity="info">This certificate has no entries in the ledger.</Alert>}
        {data && data.entries.length > 0 && (
          <Table size="small" aria-label="Time deposit entries">
            <TableHead>
              <TableRow><TableCell>Date</TableCell><TableCell>TR</TableCell><TableCell>Document</TableCell><TableCell>Entry</TableCell><TableCell>Cheque</TableCell><TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell><TableCell align="right">Principal after</TableCell></TableRow>
            </TableHead>
            <TableBody>
              {data.entries.map((e, i) => (
                <TableRow key={`${e.documentNo}-${i}`} {...txRowProps(e, setTx)}>
                  <TableCell>{fmtDate(e.date) ?? '—'}</TableCell><TableCell>{e.transaction ?? `Code ${e.transactionCode}`}</TableCell><TableCell>{e.documentNo ?? '—'}</TableCell><TableCell>{e.eventName}</TableCell>
                  <TableCell>{e.chequeNo ? `${e.chequeNo} · ${e.chequeCleared ? (e.clearedOn ? `cleared ${fmtDate(e.clearedOn)}` : 'cleared') : 'not cleared'}` : ''}</TableCell>
                  <TableCell align="right" sx={{ color: 'error.main', ...num }}>{e.amount < 0 ? peso(-e.amount) : ''}</TableCell><TableCell align="right" sx={num}>{e.amount > 0 ? peso(e.amount) : ''}</TableCell>
                  <TableCell align="right" sx={num}>{e.event === 11 ? peso(e.balanceAfter) : ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      {tx && <TransactionDialog id={id} tx={tx} onClose={() => setTx(null)} />}
    </DetailPanel>
  )
}

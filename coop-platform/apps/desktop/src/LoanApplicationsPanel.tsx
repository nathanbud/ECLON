import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { AccountWithTitle } from './ui/AccountWithTitle'
import { Alert } from './ui/Alert'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { approveLoanApplication, cancelLoanApplication, disapproveLoanApplication, getLoanAppPermissions, getLoanApplication, getLoanApplications, verifyLoanApplication, type LoanApplicationItem } from './api'
import { openLoanApplicationWindow } from './detachedWindow'
import { money } from './FoTransactionForm'
import { Segmented } from './appleUi'
import { glass } from './glass'
import { SURFACE_RADIUS } from './theme'
import { FILTERS, type LoanFilter } from './LoanMenu'
import { LoanStepStatus } from './LoanStepStatus'
import { NetProceedsChoice } from './LoanNetProceeds'
import { notifyError } from './ui/notices'
import { LoadingBlock } from './ui/Loading'
import { DataGrid } from './ui/DataGrid'
import type { GridColumn } from './ui/gridRules'
import { memberNo } from './clients'
import { APPROVED, isReleased, LOAN_SORTS, releaseWords, sortApplications, type LoanSort } from './loanSteps'

const STALE_DAYS = 60

/** The columns of the old system's list of loan applications (pics/design/loanapplication.png); Terms can be shown from Columns. */
const COLUMNS: GridColumn<LoanApplicationItem>[] = [
  { key: 'doc', label: 'Doc No.', value: (r) => r.documentNo, width: 110 },
  { key: 'date', label: 'Date', type: 'date', value: (r) => r.date, width: 110 },
  { key: 'member', label: 'Member ID', value: (r) => memberNo({ branchCode: r.branchCode, clientId: r.clientId }), width: 130 },
  { key: 'name', label: 'Name', value: (r) => r.clientName ?? `Member ${r.clientId}`, width: 220 },
  { key: 'type', label: 'Loan type', value: (r) => r.typeName ?? `Type ${r.typeCode}`, width: 180 },
  { key: 'amount', label: 'Amount', type: 'money', value: (r) => r.amount, width: 130 },
  { key: 'terms', label: 'Terms (months)', type: 'number', value: (r) => r.terms, width: 110, hidden: true },
  { key: 'status', label: 'Status', value: (r) => releaseWords(r) ?? r.statusName, width: 170,
    render: (r) => <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><LoanStepStatus application={r} /><Typography variant="body2" noWrap>{r.statusName}</Typography></Box> },
  { key: 'encoded', label: 'Encoded by', value: (r) => r.encodedByName ?? '', width: 140 },
  { key: 'approved', label: 'Approved by', value: (r) => r.approvedByName ?? '', width: 140 },
  { key: 'ctl', label: 'Control No.', value: (r) => (r.voucherControlNo == null ? '' : String(r.voucherControlNo).padStart(8, '0')), width: 110 },
  { key: 'dept', label: 'Department', value: (r) => r.department ?? '', width: 150 },
]

/**
 * Loan applications waiting for their deductions, to be verified or approved (Loan Module). Approving creates the release voucher, which is released in
 * Front Office > Disbursements, "Loan releases waiting".
 * The server decides who may do which: the encoder cannot verify or approve their own application, the verifier cannot approve it, unless a
 * system administrator has let that person work alone.
 */
/** With `onFilter`, a row of step buttons (All, Deduction, Verification, Approval, each with its count) narrows the list. */
export function LoanApplicationsPanel({ full, filter = 'all', onShowAll, onFilter }: { full?: boolean; filter?: LoanFilter; onShowAll?: () => void; onFilter?: (f: LoanFilter) => void } = {}) {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['loan-applications'], queryFn: getLoanApplications, refetchInterval: 30_000, retry: false })
  const perms = useQuery({ queryKey: ['loan-app-permissions'], queryFn: getLoanAppPermissions, staleTime: 60_000 })
  const [open, setOpen] = useState<LoanApplicationItem | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [disapproving, setDisapproving] = useState(false)
  const [showOlder, setShowOlder] = useState(false)
  const [reason, setReason] = useState('')
  // Always opens newest first; another order lasts while the screen is open.
  const [sort, setSort] = useState<LoanSort>('date-desc')
  // an approved one is asked again every 30 seconds until released, so its release shows while it is open
  const detail = useQuery({ queryKey: ['loan-application', open?.id], queryFn: () => getLoanApplication(open!.id), enabled: !!open,
    refetchInterval: (q) => (q.state.data?.item.status === APPROVED && !isReleased(q.state.data.item) ? 30_000 : false) })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['loan-applications'] }); void qc.invalidateQueries({ queryKey: ['loan-application'] }); void qc.invalidateQueries({ queryKey: ['loan-releases'] }) }
  const verify = useMutation({ mutationFn: (a: LoanApplicationItem) => verifyLoanApplication(a.id), onSuccess: (a) => { setOpen(a); refresh() }, onError: (e) => notifyError((e as Error).message) })
  const cancel = useMutation({
    mutationFn: (a: LoanApplicationItem) => cancelLoanApplication(a.id, reason.trim()),
    onSuccess: () => { setOpen(null); setCancelling(false); setReason(''); setNote('The application was cancelled.'); refresh() },
    onError: (e) => notifyError((e as Error).message),
  })
  const disapprove = useMutation({
    mutationFn: (a: LoanApplicationItem) => disapproveLoanApplication(a.id, reason.trim()),
    onSuccess: () => { setOpen(null); setDisapproving(false); setReason(''); setNote('The application was disapproved.'); refresh() },
    onError: (e) => notifyError((e as Error).message),
  })
  const approve = useMutation({
    mutationFn: (a: LoanApplicationItem) => approveLoanApplication(a.id),
    onSuccess: (r) => { setOpen(null); setNote(`Approved. Release voucher ${r.voucherDocumentNo} was created; the money is released in Front Office > Disbursements, Loan releases waiting.`); refresh() },
    onError: (e) => notifyError((e as Error).message),
  })

  if (list.isLoading) return <LoadingBlock q={list} what="the loan applications waiting" />
  if (list.error) return null // no right to verify or approve loan applications
  const step = FILTERS.find((f) => f.key === filter) ?? FILTERS[0]
  const all = (list.data ?? []).filter(step.test)
  const cutoff = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString().slice(0, 10)
  // an application counts as recent by its last move: released, approved, or else the day it was saved
  const lastMove = (r: LoanApplicationItem) => r.releasedOn ?? r.approvedOn ?? r.date
  const older = all.filter((r) => lastMove(r) < cutoff).length
  const rows = sortApplications(showOlder ? all : all.filter((r) => lastMove(r) >= cutoff), sort)
  const a = detail.data?.item ?? open
  const busy = verify.isPending || approve.isPending || cancel.isPending || disapprove.isPending
  return (
    <Box sx={(t) => ({ p: 1.5, mb: 1.5, ...(full ? {} : { maxHeight: 240, overflow: 'auto' }), ...glass(t) })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
        <Typography variant="overline" sx={{ display: 'block', flex: 1 }} color="text.secondary">
          Loan applications waiting{filter !== 'all' ? ` · ${step.label}` : ''}
        </Typography>
        {filter !== 'all' && onShowAll && !onFilter && <Button size="small" onClick={onShowAll}>Show all waiting</Button>}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1, flexWrap: 'wrap' }}>
        {onFilter && (
          <Segmented label="Show applications at step" value={filter} onChange={onFilter}
            options={FILTERS.map((f) => ({ value: f.key, label: `${f.step} (${(list.data ?? []).filter(f.test).length})` }))} />
        )}
        <TextField select size="small" label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as LoanSort)} sx={{ width: 200, ml: 'auto' }}>
          {LOAN_SORTS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
        </TextField>
      </Box>
      {note && <Alert severity="success" sx={{ mb: 1 }} onClose={() => setNote(null)}>{note}</Alert>}
      {older > 0 && (
        <Box sx={{ py: 0.5 }}>
          <Button size="small" onClick={() => setShowOlder((v) => !v)}>{showOlder ? `Hide ${older} older than ${STALE_DAYS} days` : `Show ${older} older than ${STALE_DAYS} days`}</Button>
        </Box>
      )}
      <DataGrid rows={rows} columns={COLUMNS} rowKey={(r) => String(r.id)} label="Loan applications waiting" maxHeight={full ? 560 : 220}
        storageKey="loan-applications-waiting" exportName="Loan applications waiting"
        onRowClick={(r) => { setOpen(r); setCancelling(false); setDisapproving(false) }}
        rowLabel={(r) => `Open loan application ${r.documentNo} of ${r.clientName ?? `member ${r.clientId}`}`}
        emptyText={filter === 'all' ? 'No recent loan applications are waiting.' : `No recent applications in ${step.label}.`} />
      <Dialog open={!!open} onClose={() => setOpen(null)} fullWidth maxWidth="md">
        <DialogTitle>Loan application {a?.documentNo}</DialogTitle>
        <DialogContent>
          {a && (
            <Box component="section" aria-label="About this application"
              sx={{ border: '1px solid', borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px`, px: 1.5, py: 1.25, mb: 1.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
              <Box component="dl" sx={{ m: 0, flex: 1, minWidth: 280, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', columnGap: 2, rowGap: 1 }}>
                {[
                  ['Member', a.clientName ?? `Member ${a.clientId}`],
                  ['Loan type', a.typeName ?? `Type ${a.typeCode}`],
                  ['Amount', money(a.amount)],
                  ['Terms', `${a.terms} months`],
                  ['Loan ref', String(a.refNo)],
                  ['Status', a.statusName],
                  ['Encoded by', a.encodedByName ?? '—'],
                  ['Approved by', a.approvedByName ?? '—'],
                ].map(([k, v]) => (
                  <Box key={k} sx={{ minWidth: 0 }}>
                    <Typography component="dt" variant="caption" color="text.secondary">{k}</Typography>
                    <Typography component="dd" variant="subtitle2" sx={{ m: 0, fontVariantNumeric: 'tabular-nums' }} noWrap>{v}</Typography>
                  </Box>
                ))}
              </Box>
              <LoanStepStatus application={a} />
            </Box>
          )}
          {a && <NetProceedsChoice applicationId={a.id} />}
          {detail.data?.problems.map((p) => <Alert key={p} severity="warning" sx={{ mb: 1 }}>{p}</Alert>)}
          {detail.isLoading || detail.isError ? <LoadingBlock q={detail} what="the release voucher preview" /> : (
            <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px`, overflow: 'hidden' }}>
            <Table size="small" aria-label="Release voucher preview">
              <TableHead><TableRow><TableCell>Line</TableCell><TableCell>Account</TableCell><TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell></TableRow></TableHead>
              <TableBody>
                {detail.data?.lines.map((l, i) => (
                  <TableRow key={i}>
                    <TableCell>{l.description}</TableCell>
                    <TableCell><AccountWithTitle account={l.account} title={l.title} /></TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.amount > 0 ? money(l.amount) : ''}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.amount < 0 ? money(-l.amount) : ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </Box>
          )}
          {!!detail.data?.history?.length && (
            <Box component="section" aria-label="History" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px`, mt: 1.5, overflow: 'hidden' }}>
              <Typography variant="overline" color="text.secondary" sx={{ display: 'block', px: 1.5, pt: 0.75 }}>History</Typography>
              <Table size="small" aria-label="Who did each step">
                <TableHead><TableRow><TableCell>Step</TableCell><TableCell>By</TableCell><TableCell>When</TableCell></TableRow></TableHead>
                <TableBody>
                  {detail.data.history.map((h, i) => (
                    <TableRow key={i}><TableCell>{h.step}</TableCell><TableCell>{h.by ?? '—'}</TableCell><TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{h.at ?? '—'}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
          {a && releaseWords(a) && <Alert severity={isReleased(a) ? 'success' : 'info'} sx={{ mt: 1.5 }}>{releaseWords(a)}.</Alert>}
          {a?.waitingForDeductions && <Alert severity="info" sx={{ mt: 1.5 }}>This application waits for its deductions. It can be verified once someone who may do the Deduction step fills them in.</Alert>}
          {disapproving && <TextField label="Reason for disapproving" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth size="small" sx={{ mt: 1.5 }} autoFocus />}
          {cancelling && <TextField label="Reason for cancelling" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth size="small" sx={{ mt: 1.5 }} autoFocus />}
          <Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">
            {a?.status === APPROVED
              ? 'This is the release voucher. The money is released in Front Office > Disbursements, Loan releases waiting: the voucher is approved by one person and posted by another.'
              : 'This is the voucher approval will create. You cannot verify or approve an application you encoded, and the verifier cannot approve it.'}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap', '& > :not(style) ~ :not(style)': { ml: 0 } }}>
          {a && !isReleased(a) && !cancelling && !disapproving && <Button variant="outlined" color="error" disabled={busy} onClick={() => setCancelling(true)}>Cancel application</Button>}
          {a && !disapproving && !cancelling && (a.status === 1 || a.status === 2) && <Button variant="outlined" color="error" disabled={busy} onClick={() => setDisapproving(true)}>Disapprove</Button>}
          {a && disapproving && <Button variant="contained" color="error" disabled={busy || !reason.trim()} onClick={() => disapprove.mutate(a)}>Confirm disapprove</Button>}
          {a && cancelling && <Button variant="contained" color="error" disabled={busy || !reason.trim()} onClick={() => cancel.mutate(a)}>Confirm cancel</Button>}
          <Box sx={{ flex: 1 }} />
          <Button variant="outlined" onClick={() => setOpen(null)}>Close</Button>
          {a && <Button variant="outlined" onClick={() => { if (openLoanApplicationWindow({ applicationId: a.id })) setOpen(null) }}>Open step by step</Button>}
          {a?.waitingForDeductions && perms.data?.canDeduct && (
            <Button variant="contained" onClick={() => { if (openLoanApplicationWindow({ branchCode: a.branchCode, clientId: a.clientId, applicationId: a.id })) setOpen(null) }}>Do the deductions</Button>
          )}
          {a?.status === 1 && !a.waitingForDeductions && <Button variant="outlined" disabled={busy} onClick={() => verify.mutate(a)}>Verify</Button>}
          {a && (a.status === 1 || a.status === 2) && !a.waitingForDeductions && <Button variant="contained" disabled={busy || !!detail.data?.problems.length} onClick={() => approve.mutate(a)}>Approve</Button>}
        </DialogActions>
      </Dialog>
    </Box>
  )
}

import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { AccountWithTitle } from './ui/AccountWithTitle'
import { Alert } from './ui/Alert'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { approveLoanRelease, getFoSetup, getLoanRelease, getLoanReleases, postLoanRelease, type AccessRequest, type FoSetup, type LoanReleaseVoucher } from './api'
import { CASH_VOUCHER, mayCreate, typeName } from './tellerRights'
import { RequestAccess } from './ui/RequestAccess'
import { money } from './FoTransactionForm'
import { glass } from './glass'
import { ConfirmButton } from './ui/dialogs'
import { notifyError } from './ui/notices'
import { LoadingBlock } from './ui/Loading'
import { AboutNote } from './appleUi'

/** What the person lacks to approve or post a release (New on Cash Voucher, through front office access and a department), as a request; null when nothing. */
function releaseNeed(setup: FoSetup | undefined): { kind: AccessRequest['kind']; trCode: number | null; what: string } | null {
  if (!setup) return null
  if (!setup.canAccess) return { kind: 'FRONT_OFFICE', trCode: null, what: 'front office access' }
  if (!setup.defaultDept || setup.defaultDept <= 0) return { kind: 'DEPARTMENT', trCode: null, what: 'a department on your account' }
  if (!mayCreate(setup, CASH_VOUCHER)) return { kind: 'TRANSACTION', trCode: CASH_VOUCHER, what: `New on ${typeName(setup, CASH_VOUCHER)} (transaction type ${CASH_VOUCHER})` }
  return null
}

const statusColor = (s: LoanReleaseVoucher['status']) => (s === 'POSTED' ? 'success' : s === 'APPROVED' ? 'info' : 'warning')

/** Loan release vouchers the old system encoded: approve one, then a third person posts it. The server decides who may do which. */
export function LoanReleasePanel() {
  const qc = useQueryClient()
  const { data: setup } = useQuery({ queryKey: ['fo-setup'], queryFn: getFoSetup, staleTime: 5 * 60_000 })
  const need = releaseNeed(setup)
  const list = useQuery({ queryKey: ['loan-releases'], queryFn: getLoanReleases, refetchInterval: 30_000, retry: false })
  const [open, setOpen] = useState<LoanReleaseVoucher | null>(null)
  const detail = useQuery({ queryKey: ['loan-release', open?.year, open?.controlNo], queryFn: () => getLoanRelease(open!.year, open!.controlNo), enabled: !!open })
  const act = useMutation({ meta: { done: (_, v) => ((v as { kind: string }).kind === 'approve' ? 'Release voucher approved. A third person can now post it.' : 'Loan released.') },
    mutationFn: (v: { kind: 'approve' | 'post'; r: LoanReleaseVoucher }) => (v.kind === 'approve' ? approveLoanRelease : postLoanRelease)(v.r.year, v.r.controlNo),
    onSuccess: (d) => { setOpen(d.voucher); void qc.invalidateQueries({ queryKey: ['loan-releases'] }); void qc.invalidateQueries({ queryKey: ['loan-release'] }) },
    onError: (e) => notifyError((e as Error).message),
  })

  if (list.isLoading) return <LoadingBlock q={list} what="the loan releases waiting" />
  if (list.error) return null // no right to see loan releases
  const rows = list.data ?? []
  const v = detail.data?.voucher ?? open
  // the encoder and approver may not take the next step (the server says who, and checks again)
  const notYours = detail.data?.notYours ?? null
  return (
    <Box sx={(t) => ({ p: 1.5, flex: 1, minHeight: 0, overflow: 'auto', ...glass(t) })}>
      <Typography variant="overline" sx={{ display: 'block', mb: 0.75 }} color="text.secondary">Loan releases waiting</Typography>
      {rows.length === 0 && <Typography sx={{ py: 2 }} color="text.secondary">No release vouchers are waiting.</Typography>}
      {rows.map((r) => (
        <Box key={`${r.year}-${r.controlNo}`} onClick={() => { setOpen(r) }} role="button" tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(r) } }}
          sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.9, borderTop: '1px solid', borderColor: 'divider', cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2, bgcolor: 'action.hover' } }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography>{r.clientName ?? `Member ${r.clientId}`} · {money(r.loanAmount)}</Typography>
            <Typography variant="body2" color="text.secondary" noWrap>{r.documentNo} · {r.date} · {r.explanation}</Typography>
          </Box>
          <Chip size="small" variant="outlined" color={statusColor(r.status)} label={r.status === 'WAITING FOR APPROVAL' ? 'Waiting for approval' : r.status === 'APPROVED' ? 'Approved' : 'Posted'} />
        </Box>
      ))}
      <Dialog open={!!open} onClose={() => setOpen(null)} fullWidth maxWidth="md">
        <DialogTitle>Loan release {v?.documentNo}</DialogTitle>
        <DialogContent>
          {v && (
            <Typography sx={{ mb: 1 }} color="text.secondary">
              {v.clientName ?? `Member ${v.clientId}`} · dated {v.date} · encoded by {v.encodedByName ?? v.encodedBy}{v.approvedByName ? ` · approved by ${v.approvedByName}` : ''}
            </Typography>
          )}
          {detail.data?.problems.map((p) => <Alert key={p} severity="warning" sx={{ mb: 1 }}>{p}</Alert>)}
          {detail.isLoading || detail.isError ? <LoadingBlock q={detail} what="the release voucher" /> : (
            <Table size="small">
              <TableHead><TableRow><TableCell>Account</TableCell><TableCell>Ledger</TableCell><TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell></TableRow></TableHead>
              <TableBody>
                {detail.data?.lines.map((l) => (
                  <TableRow key={l.seq}>
                    <TableCell><AccountWithTitle account={l.account} title={l.title} /></TableCell>
                    <TableCell>{l.slc ? `${l.slc}/${l.slt}/${l.refNo} (event ${l.event})` : '—'}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.amount > 0 ? money(l.amount) : ''}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.amount < 0 ? money(-l.amount) : ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {!need && notYours && (v?.status === 'WAITING FOR APPROVAL' || v?.status === 'APPROVED') && <Alert severity="info" sx={{ mt: 1 }}>{notYours}</Alert>}
          {need && (v?.status === 'WAITING FOR APPROVAL' || v?.status === 'APPROVED') && (
            <Alert severity="info" sx={{ mt: 1 }}>
              You are not granted to {v.status === 'APPROVED' ? 'post' : 'approve'} loan releases: it needs {need.what}. Request it, and an administrator decides.
              <RequestAccess kind={need.kind} trCode={need.trCode} what={need.what} />
            </Alert>
          )}
          <AboutNote sx={{ mt: 1 }}>
            The person who encoded a voucher cannot approve it, and the approver cannot post it. Posting writes the loan ledger entries dated today.
          </AboutNote>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(null)}>Close</Button>
          {v?.status === 'WAITING FOR APPROVAL' && <Button variant="contained" disabled={act.isPending || !!need || !!notYours || !!detail.data?.problems.length} onClick={() => act.mutate({ kind: 'approve', r: v })}>Approve</Button>}
          {v?.status === 'APPROVED' && (
            <ConfirmButton variant="contained" color="success" disabled={act.isPending || !!need || !!notYours || !!detail.data?.problems.length} onConfirm={() => act.mutate({ kind: 'post', r: v })} title="Post the loan release?"
              message={<>It releases the loan of <b>{money(v.loanAmount)}</b> to {v.clientName ?? `client ${v.clientId}`} and writes the loan ledger entries dated today. This cannot be edited afterwards.</>}>Post release</ConfirmButton>
          )}
        </DialogActions>
      </Dialog>
    </Box>
  )
}

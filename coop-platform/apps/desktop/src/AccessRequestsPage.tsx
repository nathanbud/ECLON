import { Box, Button, Chip, Dialog, MenuItem, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { notifyError } from './ui/notices'
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { useState } from 'react'
import { decideAccessRequest, getAccessRequests, type AccessRequest } from './api'
import { getDepartments } from './api/departments'
import { roleLabel } from './userRoles'
import { Hinted, PageTitle, ReasonDialog } from './appleUi'
import { appBackground, glass } from './glass'
import { fmtDate } from './profile/format'
import { useMe } from './session'
import { BusyArea, LoadingRow } from './ui/Loading'
import { labelOf } from './ui/labels'

const when = (iso: string | null) => (iso ? `${fmtDate(iso)} ${iso.slice(11, 16)}` : '')
const STATUS_COLOR: Record<AccessRequest['status'], 'default' | 'success' | 'error' | 'warning'> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'error', CANCELLED: 'default' }

/**
 * Whether approving a cash drawer gives a teller number: the person has none, or theirs is not one of the cooperative's drawers (the server then
 * suggests a free drawer instead of their number).
 */
const needsNumber = (r: AccessRequest) => r.kind === 'DRAWER' && (r.tellerNumber <= 0 || r.suggestedNumber !== r.tellerNumber)

/** What approving changes, in words, before it is done. */
function willChange(r: AccessRequest, number: string): string {
  if (r.kind === 'TRANSACTION') return `${r.name || r.username} gets New on this transaction type, and nothing else.`
  if (r.kind === 'FRONT_OFFICE') return `${r.name || r.username} gets front office access switched on, and nothing else.`
  if (r.kind === 'ROLE') return `${r.name || r.username} gets the role chosen above, as Settings > Users > Roles gives it, and nothing else.`
  if (r.kind === 'DEPARTMENT') return `${r.name || r.username} gets the department chosen above; every entry they make carries it.`
  const parts: string[] = []
  if (needsNumber(r)) parts.push(r.tellerNumber > 0 ? `teller number ${number || '?'} (their ${r.tellerNumber} is not a cash drawer)` : `teller number ${number || '?'}`)
  if (!/teller|cashier/i.test(r.assignment ?? '')) parts.push(`Teller added to the current assignment (now ${r.assignment || 'none'})`)
  return parts.length ? `${r.name || r.username} gets ${parts.join(' and ')}.` : 'The person already has a cash drawer; approving changes nothing.'
}

/**
 * Settings > Users and Access > Access requests: what people asked for from where they found it missing (New on a transaction type, a cash drawer),
 * with their reason. An administrator other than the requester approves, which applies exactly that and is audited, or rejects with a reason the
 * requester sees. An administrator's own account needs a super administrator. Waiting requests are also in the Inbox.
 */
export default function AccessRequestsPage() {
  const me = useMe()
  const qc = useQueryClient()
  const [status, setStatus] = useState<'PENDING' | 'DECIDED'>('PENDING')
  const q = useQuery({ queryKey: ['access-requests', status], queryFn: () => getAccessRequests(status), placeholderData: keepPreviousData, refetchInterval: 30_000 })
  const [approving, setApproving] = useState<AccessRequest | null>(null)
  const [rejecting, setRejecting] = useState<AccessRequest | null>(null)
  const [number, setNumber] = useState('')
  const [note, setNote] = useState('')
  const [dept, setDept] = useState('')
  const [role, setRole] = useState('')
  const depts = useQuery({ queryKey: ['departments'], queryFn: getDepartments, enabled: approving?.kind === 'DEPARTMENT' })
  const done = () => { setApproving(null); setRejecting(null); setNote(''); void qc.invalidateQueries({ queryKey: ['access-requests'] }); void qc.invalidateQueries({ queryKey: ['inbox'] }) }
  const decide = useMutation({
    mutationFn: (v: { r: AccessRequest; approve: boolean; note: string | null }) =>
      decideAccessRequest(v.r.id, v.approve, v.note, needsNumber(v.r) ? Number(number) || null : null, v.r.kind === 'DEPARTMENT' && v.approve ? Number(dept) || null : null, v.r.kind === 'ROLE' && v.approve ? role || null : null),
    meta: { done: (d: unknown) => ((d as AccessRequest).status === 'APPROVED' ? `Approved: ${(d as AccessRequest).applied}.` : 'Rejected. The person sees why.') },
    onSuccess: done,
    onError: notifyError,
  })
  const rows = q.data ?? []
  const own = (r: AccessRequest) => r.username.toLowerCase() === me.username.toLowerCase()

  return (
    <Box sx={{ ...appBackground, minHeight: '100%', p: 3 }}>
      <PageTitle title="Access requests">
        People ask here for a right they found missing (New on a transaction type, a cash drawer, a department, front office access, a role), with their reason. Approving gives exactly that
        and nothing else, and is kept in the audit log; a rejection needs a reason, which the person sees. You cannot decide your own request, and an
        administrator&apos;s request needs a super administrator.
      </PageTitle>
      <Box sx={(t) => ({ ...glass(t), p: 2 })}>
        <ToggleButtonGroup exclusive size="small" value={status} onChange={(_, v) => { if (v) setStatus(v) }} aria-label="Which requests" sx={{ mb: 1.5 }}>
          <ToggleButton value="PENDING">Waiting</ToggleButton>
          <ToggleButton value="DECIDED">Decided</ToggleButton>
        </ToggleButtonGroup>
        <BusyArea busy={q.isFetching && !q.isLoading}>
          <Table size="small" aria-label="Access requests">
            <TableHead>
              <TableRow><TableCell>Person</TableCell><TableCell>Asks for</TableCell><TableCell>Reason</TableCell><TableCell>Asked</TableCell><TableCell>{status === 'PENDING' ? '' : 'Decision'}</TableCell></TableRow>
            </TableHead>
            <TableBody>
              <LoadingRow q={q} what="the access requests" />
              {q.isSuccess && rows.length === 0 && (
                <TableRow><TableCell colSpan={5}><Typography color="text.secondary">{status === 'PENDING' ? 'Nothing is waiting.' : 'Nothing was decided in the last requests.'}</Typography></TableCell></TableRow>
              )}
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Typography sx={{ fontWeight: 500 }}>{r.name || r.username}</Typography>
                    <Typography variant="body2" color="text.secondary">{r.username} · {labelOf(r.level ?? 'USER')}</Typography>
                  </TableCell>
                  <TableCell>{r.what}</TableCell>
                  <TableCell sx={{ maxWidth: 320 }}>{r.reason}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(r.requestedAt)}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {r.status === 'PENDING' ? (
                      own(r) ? <Typography variant="body2" color="text.secondary">Your own: another administrator decides it</Typography> : <>
                        <Button size="small" color="inherit" onClick={() => { setNote(''); setRejecting(r) }}>Reject…</Button>
                        <Button size="small" variant="contained" onClick={() => { setNumber(needsNumber(r) && r.suggestedNumber > 0 ? String(r.suggestedNumber) : ''); setDept(''); setRole(r.roles?.length === 1 ? r.roles[0] : ''); setNote(''); setApproving(r) }}>Approve…</Button>
                      </>
                    ) : (
                      <Box sx={{ textAlign: 'right' }}>
                        <Chip size="small" variant="outlined" color={STATUS_COLOR[r.status]} label={labelOf(r.status)} />
                        <Typography variant="body2" color="text.secondary">{r.decidedBy} · {when(r.decidedAt)}{r.applied ? ` · ${r.applied}` : r.note ? ` · ${r.note}` : ''}</Typography>
                      </Box>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </BusyArea>
      </Box>

      <Dialog open={!!approving} onClose={decide.isPending ? undefined : () => setApproving(null)} fullWidth maxWidth="xs" aria-labelledby="approve-title">
        <DialogTitle id="approve-title">Approve access request</DialogTitle>
        {approving && (
          <form onSubmit={(e) => { e.preventDefault(); decide.mutate({ r: approving, approve: true, note: note.trim() || null }) }}>
            <DialogContent sx={{ display: 'grid', gap: 1.5, pt: 1 }}>
              <Typography><b>{approving.what}</b> for {approving.name || approving.username}.</Typography>
              <Typography variant="body2" color="text.secondary">Their reason: {approving.reason}</Typography>
              {needsNumber(approving) && (
                <Hinted tip="A drawer added in Settings > Front Office > Cash and Tellers that nobody else of the branch holds. The lowest free one is suggested.">
                  <TextField required label="Teller number" value={number} onChange={(e) => setNumber(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} />
                </Hinted>
              )}
              {approving.kind === 'DEPARTMENT' && (
                <TextField select required label="Department" value={dept} onChange={(e) => setDept(e.target.value)}>
                  {(depts.data?.departments ?? []).filter((x) => !x.disabled).map((x) => <MenuItem key={x.id} value={String(x.id)}>{x.id} · {x.name}</MenuItem>)}
                </TextField>
              )}
              {approving.kind === 'ROLE' && (
                <TextField select required label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
                  {(approving.roles ?? []).map((x) => <MenuItem key={x} value={x}>{roleLabel(x)}</MenuItem>)}
                </TextField>
              )}
              <Typography>{willChange(approving, number)}</Typography>
              <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
              <Button color="inherit" onClick={() => setApproving(null)} disabled={decide.isPending}>Cancel</Button>
              <Button type="submit" variant="contained" disabled={decide.isPending || (needsNumber(approving) && !(Number(number) > 0)) || (approving.kind === 'DEPARTMENT' && !dept) || (approving.kind === 'ROLE' && !role)}>Approve</Button>
            </DialogActions>
          </form>
        )}
      </Dialog>

      <ReasonDialog
        open={!!rejecting} title="Reject access request" confirm="Reject" danger busy={decide.isPending} error={null}
        intro={rejecting ? `${rejecting.what} for ${rejecting.name || rejecting.username}. They see your reason and can ask again.` : undefined}
        onCancel={() => setRejecting(null)} onConfirm={(reason) => rejecting && decide.mutate({ r: rejecting, approve: false, note: reason })}
      />
    </Box>
  )
}

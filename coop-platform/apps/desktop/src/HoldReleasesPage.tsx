import { Box, Button, Chip, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { approveHoldRelease, askHoldRelease, getHoldReleases, rejectHoldRelease, withdrawHoldRelease, type HoldRelease } from './api'
import { PageTitle, ReasonDialog, SearchField } from './appleUi'
import { DatabaseChangeNotice } from './DatabaseChangeNotice'
import { appBackground, glass } from './glass'
import { fmtDate } from './profile/format'
import { ConfirmButton } from './ui/dialogs'
import { money, tabular } from './ui/format'
import { BusyArea, LoadingRow } from './ui/Loading'
import { notifyError } from './ui/notices'

const STATE: Record<HoldRelease['state'], { label: string; color: 'default' | 'success' | 'warning' | 'info' }> = {
  HELD: { label: 'Loan not paid yet', color: 'default' },
  WRITTEN_OFF: { label: 'Loan written off', color: 'default' },
  READY: { label: 'Loan paid', color: 'success' },
  PENDING: { label: 'Waiting for approval', color: 'warning' },
  RELEASED: { label: 'Released', color: 'default' },
}

type Asking = { row: HoldRelease; what: 'ask' | 'reject' | 'withdraw' }

const DIALOG: Record<Asking['what'], { title: string; confirm: string; intro: string }> = {
  ask: { title: 'Ask to release the hold', confirm: 'Ask to release', intro: 'Another person with the loan Approval step approves it; the amount stays on hold until then.' },
  reject: { title: 'Reject the release', confirm: 'Reject', intro: 'The amount stays on hold. The person who asked sees your reason and can ask again.' },
  withdraw: { title: 'Withdraw the request', confirm: 'Withdraw', intro: 'The amount stays on hold. It can be asked for again.' },
}

const person = (name: string | null, id: number) => name || `Member ${id}`

/**
 * Loans > Co-maker holds: the amounts on hold on co-makers' accounts and releasing them once the loan is paid. One person asks with a reason, another
 * with the loan Approval step decides; the server checks the loan and the rights again each time.
 */
export default function HoldReleasesPage() {
  const qc = useQueryClient()
  const [released, setReleased] = useState(false)
  const [text, setText] = useState('')
  const [find, setFind] = useState('')
  useEffect(() => { const t = setTimeout(() => setFind(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const q = useQuery({ queryKey: ['hold-releases', released, find], queryFn: () => getHoldReleases(released, find), placeholderData: keepPreviousData, refetchInterval: 30_000, retry: false })
  const [asking, setAsking] = useState<Asking | null>(null)
  // the amounts on hold are also on the member's accounts and in the loan application
  const refresh = () => {
    for (const k of ['hold-releases', 'inbox', 'comaker-notice', 'comaker-accounts', 'member-shares', 'member-savings', 'member-time-deposits', 'teller-shares', 'teller-savings'])
      void qc.invalidateQueries({ queryKey: [k] })
  }
  const approve = useMutation({ mutationFn: (r: HoldRelease) => approveHoldRelease(r.requestId!), onSuccess: refresh, onError: (e) => { notifyError(e); refresh() },
    meta: { done: (r: unknown) => `Released: ${money((r as HoldRelease).amount)} of ${person((r as HoldRelease).name, (r as HoldRelease).clientId)} is free again.` } })
  const send = useMutation({
    mutationFn: ({ row, what, reason }: Asking & { reason: string }) =>
      what === 'ask' ? askHoldRelease(row.id, reason) : what === 'reject' ? rejectHoldRelease(row.requestId!, reason) : withdrawHoldRelease(row.requestId!, reason),
    meta: { done: (_: unknown, v: unknown) => ({ ask: 'Asked. Another person with the Approval step approves it.', reject: 'Rejected. The person who asked sees why.', withdraw: 'Request withdrawn.' })[(v as Asking).what] },
    onSuccess: () => { setAsking(null); refresh() }, onError: notifyError,
  })
  const busy = approve.isPending || send.isPending
  const rows = q.data?.rows ?? []

  return (
    <Box component="main" sx={(t) => ({ background: appBackground(t), minHeight: 'calc(100dvh - 44px)', p: 3 })}>
      <PageTitle title="Co-maker holds">
        The amounts on hold on co-makers&apos; share capital, savings and time deposits. Once the loan is paid, one person asks for the release and another with the loan Approval step
        approves it. The whole amount is freed at once; no money moves. A hold stays while the loan has principal to pay, or when the loan was written off.
      </PageTitle>
      {q.data && !q.data.setUp && <DatabaseChangeNotice>Releasing holds is not set up in this database yet.</DatabaseChangeNotice>}
      <Box sx={(t) => ({ ...glass(t), p: 2 })}>
        <Box sx={{ display: 'flex', gap: 1.5, mb: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
          <ToggleButtonGroup exclusive size="small" value={released} onChange={(_, v) => { if (v !== null) setReleased(v) }} aria-label="Which holds">
            <ToggleButton value={false}>On hold</ToggleButton>
            <ToggleButton value={true}>Released</ToggleButton>
          </ToggleButtonGroup>
          <SearchField value={text} onChange={setText} placeholder="Co-maker or borrower" />
        </Box>
        <BusyArea busy={q.isPlaceholderData}>
          <Table size="small" aria-label="Co-maker holds">
            <TableHead>
              <TableRow>
                <TableCell>Co-maker</TableCell><TableCell align="right">On hold</TableCell><TableCell>Loan</TableCell>
                <TableCell align="right">Loan still owes</TableCell><TableCell>Status</TableCell><TableCell><Box component="span" sx={{ position: 'absolute', clip: 'rect(0 0 0 0)' }}>Actions</Box></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              <LoadingRow q={q} what="the co-maker holds" />
              {q.isSuccess && q.data.setUp && rows.length === 0 && (
                <TableRow><TableCell colSpan={6}><Typography color="text.secondary">{find ? 'No hold matches this search.' : released ? 'No hold has been released yet.' : 'Nothing is on hold for a co-maker.'}</Typography></TableCell></TableRow>
              )}
              {rows.map((r) => {
                const who = person(r.name, r.clientId)
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Typography sx={{ fontWeight: 500 }}>{who}</Typography>
                      <Typography variant="body2" color="text.secondary">{r.accountType ?? 'Account'} {r.refNo}</Typography>
                    </TableCell>
                    <TableCell align="right" sx={tabular}>{money(r.amount)}</TableCell>
                    <TableCell>
                      <Typography>{person(r.borrower, r.borrowerId)}</Typography>
                      <Typography variant="body2" color="text.secondary">{r.loanType ?? 'Loan'} #{r.loanRefNo}</Typography>
                    </TableCell>
                    <TableCell align="right" sx={tabular}>{money(r.outstanding)}</TableCell>
                    <TableCell sx={{ maxWidth: 300 }}>
                      <Chip size="small" variant="outlined" color={STATE[r.state].color} label={STATE[r.state].label} />
                      {r.requestedBy && <Typography variant="body2" color="text.secondary">Asked by {r.requestedBy}, {fmtDate(r.requestedAt!)}: {r.reason}</Typography>}
                      {r.state === 'RELEASED' && <Typography variant="body2" color="text.secondary">Approved by {r.decidedBy}, {fmtDate(r.decidedAt!)}</Typography>}
                      {r.rejectedWhy && <Typography variant="body2" color="text.secondary">Last request rejected: {r.rejectedWhy}</Typography>}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {r.state === 'READY' && <Button size="small" variant="outlined" disabled={busy} aria-label={`Ask to release, ${who}`} onClick={() => setAsking({ row: r, what: 'ask' })}>Ask to release…</Button>}
                      {r.state === 'PENDING' && r.mine && <Button size="small" color="inherit" disabled={busy} aria-label={`Withdraw, ${who}`} onClick={() => setAsking({ row: r, what: 'withdraw' })}>Withdraw…</Button>}
                      {r.state === 'PENDING' && !r.mine && q.data?.canApprove && <>
                        <Button size="small" color="inherit" disabled={busy} aria-label={`Reject, ${who}`} onClick={() => setAsking({ row: r, what: 'reject' })}>Reject…</Button>
                        <ConfirmButton size="small" variant="contained" disabled={busy} aria-label={`Approve, ${who}`} title="Release this hold?" confirmLabel="Release"
                          message={`${money(r.amount)} on ${r.accountType ?? 'account'} ${r.refNo} of ${who} becomes free to withdraw. It cannot be put back on hold for this loan.`}
                          onConfirm={() => approve.mutate(r)}>Approve…</ConfirmButton>
                      </>}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </BusyArea>
        {q.data?.more && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Only the first {rows.length} are shown. Search for a name or member number to find the others.</Typography>}
      </Box>
      <ReasonDialog open={!!asking} title={asking ? DIALOG[asking.what].title : ''} confirm={asking ? DIALOG[asking.what].confirm : ''} danger={asking?.what === 'reject'} busy={send.isPending} error={null}
        intro={asking ? `${money(asking.row.amount)} of ${person(asking.row.name, asking.row.clientId)}. ${DIALOG[asking.what].intro}` : undefined}
        onCancel={() => setAsking(null)} onConfirm={(reason) => asking && send.mutate({ ...asking, reason })} />
    </Box>
  )
}

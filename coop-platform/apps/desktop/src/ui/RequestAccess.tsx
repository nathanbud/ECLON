import { Box, Button, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useContext, useEffect, useRef, useState } from 'react'
import { FiSend } from 'react-icons/fi'
import { askAccess, cancelAccessRequest, getMyAccessRequests, type AccessRequest } from '../api'
import { ReasonDialog } from '../appleUi'
import { fmtDate } from '../profile/format'
import { notify, notifyError } from './notices'
import { SessionCtx } from '../sessionContext'

/** 12/04/2026 09:05 */
const when = (iso: string | null) => (iso ? `${fmtDate(iso)} ${iso.slice(11, 16)}` : '')

/**
 * Asks an administrator for one entitlement the person lacks, where they found out they lack it (the teller window's notices). One open request per
 * entitlement: while it waits this says so (with Withdraw); a rejection shows who and why, and it can be asked again. When it is approved, the
 * window reads the person's rights again (fo-setup) so what was locked opens without signing out.
 */
export function RequestAccess({ kind, trCode = null, roles = null, what, onAsking, onSent, inline = false }: {
  kind: AccessRequest['kind']; trCode?: number | null; what: string
  /** For a ROLE request, the roles the refusal named. */
  roles?: string[] | null
  /** Told when the request dialog opens and closes (the refusal pop-up steps aside meanwhile). */
  onAsking?: (open: boolean) => void
  /** Called once the request is sent. */
  onSent?: () => void
  /** Sits at the end of a row (no space above, the button's words only). */
  inline?: boolean
}) {
  const qc = useQueryClient()
  const mine = useQuery({
    queryKey: ['my-access-requests'], queryFn: getMyAccessRequests, retry: false,
    // look again while one waits, so an approval opens the window by itself
    refetchInterval: (q) => ((q.state.data ?? []).some((r) => r.status === 'PENDING') ? 20_000 : false),
  })
  const latest = (mine.data ?? []).find((r) => r.kind === kind && (kind !== 'TRANSACTION' || r.trCode === trCode) && (kind !== 'ROLE' || r.roles?.join() === roles?.join()))
  const [asking, setAskingState] = useState(false)
  const setAsking = (open: boolean) => { setAskingState(open); onAsking?.(open) }

  // a request seen waiting and now approved: read the rights again and say so
  const was = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (was.current === 'PENDING' && latest?.status === 'APPROVED') {
      notify(`Approved by ${latest.decidedBy}: ${latest.what}.`)
      void qc.invalidateQueries({ queryKey: ['fo-setup'] })
    }
    was.current = latest?.status
  }, [latest?.status, latest?.decidedBy, latest?.what, qc])

  const send = useMutation({
    mutationFn: (reason: string) => askAccess(kind, trCode, reason, roles),
    meta: { done: 'Sent. It is in the administrators’ Inbox; this changes by itself once it is decided.' },
    onSuccess: () => { setAsking(false); void qc.invalidateQueries({ queryKey: ['my-access-requests'] }); onSent?.() },
  })
  const withdraw = useMutation({
    mutationFn: (id: number) => cancelAccessRequest(id),
    meta: { done: 'Request withdrawn.' },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-access-requests'] }) },
    onError: notifyError,
  })

  // a super administrator has every right: nothing to ask for (a request left from before can still be withdrawn below)
  const superAdmin = useContext(SessionCtx)?.roles.some((r) => r.replace('ROLE_', '') === 'SUPERADMIN') ?? false
  if (superAdmin && latest?.status !== 'PENDING') return null
  if (latest?.status === 'PENDING') {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: inline ? 0 : 0.5 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{inline ? 'Requested, waiting' : `Requested ${when(latest.requestedAt)}, waiting for an administrator.`}</Typography>
        <Button size="small" color="inherit" disabled={withdraw.isPending} onClick={() => withdraw.mutate(latest.id)}>Withdraw</Button>
      </Box>
    )
  }
  return (
    <Box sx={{ mt: inline ? 0 : 0.5 }}>
      {latest?.status === 'REJECTED' && (
        <Typography variant="body2" sx={{ mb: 0.5 }}>Rejected by {latest.decidedBy}{latest.note ? `: ${latest.note}` : ''}. You can ask again.</Typography>
      )}
      <Button size="small" variant="outlined" color="inherit" startIcon={<FiSend />} onClick={() => setAsking(true)} aria-label={`Request access: ${what}`}>
        {latest?.status === 'REJECTED' ? 'Ask again' : 'Request access'}
      </Button>
      <ReasonDialog
        open={asking} title="Request access" confirm="Send request" busy={send.isPending} error={send.error ? (send.error as Error).message : null}
        intro={`You are asking for ${what}. An administrator other than you approves or rejects it; it shows in their Inbox.`}
        onCancel={() => setAsking(false)} onConfirm={(reason) => send.mutate(reason)}
      />
    </Box>
  )
}

import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, MenuItem, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { approveFoOverrideHere, askFoOverride, decideFoOverride, getFoOverrideForDraft, getFoOverridesPending, getOverrideApprovers, type FoOverride } from './api'
import { money } from './FoTransactionForm'
import { notify, notifyError } from './ui/notices'
import { glass } from './glass'

/** For a supervisor: requests waiting for a decision. A supervisor cannot decide their own request (the server enforces it). */
export function OverridesCard() {
  const qc = useQueryClient()
  const pending = useQuery({ queryKey: ['fo-overrides-pending'], queryFn: getFoOverridesPending, refetchInterval: 20_000 })
  const [rejecting, setRejecting] = useState<FoOverride | null>(null)
  const [note, setNote] = useState('')
  const decide = useMutation({
    mutationFn: (v: { o: FoOverride; approve: boolean; note: string }) => decideFoOverride(v.o.id, v.approve, v.note),
    onSuccess: () => { setRejecting(null); setNote(''); void qc.invalidateQueries({ queryKey: ['fo-overrides-pending'] }); void qc.invalidateQueries({ queryKey: ['fo-pulse'] }) },
    onError: (e) => notifyError((e as Error).message),
  })
  const rows = pending.data ?? []
  if (rows.length === 0) return null
  return (
    <Box sx={(t) => ({ p: 1.5, flexShrink: 0, ...glass(t) })}>
      <Typography variant="overline" sx={{ display: 'block', mb: 0.75 }} color="text.secondary">Waiting for your approval</Typography>
      {rows.map((o) => (
        <Box key={o.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography>{o.description}</Typography>
            <Typography variant="body2" color="text.secondary">
              {o.requestedBy} · {o.requestedAt} · {money(o.amount)}{o.limitAmount ? ` against a limit of ${money(o.limitAmount)}` : ''}{o.askedOf ? ' · sent to you' : ''}
            </Typography>
          </Box>
          <Button size="small" variant="contained" disabled={decide.isPending} onClick={() => decide.mutate({ o, approve: true, note: '' })}>Approve</Button>
          <Button size="small" color="inherit" disabled={decide.isPending} onClick={() => { setRejecting(o); setNote('') }}>Reject</Button>
        </Box>
      ))}
      <Dialog open={!!rejecting} onClose={() => setRejecting(null)} fullWidth maxWidth="xs">
        <DialogTitle>Reject this request?</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 1.5 }}>{rejecting?.description}</DialogContentText>
          <TextField autoFocus fullWidth size="small" label="Reason" value={note} onChange={(e) => setNote(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejecting(null)}>Cancel</Button>
          <Button color="error" variant="contained" disabled={note.trim().length < 3 || decide.isPending} onClick={() => rejecting && decide.mutate({ o: rejecting, approve: false, note: note.trim() })}>Reject</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

/** Something a supervisor has to allow, as the teller checks return it (savings withdrawals and the like). */
export interface OverrideNeed { kind: string; title: string; description: string; amount: number; limit: number | null; status: string }

const waiting = (n: OverrideNeed) => n.status !== 'APPROVED'

/**
 * For the teller, under what a supervisor has to allow: send the request to a named supervisor (it pops up on their screen) or to any supervisor, or
 * have a supervisor who is at the window allow it here with their own username and password. Only supervisors who may allow the amount are offered.
 * onChanged runs after each step, so the caller checks again. ask replaces the plain request for a screen whose server makes it (cheque returns, time deposit rates).
 */
export function SupervisorAsk({ needs, onChanged, ask }: { needs: OverrideNeed[]; onChanged: () => void; ask?: (askedOf: string | null) => Promise<FoOverride[]> }) {
  const open = needs.filter(waiting)
  const amount = Math.max(0, ...open.map((n) => n.amount))
  const approvers = useQuery({ queryKey: ['override-approvers', amount], queryFn: () => getOverrideApprovers(amount), enabled: open.length > 0 && amount > 0, staleTime: 60_000 })
  const [to, setTo] = useState('')
  const [here, setHere] = useState(false)
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  if (open.length === 0) return null

  // a screen with its own way of asking (a cheque return, a time deposit rate) passes it in; the rest ask for each need
  const askAll = async (askedOf: string | null) => {
    if (ask) return ask(askedOf)
    const made: FoOverride[] = []
    for (const n of open) made.push(await askFoOverride({ draftId: null, kind: n.kind, description: n.description, amount: n.amount, limitAmount: n.limit, askedOf }))
    return made
  }
  const send = async () => {
    setBusy(true)
    try {
      await askAll(to || null)
      notify(to ? `Sent to ${to}. It shows on their screen.` : 'Sent to the supervisors.')
      onChanged()
    } catch (e) { notifyError(e) } finally { setBusy(false) }
  }
  const allowHere = async () => {
    setBusy(true)
    try {
      for (const o of await askAll(null)) await approveFoOverrideHere(o.id, user.trim(), password)
      setHere(false); setPassword('')
      notify(`Allowed by ${user.trim()}.`)
      onChanged()
    } catch (e) { notifyError(e) } finally { setBusy(false) }
  }
  const list = approvers.data ?? []
  const pending = open.some((n) => n.status === 'PENDING')
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      <TextField
        select label="Send to" value={to} onChange={(e) => setTo(e.target.value)} sx={{ minWidth: 200, flex: 1 }}
        helperText={approvers.isSuccess && list.length === 0 ? 'No supervisor of this branch may allow this amount.' : undefined}
      >
        <MenuItem value="">Any supervisor</MenuItem>
        {list.map((a) => <MenuItem key={a.username} value={a.username}>{a.name || a.username} ({a.username}) · {a.kind}</MenuItem>)}
      </TextField>
      <Button variant="outlined" disabled={busy} onClick={() => void send()}>{pending ? 'Send again' : 'Send request'}</Button>
      <Button variant="text" disabled={busy} onClick={() => { setUser(to); setPassword(''); setHere(true) }}>Supervisor is here</Button>
      <Dialog open={here} onClose={busy ? undefined : () => setHere(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Allow at this window</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 1.5 }}>The supervisor types their own username and password. It is recorded as allowed by them at your window.</DialogContentText>
          <Box component="form" id="allow-here" onSubmit={(e) => { e.preventDefault(); void allowHere() }} sx={{ display: 'grid', gap: 1.5 }}>
            <TextField autoFocus label="Supervisor's username" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" />
            <TextField label="Supervisor's password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setHere(false)} disabled={busy}>Cancel</Button>
          <Button type="submit" form="allow-here" variant="contained" disabled={busy || !user.trim() || !password}>Allow</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

/**
 * On a supervisor's screen, wherever they are in the app: a request a teller sent to them by name pops up, to allow or reject at once. Later hides it
 * for now (it stays on the Front Office page). The window also asks for attention in the taskbar when the app is behind other windows.
 */
export function OverridePopup({ username }: { username: string }) {
  const qc = useQueryClient()
  const pending = useQuery({ queryKey: ['fo-overrides-pending'], queryFn: getFoOverridesPending, refetchInterval: 8_000, retry: false })
  const [later, setLater] = useState<number[]>([])
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const mine = (pending.data ?? []).filter((o) => o.askedOf && o.askedOf.toLowerCase() === username.toLowerCase() && !later.includes(o.id))
  const o = mine[0]
  const shown = o?.id
  useEffect(() => { if (shown != null) void flashWindow() }, [shown])
  const decide = useMutation({
    mutationFn: (v: { approve: boolean; note: string }) => decideFoOverride(o!.id, v.approve, v.note),
    onSuccess: (_, v) => { setRejecting(false); setNote(''); notify(v.approve ? 'Allowed. The teller can go on.' : 'Rejected. The teller is told why.'); void qc.invalidateQueries({ queryKey: ['fo-overrides-pending'] }) },
    onError: (e) => notifyError((e as Error).message),
  })
  if (!o) return null
  return (
    <Dialog open onClose={() => setLater((l) => [...l, o.id])} maxWidth="xs" fullWidth aria-labelledby="override-popup-title">
      <DialogTitle id="override-popup-title">{o.requestedBy} asks you to allow</DialogTitle>
      <DialogContent>
        <Typography variant="h5" component="p" sx={{ mb: 1, fontVariantNumeric: 'tabular-nums' }}>{money(o.amount)}</Typography>
        <Typography sx={{ mb: 0.5 }}>{o.description}</Typography>
        <Typography variant="body2" color="text.secondary">{o.requestedAt}{o.limitAmount ? ` · their limit ${money(o.limitAmount)}` : ''}</Typography>
        {rejecting && <TextField autoFocus fullWidth label="Reason for rejecting" value={note} onChange={(e) => setNote(e.target.value)} sx={{ mt: 2 }} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setLater((l) => [...l, o.id])} disabled={decide.isPending}>Later</Button>
        {rejecting
          ? <Button color="error" variant="contained" disabled={note.trim().length < 3 || decide.isPending} onClick={() => decide.mutate({ approve: false, note: note.trim() })}>Reject</Button>
          : <>
            <Button color="inherit" disabled={decide.isPending} onClick={() => setRejecting(true)}>Reject…</Button>
            <Button variant="contained" disabled={decide.isPending} onClick={() => decide.mutate({ approve: true, note: '' })}>Allow</Button>
          </>}
      </DialogActions>
    </Dialog>
  )
}

/** Asks Windows to flash the app in the taskbar (desktop app only; nothing elsewhere or when not allowed). */
async function flashWindow() {
  if (!('__TAURI_INTERNALS__' in window)) return
  try {
    const { getCurrentWindow, UserAttentionType } = await import('@tauri-apps/api/window')
    await getCurrentWindow().requestUserAttention(UserAttentionType.Informational)
  } catch { /* not allowed or not supported: the dialog is still there */ }
}

/**
 * Shown on a saved draft that is over the person's limit: ask a supervisor, and see whether they approved. The approval is recorded
 * for when posting of these transactions is built; nothing is posted by it.
 */
export function OverrideAsk({ draftId, amount, limit, summary }: { draftId: number; amount: number; limit: number; summary: string }) {
  const qc = useQueryClient()
  const current = useQuery({ queryKey: ['fo-override', draftId], queryFn: () => getFoOverrideForDraft(draftId), refetchInterval: 15_000 })
  const ask = useMutation({
    mutationFn: () => askFoOverride({ draftId, kind: 'OVER_LIMIT', description: summary, amount, limitAmount: limit }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['fo-override', draftId] }); void qc.invalidateQueries({ queryKey: ['fo-pulse'] }) },
    onError: (e) => notifyError((e as Error).message),
  })
  const o = current.data
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
      {o && <Chip size="small" variant="outlined" color={o.status === 'APPROVED' ? 'success' : o.status === 'REJECTED' ? 'error' : 'warning'}
        label={o.status === 'APPROVED' ? `Approved by ${o.decidedBy}` : o.status === 'REJECTED' ? `Rejected by ${o.decidedBy}${o.note ? `: ${o.note}` : ''}` : 'Waiting for a supervisor'} />}
      {(!o || o.status === 'REJECTED') && <Button size="small" variant="outlined" disabled={ask.isPending} onClick={() => ask.mutate()}>{ask.isPending ? 'Asking…' : 'Ask a supervisor'}</Button>}
    </Box>
  )
}

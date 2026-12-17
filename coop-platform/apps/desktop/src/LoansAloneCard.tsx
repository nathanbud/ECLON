import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Switch, TextField, Typography } from '@mui/material'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { grantSingleHand, listSingleHand, revokeSingleHand } from './api'
import { glass } from './glass'
import { notify, notifyError } from './ui/notices'

/**
 * The exception to the loan steps' separation of duties, at the foot of a person's Loans section: normally the encoder, the verifier, the approver
 * and the release's approver and poster are different people. Allowing it needs a reason, is recorded, and can be taken back at any time.
 */
export default function LoansAloneCard({ username, enabled, self, editing }: { username: string; enabled: boolean; self: boolean; editing: boolean }) {
  const qc = useQueryClient()
  const single = useQuery({ queryKey: ['single-hand'], queryFn: listSingleHand })
  const grant = (single.data ?? []).find((g) => g.username.toLowerCase() === username.toLowerCase())
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try { await work(); await qc.invalidateQueries({ queryKey: ['single-hand'] }); notify(done); setAsking(false) } catch (e) { notifyError(e) } finally { setBusy(false) }
  }
  const why = self ? 'You cannot allow this for yourself.' : !enabled ? 'Switch the account on first.' : !editing ? 'Press Edit (Ctrl+E) to change this.' : null
  return (
    <Box sx={(t) => ({ p: 1.5, mb: 1.5, ...glass(t) })}>
      <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 0.5 }} color="text.secondary">Exception</Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" component="p" id="alone-label">Loans alone</Typography>
          <Typography variant="body2" color="text.secondary" id="alone-note">
            {grant ? `Allowed by ${grant.grantedBy}: ${grant.reason}` : why ?? 'Lets this person take every step of a loan without a second person. Needs a reason, which is recorded.'}
          </Typography>
        </Box>
        <Switch checked={!!grant} disabled={busy || !!why || single.isLoading}
          onChange={(_, on) => (on ? setAsking(true) : void run(() => revokeSingleHand(username), `${username} needs other people for loans again`))}
          slotProps={{ input: { 'aria-labelledby': 'alone-label', 'aria-describedby': 'alone-note' } }} />
      </Box>
      <Dialog open={asking} onClose={busy ? undefined : () => setAsking(false)} fullWidth maxWidth="sm" aria-labelledby="alone-title"
        slotProps={{ transition: { onExited: () => setReason('') } }}>
        <DialogTitle id="alone-title">Let {username} do loans alone</DialogTitle>
        <form onSubmit={(e) => { e.preventDefault(); if (reason.trim()) void run(() => grantSingleHand(username, reason.trim()), `${username} may now do loans alone`) }}>
          <DialogContent>
            <DialogContentText sx={{ mb: 2 }}>
              They may then encode, verify and approve an application and approve and post its release voucher by themselves. They still need each step switched on above.
              It is recorded with your name and the reason.
            </DialogContentText>
            <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth autoFocus multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAsking(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="contained" color="warning" disabled={!reason.trim() || busy}>{busy ? 'Saving…' : 'Allow'}</Button>
          </DialogActions>
        </form>
      </Dialog>
    </Box>
  )
}

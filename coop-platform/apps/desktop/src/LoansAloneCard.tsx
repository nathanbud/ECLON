import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Switch, TextField, Typography } from '@mui/material'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { grantSingleHand, listSingleHand } from './api'
import { glass } from './glass'
import { notify, notifyError } from './ui/notices'

/** The steps whose different-people rule an administrator can lift for one person (SingleHandGrants.STEPS), in that order. */
const ALONE_STEPS: { step: string; label: string; note: string }[] = [
  { step: 'LOAN_VERIFY', label: 'Verify a loan application', note: 'One they encoded themselves' },
  { step: 'LOAN_APPROVE', label: 'Approve a loan application', note: 'One they encoded or verified; also disapprove it' },
  { step: 'RELEASE_APPROVE', label: 'Approve a loan release voucher', note: 'One they encoded, or whose application they approved' },
  { step: 'RELEASE_POST', label: 'Post a loan release', note: 'A release voucher they encoded or approved' },
  { step: 'VOUCHER_APPROVE', label: 'Approve a Cash or Check Voucher', note: 'One they encoded' },
  { step: 'VOUCHER_POST', label: 'Post a Cash or Check Voucher', note: 'One they encoded or approved' },
]

/**
 * Working alone, at the foot of a person's Loans section: normally the encoder, the verifier, the approver and the release's approver and poster are
 * different people. For when too few people are present, an administrator lifts that one step at a time: adding a step needs a reason; every change
 * is recorded, and a step can be taken back at any time.
 */
export default function LoansAloneCard({ username, enabled, self, editing }: { username: string; enabled: boolean; self: boolean; editing: boolean }) {
  const qc = useQueryClient()
  const single = useQuery({ queryKey: ['single-hand'], queryFn: listSingleHand })
  const grant = (single.data ?? []).find((g) => g.username.toLowerCase() === username.toLowerCase())
  const steps = grant?.steps ?? []
  const [asking, setAsking] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (next: string[], why: string | null, done: string) => {
    setBusy(true)
    try { await grantSingleHand(username, why, next); await qc.invalidateQueries({ queryKey: ['single-hand'] }); notify(done); setAsking(null) } catch (e) { notifyError(e) } finally { setBusy(false) }
  }
  const why = self ? 'You cannot allow this for yourself.' : !enabled ? 'Switch the account on first.' : !editing ? 'Press Edit (Ctrl+E) to change this.' : null
  const asked = ALONE_STEPS.find((s) => s.step === asking)
  return (
    <Box component="section" aria-label="Working alone" sx={(t) => ({ p: 1.5, mb: 1.5, ...glass(t) })}>
      <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 0.5 }} color="text.secondary">Working alone</Typography>
      <Typography variant="body2" color="text.secondary" role="status" sx={{ mb: 0.5 }}>
        {grant ? `Allowed by ${grant.grantedBy}: ${grant.reason}` : why ?? 'When too few people are present: lets this person take a step that is normally another person’s.'}
      </Typography>
      {ALONE_STEPS.map((s, i) => (
        <Box key={s.step} sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1, py: 0.75, borderTop: i ? `1px solid ${t.palette.divider}` : 'none' })}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="subtitle2" component="p">{s.label}</Typography>
            <Typography variant="body2" color="text.secondary">{s.note}</Typography>
          </Box>
          <Switch checked={steps.includes(s.step)} disabled={busy || !!why || single.isLoading}
            onChange={(_, on) => (on ? setAsking(s.step) : void save(steps.filter((x) => x !== s.step), null, `${username} needs another person again to ${s.label.toLowerCase()}`))}
            slotProps={{ input: { 'aria-label': `Alone: ${s.label}` } }} />
        </Box>
      ))}
      <Dialog open={!!asked} onClose={busy ? undefined : () => setAsking(null)} fullWidth maxWidth="sm" aria-labelledby="alone-title"
        slotProps={{ transition: { onExited: () => setReason('') } }}>
        <DialogTitle id="alone-title">Let {username} work alone</DialogTitle>
        {asked && (
          <form onSubmit={(e) => { e.preventDefault(); if (reason.trim()) void save([...steps, asked.step], reason.trim(), `${username} may now ${asked.label.toLowerCase()} alone`) }}>
            <DialogContent>
              <DialogContentText sx={{ mb: 2 }}>
                {asked.label}: {asked.note.toLowerCase()}. They still need the right for the step itself. It is recorded with your name and the reason.
              </DialogContentText>
              <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth autoFocus multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setAsking(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" variant="contained" color="warning" disabled={!reason.trim() || busy}>{busy ? 'Saving…' : 'Allow'}</Button>
            </DialogActions>
          </form>
        )}
      </Dialog>
    </Box>
  )
}

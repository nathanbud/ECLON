import { Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material'
import { useState, type ReactNode } from 'react'

/** Asks the reason for a change (kept in the audit log) and says what will change. {@code optional}: setting something the first time asks none. */
export function ReasonDialog({ open, title, intro, confirm, children, canSubmit = true, busy, optional, onCancel, onConfirm }: {
  open: boolean; title: string; intro: string; confirm: string; children?: ReactNode; canSubmit?: boolean; busy: boolean; optional?: boolean
  onCancel: () => void; onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const ready = canSubmit && (optional || reason.trim().length > 0)
  return (
    <Dialog open={open} onClose={busy ? undefined : onCancel} fullWidth maxWidth="sm" aria-labelledby="reason-title" slotProps={{ transition: { onExited: () => setReason('') } }}>
      <DialogTitle id="reason-title">{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>{intro}</Typography>
        {children}
        {!optional && <TextField label="Reason (kept in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth multiline minRows={2} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button variant="contained" disabled={busy || !ready} onClick={() => onConfirm(reason.trim())}>{confirm}</Button>
      </DialogActions>
    </Dialog>
  )
}

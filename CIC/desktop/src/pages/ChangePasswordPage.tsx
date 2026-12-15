import { Alert, Box, Button, TextField, Typography } from '@mui/material'
import { useState, type FormEvent } from 'react'
import { changeOwnPassword, type Me } from '../api'
import { signIn } from '../http'
import { card } from '../theme'

/** A temporary password must be replaced before anything else; also reached from the menu to change one's own. */
export default function ChangePasswordPage({ me, forced, onDone, onCancel }: { me: Me; forced: boolean; onDone: (me: Me) => void; onCancel?: () => void }) {
  const [f, setF] = useState({ current: '', next: '', again: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (f.next !== f.again) { setError('The two new passwords are not the same.'); return }
    setBusy(true)
    setError(null)
    try {
      const updated = await changeOwnPassword(f.current, f.next)
      signIn(me.username, f.next)
      onDone(updated)
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Box sx={{ display: 'grid', placeItems: 'center', minHeight: forced ? '100dvh' : undefined, p: 2 }}>
      <Box component="form" onSubmit={submit} sx={{ ...card, p: 4, width: 'min(420px, 100%)', display: 'grid', gap: 1.75 }}>
        <Typography variant="h5" component="h1">{forced ? 'Choose your own password' : 'Change your password'}</Typography>
        {forced && <Typography variant="body2" color="text.secondary">You signed in with a temporary password. Choose your own before you continue.</Typography>}
        <TextField label="Current password" type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoFocus autoComplete="current-password" />
        <TextField label="New password" type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} helperText="At least 10 characters" autoComplete="new-password" />
        <TextField label="New password again" type="password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} autoComplete="new-password" />
        {error && <Alert severity="error">{error}</Alert>}
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
          {onCancel && <Button onClick={onCancel}>Cancel</Button>}
          <Button type="submit" variant="contained" disabled={busy || !f.current || f.next.length < 10}>Save password</Button>
        </Box>
      </Box>
    </Box>
  )
}

import { Alert, Box, Button, Collapse, Link, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { doSetup, getMe, getSetup, type Me } from '../api'
import { choosesServer, getServer, setServer, signIn, signOut } from '../http'
import { useNotice } from '../notices'
import { ACCENT, card } from '../theme'

/**
 * Sign-in, and on a new installation the first administrator (made on the computer the server runs on, or with the setup code from its log). The server address can be changed here and is kept on this computer.
 */
export default function SignInPage({ onSignedIn, reason }: { onSignedIn: (me: Me) => void; reason?: string | null }) {
  const [server, setServerText] = useState(getServer())
  const [showServer, setShowServer] = useState(false)
  const setup = useQuery({ queryKey: ['setup', server], queryFn: getSetup, retry: false })
  const [form, setForm] = useState({ username: '', password: '', fullName: '', confirm: '', setupCode: '' })
  const note = useNotice()
  // signed out by the server: say why
  useEffect(() => { if (reason) note.error(reason) }, [reason, note])
  const [busy, setBusy] = useState(false)
  const first = setup.data?.needed === true

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (first && form.password !== form.confirm) { note.error('The two passwords are not the same.'); return }
    setBusy(true)
    try {
      if (first) await doSetup({ username: form.username, fullName: form.fullName, password: form.password, setupCode: form.setupCode })
      signIn(form.username.trim(), form.password)
      onSignedIn(await getMe())
    } catch (x) {
      signOut()
      note.error(x)
      void setup.refetch()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box component="main" sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Box component="form" onSubmit={submit} sx={{ ...card, p: 4, width: 'min(420px, 100%)', display: 'grid', gap: 1.75 }}>
        <Box>
          <Typography variant="h4" component="h1">CIC Submission</Typography>
          <Typography variant="body2" color="text.secondary">{first ? 'New installation: make the first administrator.' : 'Sign in to continue.'}</Typography>
        </Box>
        {setup.error && <Alert severity="error">{(setup.error as Error).message}</Alert>}
        {first && <TextField label="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />}
        <TextField label="User name" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoFocus required autoComplete="username" />
        <TextField label="Password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required
          autoComplete={first ? 'new-password' : 'current-password'} helperText={first ? 'At least 10 characters' : undefined} />
        {first && <TextField label="Password again" type="password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} required autoComplete="new-password" />}
        {first && setup.data?.codeNeeded && <TextField label="Setup code" value={form.setupCode} onChange={(e) => setForm({ ...form, setupCode: e.target.value })} required autoComplete="off"
          helperText="In the server's log: docker compose logs server" />}
        <Button type="submit" variant="contained" disabled={busy || !form.username || !form.password}>{first ? 'Make administrator and sign in' : 'Sign in'}</Button>
        {choosesServer() && <Box>
          <Link component="button" type="button" variant="body2" onClick={() => setShowServer(!showServer)} sx={{ color: ACCENT }}>Server: {server || 'this computer (development)'}</Link>
          <Collapse in={showServer}>
            <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
              <TextField label="Server address" value={server} onChange={(e) => setServerText(e.target.value)} placeholder="http://localhost:8095" fullWidth />
              <Button onClick={() => { setServer(server); setServerText(getServer()); void setup.refetch() }}>Use</Button>
            </Box>
          </Collapse>
        </Box>}
        <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>Version {__APP_VERSION__} · Developed By: NSK Tech</Typography>
      </Box>
    </Box>
  )
}

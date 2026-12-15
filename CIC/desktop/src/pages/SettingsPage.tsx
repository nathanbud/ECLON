import { Alert, Box, Button, Chip, Stack, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { getCicKey, getSettings, setCicKey, setMappingConfirmed, setProviderCode } from '../api'
import { useNotice } from '../notices'
import { card, MONO } from '../theme'
import { ReasonDialog } from '../ui/ReasonDialog'

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: 1 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2" component="div">{children}</Typography>
    </Box>
  )
}

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Box component="section" aria-labelledby={id} sx={{ ...card, p: 2.5 }}>
      <Typography id={id} variant="subtitle2" component="h2" sx={{ mb: 1.5 }}>{title}</Typography>
      {children}
    </Box>
  )
}

/** The provider code the CIC assigned: setting it the first time asks no reason, changing it does. */
function ProviderCard() {
  const qc = useQueryClient()
  const note = useNotice()
  const q = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const s = q.data
  const [value, setValue] = useState<string | null>(null)
  const code = (value ?? '').trim().toUpperCase()
  const bad = code !== '' && !/^[A-Z0-9]{3,20}$/.test(code)
  const save = useMutation({
    mutationFn: (reason: string) => setProviderCode(code, reason),
    onSuccess: (d) => { qc.setQueryData(['settings'], d); setValue(null); note.done(`Provider code saved: ${code}. New batches carry it.`) },
  })
  return (
    <Card id="provider-title" title="Provider code">
      {s && (
        <Stack spacing={1.25}>
          <Line label="Code">{s.providerCode ? <Box component="span" sx={{ ...MONO, fontWeight: 600 }}>{s.providerCode}</Box> : <Chip size="small" color="warning" variant="outlined" label="Not set: a batch cannot be made" />}</Line>
          {s.providerSetBy && <Line label="Set by">{s.providerSetBy}{s.providerSetAt ? `, ${s.providerSetAt.slice(0, 16).replace('T', ' ')}` : ''}</Line>}
          <Box><Button variant="outlined" onClick={() => setValue(s.providerCode ?? '')}>{s.providerCode ? 'Change the provider code' : 'Set the provider code'}</Button></Box>
          <ReasonDialog open={value !== null} title={s.providerCode ? 'Change the provider code?' : 'Set the provider code?'} optional={!s.providerCode}
            intro="New CIC batches carry it in their header and file name. Batches already made keep theirs." confirm="Save"
            canSubmit={code !== '' && !bad && code !== (s.providerCode ?? '')} busy={save.isPending} error={save.error ? (save.error as Error).message : null}
            onCancel={() => setValue(null)} onConfirm={(r) => save.mutate(r)}>
            <TextField label="Provider code" value={value ?? ''} onChange={(e) => setValue(e.target.value.toUpperCase())} fullWidth autoFocus error={bad} sx={{ mb: 1.5 }}
              helperText={bad ? 'Exactly as the CIC gave it: 3 to 20 capital letters and digits.' : 'As the CIC gave it, for example CO008840.'} slotProps={{ htmlInput: { spellCheck: false, style: MONO } }} />
          </ReasonDialog>
        </Stack>
      )}
    </Card>
  )
}

/** The CIC's public key, which the file sent is encrypted to: its fingerprint and dates, to read against the CIC's, and adding or replacing it. */
function KeyCard() {
  const qc = useQueryClient()
  const note = useNotice()
  const q = useQuery({ queryKey: ['cic-key'], queryFn: getCicKey })
  const k = q.data
  const [text, setText] = useState('')
  const save = useMutation({
    mutationFn: () => setCicKey(text),
    onSuccess: (d) => { qc.setQueryData(['cic-key'], d); setText(''); note.done(`CIC key saved (${d.fingerprint}). Check this fingerprint with the CIC.`) },
    onError: note.error,
  })
  return (
    <Card id="key-title" title="CIC public key">
      {k?.ready ? (
        <Stack spacing={0.75} sx={{ mb: 2 }}>
          <Line label="Fingerprint"><Box component="span" sx={MONO}>{k.fingerprint}</Box></Line>
          <Line label="Belongs to">{k.userIds || '(no name on the key)'}</Line>
          <Line label="Valid">{k.created ?? '?'} to {k.expires ?? 'no end date'}{k.expired && <Chip size="small" color="error" label="Expired" sx={{ ml: 1 }} />}</Line>
          <Line label="Added by">{k.addedBy}, {k.addedAt?.slice(0, 16).replace('T', ' ')}</Line>
        </Stack>
      ) : k && <Chip size="small" color="warning" variant="outlined" label="Not set: the file cannot be encrypted for sending" sx={{ mb: 2 }} />}
      <Stack spacing={1}>
        <TextField label={k?.ready ? 'Replace with this key' : 'CIC public key'} multiline minRows={4} maxRows={10} value={text} onChange={(e) => setText(e.target.value)} fullWidth
          placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----" helperText="In Kleopatra: Export the CIC's certificate and paste the text, or open the .asc file the CIC sent. Never a private key."
          slotProps={{ htmlInput: { spellCheck: false, style: MONO } }} />
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button component="label">Open a key file…<input hidden type="file" accept=".asc,.gpg,.pgp,.pub,.txt,.key" aria-label="Open a key file"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()) }} /></Button>
          <Box sx={{ flex: 1 }} />
          <Button variant="contained" disabled={save.isPending || !text.trim()} onClick={() => save.mutate()}>Save key</Button>
        </Box>
      </Stack>
    </Card>
  )
}

/** Whether the column mapping has been confirmed against a file the CIC accepted; until then a batch can be previewed but not made final. */
function MappingCard() {
  const qc = useQueryClient()
  const note = useNotice()
  const q = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const s = q.data
  const [asking, setAsking] = useState(false)
  const save = useMutation({
    mutationFn: (reason: string) => setMappingConfirmed(!s!.mappingConfirmed, reason),
    onSuccess: (d) => { qc.setQueryData(['settings'], d); setAsking(false); note.done(d.mappingConfirmed ? 'Mapping marked confirmed: batches can be made final.' : 'Mapping marked not confirmed.') },
  })
  if (!s) return null
  return (
    <Card id="mapping-title" title={`Column mapping ${s.mappingVersion}`}>
      <Stack spacing={1.25}>
        <Line label="Status">{s.mappingConfirmed ? <Chip size="small" color="success" label="Confirmed" /> : <Chip size="small" color="warning" variant="outlined" label="Not confirmed: files can only be previewed" />}</Line>
        <Alert severity="info">
          Not yet confirmed against a file the CIC accepted:
          <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>{s.unverified.map((u, i) => <li key={i}>{u}</li>)}</Box>
        </Alert>
        <Box><Button variant="outlined" onClick={() => setAsking(true)}>{s.mappingConfirmed ? 'Mark not confirmed' : 'Mark confirmed'}</Button></Box>
      </Stack>
      <ReasonDialog open={asking} title={s.mappingConfirmed ? 'Mark the mapping not confirmed?' : 'Mark the mapping confirmed?'} confirm="Save"
        intro={s.mappingConfirmed ? 'Batches can then only be previewed until it is confirmed again.' : 'Do this only after the CIC has accepted a file made by this app. Batches can then be made final.'}
        busy={save.isPending} error={save.error ? (save.error as Error).message : null} onCancel={() => setAsking(false)} onConfirm={(r) => save.mutate(r)} />
    </Card>
  )
}

/** What the CIC gives the cooperative, set once by an administrator; every change is in the audit log. */
export default function SettingsPage() {
  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'grid', gap: 2 }}>
      <Typography variant="h4" component="h1">Settings</Typography>
      <ProviderCard />
      <KeyCard />
      <MappingCard />
    </Box>
  )
}

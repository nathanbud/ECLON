import { Box, Button, Chip, Stack, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiHash, FiKey, FiSend } from 'react-icons/fi'
import { CIC_PROVIDER_POLICY, getCicKey, setCicKey } from './api/cic'
import { changePolicy, getPolicies } from './api/policies'
import { Hinted, ReasonDialog, ScreenTitle } from './appleUi'
import type { View } from './Dashboard'
import { appBackground, glass } from './glass'
import { when } from './profile/format'
import { Alert } from './ui/Alert'
import { LoadingBlock } from './ui/Loading'
import { notify, notifyError } from './ui/notices'
import { AreaTile } from './ui/SideMenu'

const MONO = { fontFamily: 'Consolas, "Courier New", monospace' }

/** One line of a card's details: its label on the left. */
function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 1 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2" component="div">{children}</Typography>
    </Box>
  )
}

/** A card of the screen: the icon tile, its heading and what it holds. */
function Card({ id, title, icon, children }: { id: string; title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Box component="section" aria-labelledby={id} sx={(t) => ({ ...glass(t), p: 2.5 })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
        <AreaTile color="purple" size={36}>{icon}</AreaTile>
        <Typography id={id} variant="subtitle2" component="h2">{title}</Typography>
      </Box>
      {children}
    </Box>
  )
}

/** The provider code the CIC assigned: kept as a policy, so a change needs a reason and is in the audit log. */
function ProviderCard() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['policies'], queryFn: getPolicies })
  const p = q.data?.policies.find((x) => x.key === CIC_PROVIDER_POLICY)
  const [value, setValue] = useState<string | null>(null)
  const code = (value ?? '').trim().toUpperCase()
  const bad = code !== '' && !/^[A-Z0-9]{3,20}$/.test(code)
  const save = useMutation({
    mutationFn: (reason: string) => changePolicy(CIC_PROVIDER_POLICY, code, reason),
    onSuccess: (d) => {
      qc.setQueryData(['policies'], d)
      void qc.invalidateQueries({ queryKey: ['cic-provider'] })
      setValue(null)
      notify(`Provider code saved: ${code}. New CIC batches carry it. Recorded in the audit log.`)
    },
  })
  return (
    <Card id="cic-provider-title" title="Provider code" icon={<FiHash />}>
      <LoadingBlock q={q} what="the provider code" />
      {q.data && !p && <Alert severity="warning">This server does not know the provider code setting yet. Restart it with the current version.</Alert>}
      {p && (
        <Stack spacing={1.25}>
          <Line label="Code">
            {p.value
              ? <Box component="span" sx={{ ...MONO, fontWeight: 600 }}>{p.value}</Box>
              : <Chip size="small" color="warning" variant="outlined" label="Not set: a CIC batch cannot be made" />}
          </Line>
          {p.chosen && p.updatedBy && <Line label="Set by">{p.updatedBy}{p.updatedAt ? `, ${when(p.updatedAt)}` : ''}</Line>}
          <Box>
            <Button variant="outlined" onClick={() => setValue(p.value ?? '')} disabled={!!p.pending}>{p.value ? 'Change the provider code' : 'Set the provider code'}</Button>
          </Box>
          <ReasonDialog
            open={value !== null} title={p.value ? 'Change the provider code?' : 'Set the provider code?'}
            intro="New CIC batches carry it in their header and file name. Batches already made keep theirs."
            confirm="Save" canSubmit={code !== '' && !bad && code !== (p.value ?? '')}
            busy={save.isPending} error={save.error ? (save.error as Error).message : null}
            onCancel={() => setValue(null)} onConfirm={(reason) => save.mutate(reason)}
          >
            <Box sx={{ mb: 1.5 }}>
              <TextField label="Provider code" value={value ?? ''} onChange={(e) => setValue(e.target.value.toUpperCase())} fullWidth autoFocus error={bad}
                helperText={bad ? 'Use the code exactly as the CIC gave it: 3 to 20 capital letters and digits.' : 'As the CIC gave it, for example CO008840.'}
                slotProps={{ htmlInput: { spellCheck: false, style: MONO } }} />
            </Box>
          </ReasonDialog>
        </Stack>
      )}
    </Card>
  )
}

/**
 * The CIC's public key, which the file sent is encrypted to (what Kleopatra did by hand): its fingerprint and dates, to read against the one the CIC gives,
 * and pasting the key or opening the CIC's .asc file to add or replace it.
 */
function KeyCard() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['cic-key'], queryFn: getCicKey })
  const k = q.data
  const [text, setText] = useState('')
  const save = useMutation({
    mutationFn: () => setCicKey(text),
    onSuccess: (n) => { qc.setQueryData(['cic-key'], n); setText(''); notify(`CIC key saved (${n.fingerprint}). Check this fingerprint with the CIC.`) },
    onError: notifyError,
  })
  const load = async (f: File | undefined) => { if (f) setText(await f.text()) }
  return (
    <Card id="cic-key-title" title="CIC public key" icon={<FiKey />}>
      <LoadingBlock q={q} what="the CIC key" />
      {k && !k.setUp && <Alert severity="warning" sx={{ mb: 1.5 }}>This database is not set up to keep the CIC key yet. A super administrator applies the database changes in Settings &gt; System.</Alert>}
      {k?.ready ? (
        <Stack spacing={0.75} sx={{ mb: 2 }}>
          <Line label="Fingerprint"><Box component="span" sx={MONO}>{k.fingerprint}</Box></Line>
          <Line label="Belongs to">{k.userIds || '(no name on the key)'}</Line>
          <Line label="Valid">{k.created ?? '?'} to {k.expires ?? 'no end date'}{k.expired && <Chip size="small" color="error" label="Expired" sx={{ ml: 1 }} />}</Line>
          <Line label="Added by">{k.addedBy}, {k.addedAt?.slice(0, 16).replace('T', ' ')}</Line>
        </Stack>
      ) : k?.setUp && <Chip size="small" color="warning" variant="outlined" label="Not set: the file cannot be encrypted for sending" sx={{ mb: 2 }} />}
      {k?.setUp && (
        <Stack spacing={1}>
          <Typography variant="subtitle2" component="p">{k.ready ? 'Replace the key' : 'Add the key'}</Typography>
          <Hinted tip="In Kleopatra: right-click the CIC's certificate, Export, and copy the text; or open the .asc file the CIC sent. Only the public key is needed, never a private key.">
            <TextField label="CIC public key" multiline minRows={4} maxRows={10} value={text} onChange={(e) => setText(e.target.value)} fullWidth
              placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----" slotProps={{ htmlInput: { spellCheck: false, style: MONO } }} />
          </Hinted>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button component="label" disabled={save.isPending}>
              Open a key file…
              <input hidden type="file" accept=".asc,.gpg,.pgp,.pub,.txt,.key" aria-label="Open a key file" onChange={(e) => void load(e.target.files?.[0])} />
            </Button>
            <Box sx={{ flex: 1 }} />
            <Button variant="contained" disabled={save.isPending || !text.trim()} onClick={() => save.mutate()}>Save key</Button>
          </Box>
        </Stack>
      )}
    </Card>
  )
}

/**
 * Settings > Compliance and Audit > CIC settings (administrators): what the Credit Information Corporation supplies the cooperative, set once here: the
 * provider code every batch carries and the public key the file sent is encrypted to. CIC submission only reads them.
 */
export default function CicSettingsPage({ onOpen }: { onOpen?: (v: View) => void }) {
  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 900, mx: 'auto', display: 'grid', gap: 2 }}>
        <Box sx={(t) => ({ ...glass(t), p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' })}>
          <AreaTile color="purple"><FiSend /></AreaTile>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <ScreenTitle title="CIC settings">
              What the Credit Information Corporation gives the cooperative, set here once by an administrator: the provider code every batch carries in its header and file
              name, and the CIC&apos;s public key the file sent is encrypted to (.zip.gpg, as Kleopatra made it). Check the key&apos;s fingerprint with the CIC. Every change
              is kept in the audit log. Batches are made in CIC submission.
            </ScreenTitle>
            <Typography variant="body2" color="text.secondary">Supplied by the CIC</Typography>
          </Box>
          {onOpen && <Button onClick={() => onOpen('cic')}>Open CIC submission</Button>}
        </Box>
        <ProviderCard />
        <KeyCard />
      </Box>
    </Box>
  )
}

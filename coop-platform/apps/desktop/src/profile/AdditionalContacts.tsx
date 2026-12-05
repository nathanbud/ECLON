import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiPlus, FiX } from 'react-icons/fi'
import { getMemberContacts, listMemberRequests, requestMemberContact, withdrawMemberRequest, type ContactKind, type DetailSection, type MemberContact, type MemberRequest } from '../api'
import { type Id } from '../clients'
import { useMe } from '../session'
import { ReasonDialog } from '../ui/dialogs'
import { notify, notifyError } from '../ui/notices'
import { Field, Section } from './fields'
import { formatField } from './format'

const KINDS: [ContactKind, string, string][] = [
  ['MOBILE', 'Mobile', 'Mobile number'],
  ['PHONE', 'Telephone', 'Telephone number'],
  ['EMAIL', 'Email', 'Email address'],
]
const SENT = (r: MemberRequest) => `Sent for approval as request #${r.id}. A Membership Officer other than you decides it.`

/** The form behind the +: what kind of contact, the number or address, and an optional label. Nothing is saved here; it sends a request for approval. */
function AddContactDialog({ id, onClose, onSent }: { id: Id; onClose: () => void; onSent: () => void }) {
  const [kind, setKind] = useState<ContactKind>('MOBILE')
  const [value, setValue] = useState('')
  const [label, setLabel] = useState('')
  const send = useMutation({
    mutationFn: () => requestMemberContact({ branchCode: id.branchCode, clientId: id.clientId, action: 'ADD', contactId: null, kind, value: value.trim(), label: label.trim() || null, note: null }),
    onError: notifyError,
    meta: { done: SENT },
    onSuccess: () => { onSent(); onClose() },
  })
  const field = KINDS.find((k) => k[0] === kind)!
  return (
    <Dialog open onClose={send.isPending ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Add a contact</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <TextField select label="Kind" value={kind} onChange={(e) => setKind(e.target.value as ContactKind)}>
            {KINDS.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
          <TextField autoFocus required label={field[2]} value={value} onChange={(e) => setValue(e.target.value)}
            placeholder={kind === 'MOBILE' ? '0917 123 4567' : kind === 'PHONE' ? '(02) 8123 4567' : 'name@example.com'}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 100, inputMode: kind === 'EMAIL' ? 'email' : 'tel' } }} />
          <TextField label="Label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Office, Mother, Work email"
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 40 } }} />
          <Typography variant="body2" color="text.secondary">The contact is added only when a Membership Officer other than you approves it.</Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={send.isPending}>Cancel</Button>
        <Button variant="contained" disabled={value.trim() === '' || send.isPending} onClick={() => send.mutate()}>Send for approval</Button>
      </DialogActions>
    </Dialog>
  )
}

/**
 * Contacts > Phone and online: the profile's own mobile, residence telephone and email, then the member's additional contacts, and a + beside them to add
 * another. Adding or removing one is a request a Membership Officer other than the sender approves; what is waiting shows under the fields.
 */
export function PhoneAndOnline({ id, sec }: { id: Id; sec: DetailSection }) {
  const me = useMe()
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<MemberContact | null>(null)
  const saved = id.clientId !== 0
  const list = useQuery({ queryKey: ['member-contacts', id], queryFn: () => getMemberContacts(id.branchCode, id.clientId), enabled: saved, staleTime: 60_000 })
  const waiting = useQuery({ queryKey: ['member-requests', 'PENDING'], queryFn: () => listMemberRequests('PENDING'), enabled: saved && (me.canEdit || me.canApprove), retry: false })
  const mine = (waiting.data ?? []).filter((r) => r.kind === 'CONTACT' && r.clientId === id.clientId && r.branchCode === id.branchCode)
  const refresh = () => {
    for (const k of [['member-requests'], ['pending-count'], ['member-contacts', id]]) void qc.invalidateQueries({ queryKey: k })
  }
  const withdraw = useMutation({ mutationFn: (r: MemberRequest) => withdrawMemberRequest(r.id), onError: notifyError, meta: { done: 'Request withdrawn.' }, onSuccess: refresh })
  const removalWaiting = (c: MemberContact) => mine.some((r) => r.payload.contactId === String(c.id))
  const canAsk = saved && me.canEdit
  return (
    <Section title={sec.title}>
      {sec.fields.map((f) => (
        <Box key={f.key} sx={{ minWidth: 0 }}>
          <Field label={f.label} value={formatField(f)} col={f.editable ? f.key : undefined} raw={f.value} kind={f.kind} />
        </Box>
      ))}
      {(list.data ?? []).map((c) => (
        <Box key={c.id} sx={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}><Field label={c.label ? `${c.kindLabel} · ${c.label}` : c.kindLabel} value={c.value} /></Box>
          {canAsk && (removalWaiting(c)
            ? <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>Removal waiting</Typography>
            : (
              <Tooltip title="Remove this contact">
                <IconButton size="small" aria-label={`Remove ${c.kindLabel.toLowerCase()} ${c.value}`} onClick={() => setRemoving(c)}><FiX /></IconButton>
              </Tooltip>
            ))}
        </Box>
      ))}
      {canAsk && (
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <Tooltip title="Add another mobile, telephone or email">
            <IconButton aria-label="Add a contact" onClick={() => setAdding(true)} sx={{ border: 1, borderColor: 'divider' }}><FiPlus /></IconButton>
          </Tooltip>
        </Box>
      )}
      {mine.length > 0 && (
        <Box sx={{ gridColumn: '1 / -1' }}>
          <Typography variant="overline" sx={{ display: 'block' }} color="text.secondary">Waiting for approval</Typography>
          <Stack spacing={0.5}>
            {mine.map((r) => (
              <Box key={r.id} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography variant="body2" sx={{ flex: 1 }}>{r.summary} <Typography variant="body2" component="span" color="text.secondary">· asked by {r.requestedBy}</Typography></Typography>
                {r.requestedBy.toLowerCase() === me.username.toLowerCase() && <Button size="small" disabled={withdraw.isPending} onClick={() => withdraw.mutate(r)}>Withdraw</Button>}
              </Box>
            ))}
          </Stack>
        </Box>
      )}
      {adding && <AddContactDialog id={id} onClose={() => setAdding(false)} onSent={refresh} />}
      {removing && (
        <ReasonDialog
          title={`Remove ${removing.kindLabel.toLowerCase()} ${removing.value}?`} label="Reason for removing" onClose={() => setRemoving(null)}
          onRun={(note) => requestMemberContact({ branchCode: id.branchCode, clientId: id.clientId, action: 'REMOVE', contactId: removing.id, kind: null, value: null, label: null, note })
            .then((r) => { notify(SENT(r)); refresh() })}
        />
      )}
    </Section>
  )
}

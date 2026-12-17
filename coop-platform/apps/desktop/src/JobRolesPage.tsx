import { Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi'
import { addUsualJobRoles, getJobRoleChoices, listJobRoles, removeJobRole, saveJobRole, type JobRight, type JobRole, type JobRoleChoices } from './api'
import { ReasonDialog, ScreenTitle, SearchField } from './appleUi'
import { appBackground, glass } from './glass'
import { LoadingBlock } from './ui/Loading'
import { notifyError } from './ui/notices'

const USUAL = ['TELLER', 'HEAD_CASHIER', 'LOAN_OFFICER', 'LOAN_APPROVER']
const COLUMNS: { column: string; label: string }[] = [{ column: 'CAN_FIND', label: 'Find' }, { column: 'CAN_NEW', label: 'New' }]

/** What a role gives, in a few words: its settings by name, then how many transaction types. */
function summary(r: JobRole, choices?: JobRoleChoices) {
  const names = r.switches.map((s) => choices?.switches.find((c) => c.column === s)?.label ?? s)
  const types = new Set(r.rights.map((x) => x.code)).size
  return [...names, ...(types ? [`${types} transaction type${types === 1 ? '' : 's'}`] : [])].join(' · ')
}

/**
 * Settings > Roles: the jobs of this cooperative (Teller, Head cashier, Loan officer…), each the person settings it switches on and the transaction
 * types it gives. Ticking a job role in a person's Roles tab sets all of them at once; the person's own tabs still show and keep each setting.
 */
export default function JobRolesPage() {
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles })
  const choices = useQuery({ queryKey: ['job-role-choices'], queryFn: getJobRoleChoices, staleTime: 300_000 })
  const [editing, setEditing] = useState<JobRole | 'new' | null>(null)
  const [removing, setRemoving] = useState<JobRole | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['job-roles'] })
  const usual = useMutation({ mutationFn: addUsualJobRoles, onSuccess: refresh, onError: notifyError, meta: { done: 'The usual roles were added. Add the transaction types each one takes.' } })
  const remove = useMutation({
    mutationFn: ({ code, reason }: { code: string; reason: string }) => removeJobRole(code, reason),
    onSuccess: () => { setRemoving(null); void refresh() }, onError: notifyError, meta: { done: 'Role removed. People keep the settings it gave them.' },
  })
  const missingUsual = USUAL.some((c) => !(roles.data ?? []).some((r) => r.code === c))
  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 860, mx: 'auto' }}>
        <ScreenTitle title="Roles" sx={{ mb: 2 }}>
          The jobs in this cooperative, such as Teller or Loan officer. Each is the person settings it switches on and the transaction types it gives. In
          Settings &gt; Users, ticking a job in a person&apos;s Roles tab sets all of it at once, saved with Save; each setting still shows in its own tab.
          Changing a role here changes it for everyone who holds it. Roles marked Not with should be held by different people (segregation of duties);
          giving both to one person asks for a reason.
        </ScreenTitle>
        <Box sx={{ display: 'flex', gap: 1, mb: 1.5 }}>
          <Button variant="contained" startIcon={<FiPlus />} onClick={() => setEditing('new')}>New role</Button>
          {roles.data && missingUsual && <Button onClick={() => usual.mutate()} disabled={usual.isPending}>Add the usual roles</Button>}
        </Box>
        <LoadingBlock q={roles} what="the roles" />
        {roles.data?.length === 0 && <Typography color="text.secondary">No roles yet. Add the usual ones (Teller, Head cashier, Loan officer, Loan approver), or make your own.</Typography>}
        <Box component="ul" aria-label="Job roles" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 1 }}>
          {roles.data?.map((r) => (
            <Box component="li" key={r.code} sx={(t) => ({ ...glass(t), p: 1.5, display: 'flex', alignItems: 'center', gap: 1.5 })}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" component="p">{r.name}</Typography>
                {r.note && <Typography variant="body2" color="text.secondary">{r.note}</Typography>}
                <Typography variant="body2" sx={{ mt: 0.5 }}>{summary(r, choices.data)}</Typography>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 0.5 }}>
                  <Chip size="small" variant="outlined" label={r.holders.length === 0 ? 'Nobody holds it' : `Held by ${r.holders.length}`} />
                  {conflictsOf(r, roles.data ?? []).length > 0 && <Chip size="small" variant="outlined" label={`Not with ${conflictsOf(r, roles.data ?? []).map((o) => o.name).join(', ')}`} />}
                  {r.rights.length === 0 && <Chip size="small" color="warning" variant="outlined" label="No transaction types yet" />}
                </Box>
              </Box>
              <Button startIcon={<FiEdit2 />} onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>Edit</Button>
              <Button color="error" startIcon={<FiTrash2 />} onClick={() => setRemoving(r)} aria-label={`Remove ${r.name}`}>Remove</Button>
            </Box>
          ))}
        </Box>
      </Box>
      {editing && choices.data && <RoleDialog role={editing === 'new' ? null : editing} roles={roles.data ?? []} choices={choices.data} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void refresh() }} />}
      <ReasonDialog open={!!removing} title={`Remove ${removing?.name ?? ''}`} intro="People who have this role keep the settings it gave them; it is only no longer offered."
        confirm="Remove" danger busy={remove.isPending} error={null} onCancel={() => setRemoving(null)}
        onConfirm={(reason) => removing && remove.mutate({ code: removing.code, reason })} />
    </Box>
  )
}

/** The roles that should not be held with this one, named on either side. */
function conflictsOf(r: JobRole, all: JobRole[]) {
  return all.filter((o) => o.code !== r.code && (r.conflicts.includes(o.code) || o.conflicts.includes(r.code)))
}

/** Adding or changing a role: its name, what it is for, the settings it switches on, the transaction types it gives and the roles it is not held with. */
function RoleDialog({ role, roles, choices, onClose, onSaved }: { role: JobRole | null; roles: JobRole[]; choices: JobRoleChoices; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(role?.name ?? '')
  const [code, setCode] = useState(role?.code ?? '')
  const [note, setNote] = useState(role?.note ?? '')
  const [switches, setSwitches] = useState<string[]>(role?.switches ?? [])
  const [rights, setRights] = useState<JobRight[]>(role?.rights ?? [])
  // the other side's own list stays as it is: only this role's list is saved here
  const [conflicts, setConflicts] = useState<string[]>(role?.conflicts ?? [])
  const others = roles.filter((o) => o.code !== role?.code)
  const namedByOther = (o: JobRole) => !!role && o.conflicts.includes(role.code)
  const [reason, setReason] = useState('')
  const [find, setFind] = useState('')
  const autoCode = name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)
  const key = role?.code ?? (code || autoCode)
  const save = useMutation({
    mutationFn: () => saveJobRole(key, { name: name.trim(), note: note.trim() || null, switches, rights, conflicts, reason: role ? reason.trim() : null }),
    onSuccess: onSaved, onError: notifyError, meta: { done: role ? `${name.trim()} changed` : `${name.trim()} added` },
  })
  const sections = useMemo(() => [...new Set(choices.switches.map((s) => s.section))], [choices])
  const has = (c: number, column: string) => rights.some((r) => r.code === c && r.column === column)
  const toggle = (c: number, column: string, on: boolean) => setRights((rs) => (on ? [...rs, { code: c, column }] : rs.filter((r) => !(r.code === c && r.column === column))))
  const words = find.trim().toLowerCase()
  const types = choices.types.filter((t) => !words || `${t.code} ${t.name}`.toLowerCase().includes(words))
  const ready = name.trim() && key && (switches.length || rights.length) && (!role || reason.trim())
  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="md" aria-labelledby="job-role-title">
      <DialogTitle id="job-role-title">{role ? `Change ${role.name}` : 'New role'}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mt: 1, mb: 2 }}>
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus slotProps={{ htmlInput: { maxLength: 80 } }} sx={{ width: 260 }} />
          {!role && <TextField label="Code" value={code || autoCode} onChange={(e) => setCode(e.target.value.toUpperCase())} sx={{ width: 200 }} slotProps={{ htmlInput: { maxLength: 40 } }} />}
          <TextField label="What it is for (optional)" value={note} onChange={(e) => setNote(e.target.value)} sx={{ flex: 1, minWidth: 260 }} slotProps={{ htmlInput: { maxLength: 300 } }} />
        </Box>
        <Typography variant="overline" component="h3" color="text.secondary">Settings it switches on</Typography>
        <Box sx={{ columns: '240px', columnGap: '16px', mb: 2 }}>
          {sections.map((sec) => (
            <Box key={sec} component="fieldset" sx={{ border: 0, p: 0, m: 0, mb: 1, breakInside: 'avoid' }}>
              <Typography component="legend" variant="body2" color="text.secondary">{sec}</Typography>
              {choices.switches.filter((s) => s.section === sec).map((s) => (
                <FormControlLabel key={s.column} sx={{ display: 'flex' }} label={s.label}
                  control={<Checkbox size="small" checked={switches.includes(s.column)} onChange={(e) => setSwitches((x) => (e.target.checked ? [...x, s.column] : x.filter((y) => y !== s.column)))} />} />
              ))}
            </Box>
          ))}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
          <Typography variant="overline" component="h3" color="text.secondary" sx={{ flex: 1 }}>Transaction types it gives · {new Set(rights.map((r) => r.code)).size}</Typography>
          <SearchField value={find} onChange={setFind} placeholder="Find a transaction type" />
        </Box>
        <Box role="table" aria-label="Transaction types of the role" sx={{ maxHeight: 280, overflow: 'auto' }}>
          {types.map((t) => (
            <Box role="row" key={t.code} sx={(th) => ({ display: 'flex', alignItems: 'center', gap: 1, borderTop: `1px solid ${th.palette.divider}` })}>
              <Typography role="cell" sx={{ flex: 1 }}>{t.code} · {t.name}</Typography>
              {COLUMNS.map((col) => (
                <Box role="cell" key={col.column}>
                  <FormControlLabel label={col.label} control={<Checkbox size="small" checked={has(t.code, col.column)} onChange={(e) => toggle(t.code, col.column, e.target.checked)}
                    slotProps={{ input: { 'aria-label': `${col.label}: ${t.name}` } }} />} />
                </Box>
              ))}
            </Box>
          ))}
        </Box>
        {others.length > 0 && <>
          <Typography variant="overline" component="h3" color="text.secondary" sx={{ display: 'block', mt: 2 }}>Not with (should be another person)</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
            {others.map((o) => (
              <FormControlLabel key={o.code} label={o.name} control={<Checkbox size="small" checked={namedByOther(o) || conflicts.includes(o.code)} disabled={namedByOther(o)}
                onChange={(e) => setConflicts((x) => (e.target.checked ? [...x, o.code] : x.filter((y) => y !== o.code)))}
                slotProps={{ input: { 'aria-label': `Not with: ${o.name}` } }} />} />
            ))}
          </Box>
        </>}
        {role && <TextField required label="Reason for the change" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth sx={{ mt: 2 }}
          helperText={role.holders.length ? `The change reaches the ${role.holders.length === 1 ? 'person' : `${role.holders.length} people`} who hold it.` : undefined} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button variant="contained" onClick={() => save.mutate()} disabled={!ready || save.isPending}>{save.isPending ? 'Saving…' : role ? 'Save' : 'Add'}</Button>
      </DialogActions>
    </Dialog>
  )
}

import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Switch, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiPlus } from 'react-icons/fi'
import { createUser, listUsers, resetUserPassword, setUserEnabled, setUserRole, ROLE_WORDS, type Role, type User } from '../api'
import { useNotice } from '../notices'
import { card } from '../theme'
import { ReasonDialog } from '../ui/ReasonDialog'
import { Table, type Column } from '../ui/Table'

type Change = { kind: 'enable' | 'password' | 'role'; user: User }

/** The CIC app's people: administrators and CIC officers. A new person gets a temporary password to change at first sign-in; changes ask a reason. */
export default function UsersPage({ me }: { me: string }) {
  const qc = useQueryClient()
  const note = useNotice()
  const users = useQuery({ queryKey: ['users'], queryFn: listUsers })
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ username: '', fullName: '', role: 'CIC_OFFICER' as Role, temporaryPassword: '' })
  const [change, setChange] = useState<Change | null>(null)
  const [temp, setTemp] = useState('')
  const [role, setRole] = useState<Role>('CIC_OFFICER')
  const done = (d: User[], text: string) => { qc.setQueryData(['users'], d); note.done(text) }

  const add = useMutation({
    mutationFn: () => createUser(form),
    onSuccess: (d) => { done(d, `${form.username} added. Give them the temporary password; they choose their own at first sign-in.`); setAdding(false); setForm({ username: '', fullName: '', role: 'CIC_OFFICER', temporaryPassword: '' }) },
  })
  const apply = useMutation({
    mutationFn: (reason: string) => {
      const u = change!.user.username
      if (change!.kind === 'enable') return setUserEnabled(u, !change!.user.enabled, reason)
      if (change!.kind === 'password') return resetUserPassword(u, temp, reason)
      return setUserRole(u, role, reason)
    },
    onSuccess: (d) => { done(d, 'Saved.'); setChange(null); setTemp('') },
  })

  const columns: Column<User>[] = [
    { key: 'u', label: 'User name', value: (r) => r.username },
    { key: 'n', label: 'Name', value: (r) => r.full_name },
    { key: 'r', label: 'Role', value: (r) => ROLE_WORDS[r.role] },
    { key: 'p', label: 'Password', value: (r) => (r.must_change_password ? <Chip size="small" variant="outlined" label="Temporary" /> : 'Own') },
    { key: 'e', label: 'Switched on', value: (r) => <Switch size="small" checked={r.enabled} disabled={r.username === me} slotProps={{ input: { 'aria-label': `Switch ${r.username} ${r.enabled ? 'off' : 'on'}` } }} onChange={() => setChange({ kind: 'enable', user: r })} /> },
    { key: 'a', label: '', value: (r) => (<>
      <Button size="small" onClick={() => setChange({ kind: 'password', user: r })}>Temporary password</Button>
      <Button size="small" onClick={() => { setRole(r.role === 'ADMIN' ? 'CIC_OFFICER' : 'ADMIN'); setChange({ kind: 'role', user: r }) }}>Change role</Button>
    </>) },
  ]
  const tooShort = (p: string) => p.length > 0 && p.length < 10

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto', display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        <Typography variant="h4" component="h1" sx={{ flex: 1 }}>Users</Typography>
        <Button variant="contained" startIcon={<FiPlus />} onClick={() => setAdding(true)}>Add a person</Button>
      </Box>
      <Box sx={{ ...card, p: 2 }}>
        {users.data && <Table rows={users.data} columns={columns} rowKey={(r) => r.username} label="Users" maxHeight={600} empty="Nobody yet." />}
      </Box>

      <Dialog open={adding} onClose={add.isPending ? undefined : () => setAdding(false)} fullWidth maxWidth="sm" aria-labelledby="add-title">
        <DialogTitle id="add-title">Add a person</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: '1fr 1fr', pt: 1 }}>
            <TextField label="User name" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoFocus />
            <TextField label="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            <TextField select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {(Object.keys(ROLE_WORDS) as Role[]).map((r) => <MenuItem key={r} value={r}>{ROLE_WORDS[r]}</MenuItem>)}
            </TextField>
            <TextField label="Temporary password" value={form.temporaryPassword} onChange={(e) => setForm({ ...form, temporaryPassword: e.target.value })}
              error={tooShort(form.temporaryPassword)} helperText="At least 10 characters" />
          </Box>
          {add.error && <Typography color="error" variant="body2" sx={{ mt: 1.5 }}>{(add.error as Error).message}</Typography>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAdding(false)} disabled={add.isPending}>Cancel</Button>
          <Button variant="contained" disabled={add.isPending || !form.username || !form.fullName || form.temporaryPassword.length < 10} onClick={() => add.mutate()}>Add</Button>
        </DialogActions>
      </Dialog>

      <ReasonDialog open={!!change} confirm="Save" busy={apply.isPending} error={apply.error ? (apply.error as Error).message : null}
        canSubmit={change?.kind !== 'password' || temp.length >= 10}
        title={!change ? '' : change.kind === 'enable' ? `Switch ${change.user.username} ${change.user.enabled ? 'off' : 'on'}?` : change.kind === 'password' ? `New temporary password for ${change.user.username}?` : `Change ${change.user.username}'s role?`}
        intro={!change ? '' : change.kind === 'enable' ? (change.user.enabled ? 'They can no longer sign in. Their past work stays on record.' : 'They can sign in again with their password.')
          : change.kind === 'password' ? 'Their password is replaced; they must choose their own at the next sign-in.' : `From ${ROLE_WORDS[change.user.role]} to ${ROLE_WORDS[role]}.`}
        onCancel={() => { setChange(null); setTemp('') }} onConfirm={(r) => apply.mutate(r)}>
        {change?.kind === 'password' && <TextField label="Temporary password" value={temp} onChange={(e) => setTemp(e.target.value)} fullWidth sx={{ mb: 1.5 }} error={tooShort(temp)} helperText="At least 10 characters" />}
      </ReasonDialog>
    </Box>
  )
}

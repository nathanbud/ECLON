import { Avatar, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, InputAdornment, MenuItem, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography, alpha } from '@mui/material'
import { Alert } from './ui/Alert'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { FiFilter, FiLock, FiSearch, FiShield, FiUser, FiUserPlus, FiUsers } from 'react-icons/fi'
import { grantRole, grantSingleHand, listLockedUsers, listSingleHand, listUsers, revokeRole, revokeSingleHand, setUserEnabled, unlockUser, type AdminUser } from './api'
import { appBackground, glass } from './glass'
import { useMe } from './session'
import PasswordChip from './PasswordChip'
import TemporaryPasswordDialog from './TemporaryPasswordDialog'
import UserProfileDialog from './UserProfileDialog'
import NewUserDialog from './NewUserDialog'
import { ToolbarPortal } from './toolbarSlot'
import { nameCase } from './ui/format'
import { USER_FILTERS, UsersMenu, type UserFilter } from './UsersMenu'
import { ScreenTitle } from './appleUi'
import { notify, notifyError } from './ui/notices'
import { LoadingRow } from './ui/Loading'
import { Explained } from './ui/Explained'
import { labelOf, USER_LEVEL_WORDS } from './ui/labels'
import UserRolesDialog from './UserRolesDialog'
import { AreaTile } from './ui/SideMenu'
import { tint, type Tint } from './theme'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

const OFFICER = 'MEMBERSHIP_OFFICER'

/** Up to two letters for a person's avatar: the first letters of the first and last words of their name, or of their username. */
const initials = (u: AdminUser) => {
  const words = (u.name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase()
  return (words[0] ?? u.username).slice(0, 2).toUpperCase()
}
/** A steady avatar colour per person (decoration only), from their username. */
const AVATAR_TINTS: Tint[] = ['blue', 'purple', 'teal', 'indigo', 'green', 'orange']
const avatarTint = (name: string) => AVATAR_TINTS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_TINTS.length]
const isAdminLevel = (level: string | null) => ['ADMIN', 'SUPERADMIN'].includes((level ?? '').toUpperCase())

/** Lets one person take every step of a loan alone. Needs a reason; it is recorded and can be taken back any time. */
function AloneDialog({ user, onClose, onDone }: { user: AdminUser | null; onClose: () => void; onDone: (message: string) => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!user || !reason.trim()) return
    setBusy(true)
    try {
      await grantSingleHand(user.username, reason.trim())
      onDone(`${user.username} may now do loans alone`)
    } catch (e) {
      notifyError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={!!user} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="alone-title"
      slotProps={{ transition: { onExited: () => setReason('') } }}>
      <DialogTitle id="alone-title">Let {user?.username} do loans alone</DialogTitle>
      <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            Normally the person who encodes a loan application, the one who verifies it, the one who approves it and the ones who approve and post its release voucher must be different.
            This lets <strong>{user?.username}</strong> take every one of those steps alone. They still need the access flag for each step. It is recorded with your name and the reason.
          </DialogContentText>
          <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth autoFocus multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" color="warning" disabled={!reason.trim() || busy}>{busy ? 'Saving…' : 'Allow'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

/**
 * A click anywhere on a user's row opens their account setup, except on the row's own controls (a switch, even a disabled one, or a button), which
 * do their own thing; so the cells guard only their controls, not the whole cell.
 */
function keepToControl(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('button, input, label, a, .MuiSwitch-root')) e.stopPropagation()
}

/** Administrators: who can sign in, their app passwords, and who is a Membership Officer. */
export default function UsersPage({ onAuditLog }: { onAuditLog?: () => void } = {}) {
  const me = useMe()
  const qc = useQueryClient()
  const [filter, setFilter] = useState('')
  const [target, setTarget] = useState<AdminUser | null>(null)
  const [profile, setProfile] = useState<AdminUser | null>(null)
  const [rolesOf, setRolesOf] = useState<AdminUser | null>(null)
  const [busyUser, setBusyUser] = useState<string | null>(null)
  const [alone, setAlone] = useState<AdminUser | null>(null)
  const [adding, setAdding] = useState(false)

  const usersQ = useQuery({ queryKey: ['users'], queryFn: listUsers, enabled: me.admin })
  const { data } = usersQ
  const single = useQuery({ queryKey: ['single-hand'], queryFn: listSingleHand, enabled: me.admin })
  const locked = useQuery({ queryKey: ['locked-users'], queryFn: listLockedUsers, enabled: me.admin, refetchInterval: 20_000 })
  const isLocked = (name: string) => (locked.data ?? []).some((l) => l.username === name.toLowerCase())
  const unlock = async (u: AdminUser) => {
    try { await unlockUser(u.username); notify(`${u.username} can sign in again`); void qc.invalidateQueries({ queryKey: ['locked-users'] }) } catch (e) { notifyError(e) }
  }
  const grants = useMemo(() => new Map((single.data ?? []).map((g) => [g.username.toLowerCase(), g])), [single.data])
  // Which people the list shows, chosen from the Users menu in the title bar; it always opens on everyone.
  const [show, setShow] = useState<UserFilter>('all')
  const showTest = USER_FILTERS.find((x) => x.key === show)!.test
  const typed = filter.trim().toLowerCase()
  const rows = (data ?? []).filter((u) => showTest(u, isLocked) && (!typed || `${u.username} ${u.name ?? ''}`.toLowerCase().includes(typed)))
  const counts = data ? Object.fromEntries(USER_FILTERS.map((x) => [x.key, data.filter((u) => x.test(u, isLocked)).length])) as Record<UserFilter, number> : null

  // Ctrl+N (⌘N on a Mac) adds a new user, as it starts a new member on Member Profile. Not while a dialog or menu is open, nor before the list has loaded
  // (the New user window copies permissions from it).
  const mayNew = me.admin && !!data
  const mayNewRef = useRef(mayNew)
  mayNewRef.current = mayNew
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'n' || e.repeat) return
      if (document.querySelector('.MuiModal-root:not(.MuiModal-hidden), [role="dialog"], [role="listbox"], [role="menu"]')) return
      e.preventDefault() // the browser would open a new window of its own
      if (mayNewRef.current) setAdding(true)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const toggleOfficer = async (u: AdminUser, on: boolean) => {
    setBusyUser(u.username)
    try {
      if (on) {
        // granting the role also switches on every permission on the person's Member tab
        const granted = await grantRole(u.username, OFFICER)
        const n = granted?.switchedOn?.length ?? 0
        notify(`${u.username} is now a Membership Officer` + (n ? `, and ${n} Member permission${n === 1 ? ' was' : 's were'} switched on` : ', with every Member permission on'))
      } else {
        await revokeRole(u.username, OFFICER)
        notify(`${u.username} is no longer a Membership Officer. Their Member permissions are unchanged.`)
      }
      await Promise.all([qc.invalidateQueries({ queryKey: ['users'] }), qc.invalidateQueries({ queryKey: ['user-profile'] })])
    } catch (e) {
      notifyError(e)
    } finally {
      setBusyUser(null)
    }
  }

  // Switching an account off asks first (the person is signed out on their next action); switching it back on does not.
  const [disabling, setDisabling] = useState<AdminUser | null>(null)
  const setEnabled = async (u: AdminUser, on: boolean) => {
    setDisabling(null)
    setBusyUser(u.username)
    try {
      await setUserEnabled(u.username, on)
      await Promise.all([qc.invalidateQueries({ queryKey: ['users'] }), qc.invalidateQueries({ queryKey: ['user-profile'] })])
      notify(on ? `${u.username} can sign in again` : `${u.username} is switched off and can no longer sign in`)
    } catch (e) {
      notifyError(e)
    } finally {
      setBusyUser(null)
    }
  }

  const toggleAlone = async (u: AdminUser, on: boolean) => {
    if (on) { setAlone(u); return }
    setBusyUser(u.username)
    try {
      await revokeSingleHand(u.username)
      await qc.invalidateQueries({ queryKey: ['single-hand'] })
      notify(`${u.username} needs other people for loans again`)
    } catch (e) {
      notifyError(e)
    } finally {
      setBusyUser(null)
    }
  }

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      {me.admin && (
        <ToolbarPortal>
          <UsersMenu onNew={() => setAdding(true)} mayNew={mayNew} filter={show} onFilter={setShow} counts={counts} onAuditLog={onAuditLog} />
        </ToolbarPortal>
      )}
      <Box sx={{ maxWidth: 1200, mx: 'auto', display: 'grid', gap: 2 }}>
        <Box sx={(t) => ({ ...glass(t), p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' })}>
          <AreaTile color="blue"><FiUsers /></AreaTile>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <ScreenTitle title="Users">
              Add a person with New user. Select a person to see their account setup, issue them a temporary password, and choose who is a Membership Officer.
              Membership Officer gives every permission on their Member tab; Loans alone lets one person take every step of a loan, with a reason on record.
            </ScreenTitle>
            {data && (
              <Typography variant="body2" color="text.secondary">
                {data.length} {data.length === 1 ? 'user' : 'users'}, {counts?.enabled ?? 0} enabled
                {(counts?.password ?? 0) > 0 ? `, ${counts?.password} needing a password` : ''}{(counts?.locked ?? 0) > 0 ? `, ${counts?.locked} locked out` : ''}
              </Typography>
            )}
          </Box>
          {me.admin && (
            <Tooltip title={`New user (${isMac ? '⌘N' : 'Ctrl+N'})`}>
              <span><Button variant="contained" startIcon={<FiUserPlus />} onClick={() => setAdding(true)} disabled={!data} aria-keyshortcuts={isMac ? 'Meta+N' : 'Control+N'}>New user</Button></span>
            </Tooltip>
          )}
        </Box>

        {!me.admin && <Alert severity="info">Only administrators can manage users.</Alert>}
        {me.admin && (
          <Box sx={(t) => ({ ...glass(t), p: 1.5 })}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5, flexWrap: 'wrap' }}>
              <TextField
                placeholder="Search by username or name" value={filter} onChange={(e) => setFilter(e.target.value)} sx={{ flex: '1 1 280px', maxWidth: 520 }}
                slotProps={{ input: { startAdornment: <InputAdornment position="start"><FiSearch /></InputAdornment> }, htmlInput: { 'aria-label': 'Search by username or name' } }}
              />
              <TextField select label="Show" value={show} onChange={(e) => setShow(e.target.value as UserFilter)} sx={{ width: 240 }}
                slotProps={{ input: { startAdornment: <InputAdornment position="start"><FiFilter /></InputAdornment> } }}>
                {USER_FILTERS.map((x) => <MenuItem key={x.key} value={x.key}>{x.label}{counts ? ` (${counts[x.key]})` : ''}</MenuItem>)}
              </TextField>
              {(show !== 'all' || typed) && <Button size="small" onClick={() => { setShow('all'); setFilter('') }}>Show everyone</Button>}
            </Box>
            <Box sx={{ overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 1 }}>
              <Table size="small" aria-label="Users">
                <TableHead>
                  <TableRow sx={(t) => ({ '& th': { bgcolor: alpha(t.palette.text.primary, 0.035) } })}>
                    <TableCell>User</TableCell><TableCell>Status</TableCell><TableCell>Level and roles</TableCell>
                    <TableCell>Password</TableCell><TableCell align="center">Membership Officer</TableCell><TableCell align="center">Loans alone</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  <LoadingRow q={usersQ} what="the users" />
                  {rows.map((u) => {
                    const self = u.username.toLowerCase() === me.username.toLowerCase()
                    const grant = grants.get(u.username.toLowerCase())
                    const id = (what: string) => `user-${u.username}-${what}`
                    return (
                      <TableRow
                        key={u.username} hover tabIndex={0} sx={{ cursor: 'pointer' }}
                        onClick={() => setProfile(u)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setProfile(u) }}
                        aria-label={`Open ${u.username}'s account setup`}
                      >
                        <TableCell>
                          {/* A switched-off account says so in a chip; its text stays at full strength (fading the row made it unreadable). */}
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                            <Avatar aria-hidden sx={(t) => {
                              const c = tint[avatarTint(u.username)][t.palette.mode === 'dark' ? 1 : 0]
                              return { width: 34, height: 34, typography: 'subtitle2', bgcolor: alpha(c, 0.16), color: t.palette.text.primary }
                            }}>{initials(u)}</Avatar>
                            <Box sx={{ minWidth: 0 }}>
                              <Typography variant="subtitle2" component="p">{u.username}</Typography>
                              <Typography variant="body2" color="text.secondary">{u.name ? nameCase(u.name) : '—'}</Typography>
                            </Box>
                          </Box>
                        </TableCell>
                        <TableCell onClick={keepToControl}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap' }}>
                          <Explained id={id('enabled')} why={self ? 'You cannot switch off your own account' : u.enabled ? 'Switch off: they can no longer sign in' : 'Switch on: they can sign in again'}>
                            <Switch
                              checked={u.enabled}
                              disabled={busyUser === u.username || self}
                              onChange={(_, on) => { if (on) void setEnabled(u, true); else setDisabling(u) }}
                              slotProps={{ input: { 'aria-label': `Enabled, ${u.username}`, 'aria-describedby': id('enabled') } }}
                            />
                          </Explained>
                          {u.enabled
                            ? <Chip size="small" variant="outlined" color="success" label="Active" />
                            : <Chip size="small" variant="outlined" label="Disabled" />}
                          </Box>
                        </TableCell>
                        <TableCell onClick={keepToControl}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap' }}>
                            <Box component="span" aria-hidden sx={{ display: 'grid', color: isAdminLevel(u.level) ? 'primary.main' : 'text.secondary' }}>{isAdminLevel(u.level) ? <FiShield /> : <FiUser />}</Box>
                            {labelOf(u.level, USER_LEVEL_WORDS)}
                            <Button size="small" onClick={() => setRolesOf(u)} aria-label={`Roles of ${u.username}`}>
                              Roles{u.roles.filter((r) => r !== OFFICER).length > 0 ? ` (${u.roles.filter((r) => r !== OFFICER).length})` : ''}
                            </Button>
                          </Box>
                        </TableCell>
                        <TableCell onClick={keepToControl}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <PasswordChip u={u} />
                            {isLocked(u.username) && <Button size="small" color="warning" onClick={() => void unlock(u)}>Locked: unlock</Button>}
                            <Button size="small" startIcon={<FiLock />} disabled={!u.enabled} onClick={() => setTarget(u)}>
                              {u.passwordState === 'NONE' ? 'Issue' : 'Reissue'}
                            </Button>
                          </Box>
                        </TableCell>
                        <TableCell align="center" onClick={keepToControl}>
                          <Explained id={id('officer')} why={u.roles.includes(OFFICER) ? 'Take the role away (their Member permissions stay as they are)' : 'Make a Membership Officer: also switches on every permission on their Member tab'}>
                            <Switch
                              checked={u.roles.includes(OFFICER)} disabled={!u.enabled || busyUser === u.username}
                              onChange={(_, on) => void toggleOfficer(u, on)}
                              slotProps={{ input: { 'aria-label': `Membership Officer, ${u.username}`, 'aria-describedby': id('officer') } }}
                            />
                          </Explained>
                        </TableCell>
                        <TableCell align="center" onClick={keepToControl}>
                          <Explained id={id('alone')} why={grant ? `Allowed by ${grant.grantedBy}: ${grant.reason}` : self ? 'You cannot allow this for yourself' : ''}>
                            <Switch
                              checked={!!grant}
                              disabled={!u.enabled || busyUser === u.username || self}
                              onChange={(_, on) => void toggleAlone(u, on)}
                              slotProps={{ input: { 'aria-label': `Loans alone, ${u.username}`, ...(grant || self ? { 'aria-describedby': id('alone') } : {}) } }}
                            />
                          </Explained>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                  {data && rows.length === 0 && (
                    <TableRow><TableCell colSpan={6}><Typography sx={{ p: 2, textAlign: 'center' }} color="text.secondary">No users match.</Typography></TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </Box>
            {data && (
              <Typography variant="body2" color="text.secondary" role="status" sx={{ px: 0.5, pt: 1.25 }}>
                Showing {rows.length} of {data.length} {data.length === 1 ? 'user' : 'users'}
              </Typography>
            )}
          </Box>
        )}
      </Box>

      {rolesOf && <UserRolesDialog user={rolesOf} onClose={() => setRolesOf(null)} onNotice={notify} />}
      <UserProfileDialog user={profile} onClose={() => setProfile(null)} onSetPassword={setTarget} onToggleOfficer={(u, on) => void toggleOfficer(u, on)} onNotice={notify} busy={busyUser !== null} />
      <TemporaryPasswordDialog
        user={target} onClose={() => setTarget(null)}
        onIssued={(u) => { notify(`Temporary password issued for ${u.username}`); void qc.invalidateQueries({ queryKey: ['users'] }); void qc.invalidateQueries({ queryKey: ['user-profile'] }) }}
      />
      <NewUserDialog
        open={adding} users={data ?? []} onClose={() => setAdding(false)}
        onCreated={(u) => { notify(`${u.username} was created`); void qc.invalidateQueries({ queryKey: ['users'] }) }}
      />
      <Dialog open={!!disabling} onClose={() => setDisabling(null)} aria-labelledby="disable-title">
        <DialogTitle id="disable-title">Switch off {disabling?.username}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {disabling?.name ? `${nameCase(disabling.name)} ` : 'They '}will no longer be able to sign in. If they are signed in now, they are signed out on their next action.
            Nothing they did is removed, and you can switch the account on again at any time. The change is written to the audit log.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDisabling(null)} autoFocus>Cancel</Button>
          <Button color="error" variant="contained" onClick={() => disabling && void setEnabled(disabling, false)}>Switch off</Button>
        </DialogActions>
      </Dialog>
      <AloneDialog user={alone} onClose={() => setAlone(null)} onDone={(m) => { setAlone(null); notify(m); void qc.invalidateQueries({ queryKey: ['single-hand'] }) }} />
    </Box>
  )
}

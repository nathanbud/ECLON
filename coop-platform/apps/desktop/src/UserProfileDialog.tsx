import { Autocomplete, Avatar, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, FormControlLabel, ListItemIcon, ListItemText, Menu, IconButton, MenuItem, Tab, Tabs, TextField, Tooltip, Typography, type Theme } from '@mui/material'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { FiChevronDown, FiLock, FiX } from 'react-icons/fi'
import { Allowed } from './ui/Allowed'
import { VscChromeRestore } from 'react-icons/vsc'
import {
  getUserProfile, grantSingleHand, saveHeldJobRoles, saveUserProfile, saveUserTransactionTypes,
  type AdminUser, type UserField, type UserSection,
} from './api'
import { appBackground, glass } from './glass'
import PasswordChip from './PasswordChip'
import { nameCase } from './ui/format'
import { notifyError } from './ui/notices'
import { LoadingBlock } from './ui/Loading'
import { tileFill } from './theme'
import { useMe } from './session'
import UserRolesPanel from './UserRolesPanel'
import TransactionTypesPanel from './TransactionTypesPanel'
import LoansAloneCard, { type AloneDraft } from './LoansAloneCard'
import JobRolesCard, { type HeldDraft } from './JobRolesCard'
import { roleLabel } from './userRoles'
import { ACTIONS, mod } from './profile/ClientMenu'
import { RADIUS } from './theme'
import { flatIcon, titleBar } from './titleBar'
import { WindowButtons } from './TopBar'
import { useLeaveGuard } from './leaveGuard'

/** A person's access by the work it is for: who they are, their roles, then the settings of each kind of work, and the per-type rights last. */
const TABS = [
  { label: 'Profile', key: 'general' }, { label: 'Roles', key: 'roles' }, { label: 'Teller and cash', key: 'transactions' },
  { label: 'Loans', key: 'receivables' }, { label: 'Members', key: 'client' }, { label: 'Transaction types', key: 'transaction-types' },
]

const fmtDate = (s: string) => `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}`

// ---- edit state ---------------------------------------------------------------------------------------------------
// While editing, every change is kept here, keyed by column (or by "code|permission" for the transaction types table),
// together with the value it started from.

interface Edit {
  editing: boolean
  draft: Record<string, { from: string | null; to: string | null }>
  set: (key: string, from: string | null, to: string | null) => void
  trans: Record<string, { code: number; column: string; allowed: boolean; from: boolean }>
  setTrans: (code: number, column: string, from: boolean, allowed: boolean) => void
}
const EditCtx = createContext<Edit>({ editing: false, draft: {}, set: () => {}, trans: {}, setTrans: () => {} })
const useEdit = () => useContext(EditCtx)

function display(f: UserField): string | null {
  if (f.value == null) return null
  if (f.kind === 'date') return fmtDate(f.value)
  if (f.kind === 'money') {
    const n = Number(f.value)
    return Number.isNaN(n) ? f.value : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
  return f.value
}

const inputSx = (live: boolean) => ({
  '& .MuiOutlinedInput-root': { backgroundColor: live ? 'background.paper' : 'transparent' },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: live ? 'text.disabled' : 'divider' },
  ...(live ? {} : { '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'divider' } }),
}) as const

/** One field of the account setup: read-only, or an input that fits its type while the person is being edited. */
function FieldInput({ f }: { f: UserField }) {
  const { editing, draft, set } = useEdit()
  const live = editing && f.editable
  const from = f.raw ?? null
  const current = draft[f.key] ? draft[f.key].to : from

  if (f.kind === 'note') {
    const allowed = (f.value ?? '').startsWith('Allowed')
    return (
      <Box>
        <Allowed on={allowed} label={f.label} />
        <Typography variant="body2" sx={{ ml: 3.25 }} color={allowed ? 'text.secondary' : 'warning.main'}>{f.value}</Typography>
        {f.hint && <Typography variant="body2" sx={{ ml: 3.25 }} color="text.secondary">{f.hint}</Typography>}
      </Box>
    )
  }

  if (f.kind === 'bool') {
    const on = (live ? current : from) === '1'
    const hint = f.hint && <Typography variant="body2" sx={{ ml: live ? 3.75 : 3.25, mt: live ? -0.75 : 0 }} color="text.secondary">{f.hint}</Typography>
    if (!live) return <Box><Allowed on={on} label={f.label} />{hint}</Box>
    return (
      <Box>
        <FormControlLabel
          label={<Typography>{f.label}</Typography>}
          control={<Checkbox size="small" checked={on} onChange={(e) => set(f.key, from, e.target.checked ? '1' : '0')} />}
        />
        {hint}
      </Box>
    )
  }

  if (f.kind === 'list') {
    const options = f.options ?? []
    const chosen = (current ?? '').split(',').map((x) => x.trim()).filter(Boolean)
    const label = (v: string) => options.find((o) => o.value === v)?.label ?? v
    if (!live) {
      return (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 500, mb: 0.5 }} color="text.secondary">{f.label}</Typography>
          {chosen.length
            ? <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>{chosen.map((v) => <Chip key={v} size="small" variant="outlined" label={label(v)} />)}</Box>
            : <Typography color="text.disabled">—</Typography>}
        </Box>
      )
    }
    return (
      <Autocomplete
        multiple size="small" options={options.map((o) => o.value)} getOptionLabel={label} value={chosen}
        onChange={(_, v) => set(f.key, from, v.length ? v.join(',') : null)}
        renderInput={(params) => <TextField {...params} label={f.label} sx={inputSx(true)} slotProps={{ ...params.slotProps, inputLabel: { ...params.slotProps.inputLabel, shrink: true } }} />}
      />
    )
  }

  if (f.options && f.kind === 'text') {
    return (
      <TextField
        select label={f.label} value={live ? current ?? '' : from ?? ''} fullWidth sx={inputSx(live)}
        onChange={live ? (e) => set(f.key, from, e.target.value || null) : undefined}
        slotProps={{ input: { readOnly: !live }, inputLabel: { shrink: true }, select: { displayEmpty: true } }}
      >
        <MenuItem value=""><em>—</em></MenuItem>
        {f.options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
      </TextField>
    )
  }

  const text = live ? current ?? '' : display(f) ?? ''
  return (
    <TextField
      label={f.label} value={text} placeholder="—" fullWidth
      multiline={!live || (f.kind !== 'date' && f.kind !== 'number' && f.kind !== 'money')} maxRows={4}
      type={live && f.kind === 'date' ? 'date' : undefined}
      onChange={live ? (e) => set(f.key, from, e.target.value || null) : undefined}
      slotProps={{
        input: { readOnly: !live }, inputLabel: { shrink: true },
        htmlInput: live && (f.kind === 'number' || f.kind === 'money') ? { inputMode: f.kind === 'number' ? 'numeric' : 'decimal' } : {},
      }}
      sx={inputSx(live)}
    />
  )
}

/** Allowed or not, shown as an icon and a hidden word so colour is never the only signal. */
function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box sx={(t) => ({ p: 1.5, mb: 1.5, breakInside: 'avoid', ...glass(t) })}>
      <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 1 }} color="text.secondary">{title}</Typography>
      {children}
    </Box>
  )
}

function Sections({ sections }: { sections: UserSection[] }) {
  return (
    <Box sx={{ columns: '340px', columnGap: '12px' }}>
      {sections.map((sec) => {
        // A section whose settings carry notes (the loan process) is a list in its own order, one setting under the other, so each note sits under its setting.
        if (sec.fields.some((f) => f.hint)) {
          return (
            <Card key={sec.title} title={sec.title}>
              <Box sx={{ display: 'grid', gap: 1.25 }}>{sec.fields.map((f) => <FieldInput key={f.key} f={f} />)}</Box>
            </Card>
          )
        }
        const flags = sec.fields.filter((f) => f.kind === 'bool')
        const lists = sec.fields.filter((f) => f.kind === 'list')
        const values = sec.fields.filter((f) => f.kind !== 'bool' && f.kind !== 'list')
        return (
          <Card key={sec.title} title={sec.title}>
            {values.length > 0 && (
              <Box sx={{ display: 'grid', gap: '12px 14px', gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))', mb: flags.length || lists.length ? 1.5 : 0 }}>
                {values.map((f) => <FieldInput key={f.key} f={f} />)}
              </Box>
            )}
            {lists.map((f) => <Box key={f.key} sx={{ mb: flags.length ? 2 : 0 }}><FieldInput f={f} /></Box>)}
            {flags.length > 0 && (
              <Box sx={{ display: 'grid', gap: 0.75, gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
                {flags.map((f) => <FieldInput key={f.key} f={f} />)}
              </Box>
            )}
          </Card>
        )
      })}
    </Box>
  )
}

const TITLE_BAR_H = 44
/** Lets a window of its own be moved by dragging its toolbar (it has no system title bar). */
const DRAG = { 'data-tauri-drag-region': '' }

/** The record actions of the person's window, as in the member profile: Edit, Save and Cancel with their shortcuts. */
const RECORD_ACTIONS = ACTIONS.filter((a) => ['Edit', 'Save', 'Cancel'].includes(a.label))

/**
 * The "Account" menu in the window's header, like the member profile's "Member Profile" menu: Edit, Save and Cancel, each with its shortcut, disabled
 * while it cannot run, and why editing is not possible under them.
 */
function AccountMenu({ runs, note }: { runs: Record<string, (() => void) | undefined>; note: string | null }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const close = () => setAnchor(null)
  return (
    <>
      <Button onClick={(e) => setAnchor(e.currentTarget)} endIcon={<FiChevronDown />} aria-haspopup="menu" aria-expanded={!!anchor}
        sx={{ color: 'inherit', fontWeight: 400, px: 0.75, py: 0.25, minWidth: 0, borderRadius: `${RADIUS}px`, '& .MuiButton-endIcon': { ml: 0.25 }, '&:hover': { bgcolor: 'action.hover' } }}>
        Account
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={close} slotProps={{ paper: { sx: { borderRadius: `${RADIUS}px`, minWidth: 240, mt: 0.5 } } }}>
        {RECORD_ACTIONS.map((a) => (
          <MenuItem key={a.label} disabled={!runs[a.label]} onClick={() => { close(); runs[a.label]?.() }}>
            <ListItemIcon sx={{ minWidth: 32 }}>{a.icon}</ListItemIcon>
            <ListItemText>{a.label}</ListItemText>
            <Typography variant="body2" component="span" sx={{ ml: 4, fontVariantNumeric: 'tabular-nums' }} color="text.secondary">{a.shortcut}</Typography>
          </MenuItem>
        ))}
        {note && <Divider />}
        {note && <Typography variant="body2" sx={{ px: 2, py: 0.75, maxWidth: 260 }} color="text.secondary">{note}</Typography>}
      </Menu>
    </>
  )
}

/**
 * Everything a person may do, in one window: Profile (who they are, sign-in, department), Roles, then Teller and cash, Loans, Members and
 * Transaction types. The settings are edited with Edit, then Save, when editing is on and the account is not their own; nothing can be switched before Edit. Roles and the Loans alone
 * exception, once editing, change at once with their switch. Every change is in the audit log.
 */
export default function UserProfileDialog({ user, onClose, onSetPassword, onNotice, own }: {
  user: AdminUser | null
  onClose: () => void
  onSetPassword: (u: AdminUser) => void
  onNotice: (message: string) => void
  /** In a window of its own (UserWindow): fills it, its toolbar moves the window, and its window buttons act on that window. */
  own?: { maximized: boolean; onMinimize: () => void; onMaximize: () => void }
}) {
  const me = useMe()
  const qc = useQueryClient()
  const [tab, setTab] = useState(0)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Edit['draft']>({})
  const [trans, setTransDraft] = useState<Edit['trans']>({})
  // working alone: the steps ticked and the reason, while they differ from what is saved (saved with the rest by Save)
  const [alone, setAlone] = useState<AloneDraft | null>(null)
  // job roles ticked or unticked in this edit (Roles tab), recorded with Save
  const [held, setHeld] = useState<HeldDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [discarding, setDiscarding] = useState<null | 'cancel' | 'close'>(null)
  // Minimized: the window steps aside to a small bar at the foot of the screen, keeping its edits; maximized: it fills the screen.
  const [minimized, setMinimized] = useState(false)
  const [maximized, setMaximized] = useState(false)

  const username = user?.username ?? ''
  const profileQ = useQuery({
    queryKey: ['user-profile', username], queryFn: () => getUserProfile(username), enabled: !!user, staleTime: 30_000,
  })
  const profile = profileQ.data
  const self = username.toLowerCase() === me.username.toLowerCase()
  const key = TABS[tab].key
  const changes = Object.keys(draft).length + Object.keys(trans).length + (alone ? 1 : 0) + (held?.changed ? 1 : 0)

  const set: Edit['set'] = (k, from, to) =>
    setDraft((d) => {
      const next = { ...d }
      if ((from ?? '') === (to ?? '')) delete next[k]
      else next[k] = { from, to }
      return next
    })
  const setTrans: Edit['setTrans'] = (code, column, from, allowed) =>
    setTransDraft((d) => {
      const next = { ...d }
      const k = `${code}|${column}`
      if (from === allowed) delete next[k]
      else next[k] = { code, column, allowed, from }
      return next
    })

  const leave = () => { setEditing(false); setDraft({}); setTransDraft({}); setAlone(null); setHeld(null); setDiscarding(null) }
  const cancel = () => (changes > 0 ? setDiscarding('cancel') : leave())
  // closing from a minimized window: the dialog has already gone, so it is put back as new here
  const shut = () => { if (minimized) { setTab(0); setMaximized(false) } setMinimized(false) }
  const requestClose = () => { if (editing && changes > 0) setDiscarding('close'); else { leave(); shut(); onClose() } }

  const save = async () => {
    if (!user || changes === 0) return
    if (alone?.adds && !alone.reason.trim()) { notifyError('Write why this person may work alone (Loans > Working alone), so it can be recorded. Nothing was saved yet.'); return }
    if (held?.changed && held.clashes.length && !held.reason.trim()) { notifyError(`Write why ${user.username} may hold ${held.clashes.join(', ')} (Roles > Job roles), so it can be recorded. Nothing was saved yet.`); return }
    setSaving(true)
    try {
      if (Object.keys(draft).length) await saveUserProfile(user.username, draft)
      if (Object.keys(trans).length) await saveUserTransactionTypes(user.username, Object.values(trans).map(({ code, column, allowed }) => ({ code, column, allowed })))
      if (alone) await grantSingleHand(user.username, alone.reason.trim() || null, alone.steps)
      if (held?.changed) await saveHeldJobRoles(user.username, held.codes, held.clashes.length ? held.reason.trim() : null)
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['single-hand'] }),
        qc.invalidateQueries({ queryKey: ['job-roles'] }),
        qc.invalidateQueries({ queryKey: ['user-profile', user.username] }),
        qc.invalidateQueries({ queryKey: ['user-transaction-types', user.username] }),
        qc.invalidateQueries({ queryKey: ['users'] }),
      ])
      leave()
      onNotice(`Saved changes to ${user.username}`)
    } catch (e) {
      notifyError(e)
    } finally {
      setSaving(false)
    }
  }

  // leaving the Users screen from the title bar (Home, the menu, search) asks first while changes are not saved
  useLeaveGuard(user && editing && changes > 0 ? `${changes} change${changes === 1 ? '' : 's'} to ${username} not saved.` : null)
  const editReason = profile && !profile.canEdit ? profile.editNote ?? 'This account cannot be edited.' : null
  // the record actions, each only while it can run (Ctrl/Cmd+E, Ctrl/Cmd+S, Esc), as in the member profile
  const runs: Record<string, (() => void) | undefined> = {
    Edit: profile?.canEdit && !editing ? () => setEditing(true) : undefined,
    Save: editing && changes > 0 && !saving ? () => { void save() } : undefined,
    Cancel: editing && !saving ? cancel : undefined,
  }
  useEffect(() => {
    if (!own || !user || discarding) return
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return
      e.preventDefault()
      if (editing) { if (!saving) cancel() } else requestClose()
    }
    // the system asks to close the window (Alt+F4) while changes are not saved: ask here first (detachedWindow.revealThisWindow)
    const asked = () => requestClose()
    window.addEventListener('keydown', on)
    window.addEventListener('coop:close-requested', asked)
    return () => { window.removeEventListener('keydown', on); window.removeEventListener('coop:close-requested', asked) }
  })
  useEffect(() => {
    if (!user || discarding) return
    const on = (e: KeyboardEvent) => {
      const a = RECORD_ACTIONS.find((x) => x.label !== 'Cancel' && x.match(e))
      if (a && mod(e)) { e.preventDefault(); runs[a.label]?.() }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  const body = (
    <>
        {/* Toolbar, like the app's title bar: the Account menu, then its record actions as buttons with their shortcuts, and Close */}
        <Box role="toolbar" aria-label="Account actions" {...(own ? DRAG : {})} sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 0.5, pl: 1.25, pr: 0, flexShrink: 0, ...titleBar(t) })}>
          <AccountMenu runs={runs} note={editReason} />
          {RECORD_ACTIONS.map((a) => (
            <Tooltip key={a.label} title={`${a.label} (${a.shortcut})`}>
              <span>
                <IconButton size="small" sx={flatIcon} aria-label={a.label} disabled={!runs[a.label]} onClick={() => runs[a.label]?.()}
                  aria-keyshortcuts={a.label === 'Cancel' ? 'Escape' : `Control+${a.label[0]}`}>{a.icon}</IconButton>
              </span>
            </Tooltip>
          ))}
          <Box {...(own ? DRAG : {})} sx={{ flex: 1, alignSelf: 'stretch' }} />
          {(editing || editReason) && (
            <Typography variant="body2" role="status" noWrap sx={{ maxWidth: 360, opacity: 0.8 }}>
              {editing ? (saving ? 'Saving…' : changes === 0 ? 'Editing. No changes yet.' : `Editing. ${changes} change${changes === 1 ? '' : 's'} not saved.`) : editReason}
            </Typography>
          )}
          {own
            ? <WindowButtons maximized={own.maximized} onMinimize={own.onMinimize} onMaximize={own.onMaximize} onClose={requestClose} />
            : <WindowButtons label="This window" maximized={maximized} onMinimize={() => setMinimized(true)} onMaximize={() => setMaximized((m) => !m)} onClose={requestClose} />}
        </Box>

        {/* Header */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.5, py: 1.25 }}>
          <Avatar variant="rounded" sx={{ width: 40, height: 40, typography: 'h6', color: '#fff', bgcolor: tileFill.indigo }}>
            {(profile?.name ?? username).split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
          </Avatar>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography id="user-profile-title" variant="h5" component="h2" noWrap>{profile?.name ? nameCase(profile.name) : username} <Typography component="span" sx={{ fontWeight: 400 }} color="text.secondary">{username}</Typography></Typography>
          </Box>
          {profile && (
            <Box sx={{ display: 'flex', gap: 0.75 }}>
              <Chip size="small" variant="outlined" color={profile.enabled ? 'success' : 'default'} label={profile.enabled ? 'Enabled' : 'Disabled'} />
              {profile.roles.map((r) => <Chip key={r} size="small" color="primary" variant="outlined" label={roleLabel(r)} />)}
            </Box>
          )}
        </Box>

        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto" aria-label="Account setup sections"
          sx={{ px: 2, borderTop: 1, borderBottom: 1, borderColor: 'divider', minHeight: 40, '& .MuiTab-root': { minHeight: 40 } }}>
          {TABS.map((t) => <Tab key={t.key} label={t.label} />)}
        </Tabs>

        <DialogContent sx={{ flex: 1, p: 1.5, minHeight: 0, overflow: 'auto' }}>
          <LoadingBlock q={profileQ} what="the account setup" />
          {profile && user && (
            <>
              {key === 'general' && (
                <Box sx={(t) => ({ mb: 1.5, p: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', ...glass(t) })}>
                  <Box sx={{ flex: 1, minWidth: 220 }}>
                    <Typography variant="subtitle2" component="p">Sign-in for this app</Typography>
                    <Typography variant="body2" color="text.secondary">
                      They choose their own password. You can only issue a temporary one, which they replace the first time they sign in.
                    </Typography>
                  </Box>
                  <PasswordChip u={user} />
                  <Button size="small" variant="outlined" startIcon={<FiLock />} disabled={!profile.enabled} onClick={() => onSetPassword(user)}>
                    {user.passwordState === 'NONE' ? 'Issue temporary password' : 'Reissue temporary password'}
                  </Button>
                </Box>
              )}
              {key === 'roles'
                ? <>
                  <JobRolesCard username={username} profile={profile} editing={editing} draft={draft} set={set} trans={trans} setTrans={setTrans} held={held} onHeld={setHeld} />
                  <UserRolesPanel key={username} username={username} roles={profile.roles} enabled={profile.enabled} self={self} editing={editing} />
                </>
                : key === 'transaction-types' ? (
                  <TransactionTypesPanel username={username} changes={trans} editing={editing} change={setTrans} />
                ) : key === 'receivables' ? (
                  // the loan steps and working alone side by side; one under the other in a narrow window
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '12px', alignItems: 'start' }}>
                    <Sections sections={profile.tabs[key] ?? []} />
                    <LoansAloneCard username={username} enabled={profile.enabled} self={self} editing={editing} draft={alone} onChange={setAlone} />
                  </Box>
                ) : <Sections sections={profile.tabs[key] ?? []} />}
              {key !== 'transaction-types' && (
                <Typography variant="body2" sx={{ mt: 2 }} color="text.secondary">
                  Changes saved here are recorded in the audit log.
                </Typography>
              )}
            </>
          )}
        </DialogContent>
    </>
  )

  return (
    <EditCtx.Provider value={{ editing, draft, set, trans, setTrans }}>
      {own ? (
        <Box component="main" aria-labelledby="user-profile-title" sx={(t) => ({ height: '100dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: appBackground(t) })}>
          {body}
        </Box>
      ) : (
      <Dialog
        open={!!user && !minimized} fullScreen={maximized} disableEnforceFocus onClose={(_, reason) => { if (reason === 'escapeKeyDown' && editing) { if (!saving) cancel() } else requestClose() }} fullWidth maxWidth="xl" aria-labelledby="user-profile-title"
        slotProps={{
          transition: { onExited: () => { if (!minimized) { setTab(0); leave(); setMaximized(false) } } },
          // below the app's title bar, which stays in view and in use: logo and menu, Home, search, business day, clock, the person, window buttons
          root: { sx: { top: TITLE_BAR_H } },
          // a window inside the app: M still opens the menu of screens over it (nav/menuKey.ts)
          paper: { ...({ 'data-app-window': true } as object), sx: (t: Theme) => ({ ...glass(t, { elevated: true }), height: maximized ? '100%' : '94vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }) },
        }}
      >
        {body}
      </Dialog>
      )}

      {user && minimized && (
        <Box role="region" aria-label={`${username}, minimized`} sx={(t) => ({
          position: 'fixed', left: 16, bottom: 16, zIndex: t.zIndex.modal - 1, display: 'flex', alignItems: 'center', gap: 1, pl: 1.5, pr: 0.5, py: 0.5,
          ...glass(t, { elevated: true }),
        })}>
          <Typography variant="subtitle2" component="p" noWrap sx={{ maxWidth: 260 }}>{profile?.name ? nameCase(profile.name) : username}</Typography>
          {editing && changes > 0 && <Chip size="small" color="warning" variant="outlined" label={`${changes} not saved`} />}
          <Tooltip title="Restore"><IconButton size="small" sx={flatIcon} aria-label={`Restore ${username}`} onClick={() => setMinimized(false)}><VscChromeRestore /></IconButton></Tooltip>
          <Tooltip title="Close"><IconButton size="small" sx={flatIcon} aria-label={`Close ${username}`} onClick={requestClose}><FiX /></IconButton></Tooltip>
        </Box>
      )}

      <Dialog open={discarding !== null} onClose={() => setDiscarding(null)} aria-labelledby="discard-user-title">
        <DialogTitle id="discard-user-title">Discard changes?</DialogTitle>
        <DialogContent><DialogContentText>{changes} change{changes === 1 ? '' : 's'} will be lost.</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscarding(null)} autoFocus>Keep editing</Button>
          <Button color="error" onClick={() => { const closing = discarding === 'close'; leave(); if (closing) { shut(); onClose() } }}>Discard</Button>
        </DialogActions>
      </Dialog>
    </EditCtx.Provider>
  )
}

import { Box, Button, Checkbox, Chip, Divider, FormControlLabel, FormGroup, List, MenuItem, TextField, Typography, alpha } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import {
  FiBookOpen, FiCalendar, FiCreditCard, FiGrid, FiHash, FiLayers, FiLock, FiMonitor, FiPercent, FiSend, FiShield, FiSliders, FiToggleRight, FiType, FiUserCheck, FiUsers,
} from 'react-icons/fi'
import { getChart } from './api'
import {
  approvePolicyChange, changePolicy, getPolicies, rejectPolicyChange, typeClassOf, withdrawPolicyChange, type Policies, type Policy,
} from './api/policies'
import { cannotChange, shown, standing, valueProblem } from './policyRules'
import { EASE, Hinted, InfoTip, ReasonDialog, ScreenTitle, SearchField } from './appleUi'
import { appBackground, glass } from './glass'
import { when } from './profile/format'
import type { Tint } from './theme'
import { AccountPicker } from './ui/AccountPicker'
import { Alert } from './ui/Alert'
import { useFoldedMenu } from './ui/foldedMenu'
import { PesoIcon } from './ui/moneyIcons'
import { AreaTile, FoldButton, MenuRow } from './ui/SideMenu'
import { LoadingBlock } from './ui/Loading'
import { notify, notifyError } from './ui/notices'

const KEY = ['policies']

function useChartSearch() {
  const chart = useQuery({ queryKey: ['chart'], queryFn: getChart })
  return async (q: string) => {
    const t = q.trim().toLowerCase()
    return (chart.data ?? [])
      .filter((a) => !a.summary && !a.disabled && (a.code.startsWith(t) || (a.name ?? '').toLowerCase().includes(t)))
      .slice(0, 20).map((a) => ({ code: a.code, description: a.name ?? '' }))
  }
}

/** The value box of the change dialog, by kind. */
function ValueInput({ p, data, value, name, onChange }: { p: Policy; data: Policies; value: string; name: string; onChange: (v: string, n: string) => void }) {
  const search = useChartSearch()
  const cls = typeClassOf(p.kind)
  if (p.kind === 'ACCOUNT') {
    return <AccountPicker label={p.label} code={value} desc={name} search={search} recentKey="coop.policyAccounts" width={360} autoFocus onPick={(a) => onChange(a?.code ?? '', a?.description ?? '')} />
  }
  if (p.kind === 'TD_TYPES' || p.kind === 'LOAN_TYPES') {
    const chosen = value.split(',').filter(Boolean)
    // a time deposit type is Lock In or Short term, never both
    const other = p.kind === 'TD_TYPES' ? data.policies.find((x) => x.kind === 'TD_TYPES' && x.key !== p.key) : undefined
    const taken = (other?.value ?? '').split(',').filter(Boolean)
    const choices = data.types.filter((t) => t.classCode === cls)
    if (choices.length === 0) return <Typography color="text.secondary">This database has no {p.kind === 'TD_TYPES' ? 'time deposit types. Add them in Settings > Products > Account Types' : 'loan types. Add them in Settings > Products > Loan Setup'} first.</Typography>
    return (
      <FormGroup aria-label={p.label}>
        {choices.map((t) => {
          const code = String(t.code)
          const elsewhere = taken.includes(code)
          return (
            <FormControlLabel key={code} disabled={t.disabled || elsewhere}
              label={`${cls}/${code} ${t.name}${elsewhere ? ` (${other?.label.toLowerCase()})` : t.disabled ? ' (switched off)' : ''}`}
              control={<Checkbox size="small" checked={chosen.includes(code)} onChange={(e) => {
                const next = e.target.checked ? [...chosen, code] : chosen.filter((c) => c !== code)
                onChange(next.sort((a, b) => Number(a) - Number(b)).join(','), '')
              }} />} />
          )
        })}
      </FormGroup>
    )
  }
  if (cls != null) {
    const choices = data.types.filter((t) => t.classCode === cls)
    return (
      <TextField select label={p.label} value={value} fullWidth onChange={(e) => onChange(e.target.value, '')}>
        {choices.length === 0 && <MenuItem value="" disabled>No types of class {cls} in this database</MenuItem>}
        {choices.map((t) => <MenuItem key={t.code} value={String(t.code)} disabled={t.disabled}>{cls}/{t.code} {t.name}{t.disabled ? ' (switched off)' : ''}</MenuItem>)}
      </TextField>
    )
  }
  if (p.kind === 'SWITCH') {
    return (
      <TextField select label={p.label} value={value} fullWidth onChange={(e) => onChange(e.target.value, '')}>
        <MenuItem value="true">On</MenuItem>
        <MenuItem value="false">Off</MenuItem>
      </TextField>
    )
  }
  const limits = [p.min != null ? `at least ${p.min}` : null, p.max != null ? `at most ${p.max}` : null].filter(Boolean).join(', ')
  const problem = valueProblem(p, value)
  return (
    <TextField label={p.label} value={value} fullWidth autoFocus onChange={(e) => onChange(e.target.value, '')} error={!!problem}
      inputMode={p.kind === 'TEXT' ? 'text' : 'decimal'} helperText={problem ?? (limits ? `Use ${limits}${p.kind === 'PERCENT' ? ' (percent)' : ''}.` : undefined)} />
  )
}

/** Each group's icon and colour, for its side-menu row and card; a group the server adds later gets the sliders in grey. */
const GROUPS: Record<string, { icon: ReactNode; color: Tint }> = {
  'Ledger accounts': { icon: <FiLayers />, color: 'green' },
  'Account types': { icon: <FiGrid />, color: 'teal' },
  'Fees and rates': { icon: <PesoIcon />, color: 'orange' },
  'Front office': { icon: <FiMonitor />, color: 'blue' },
  Loans: { icon: <FiCreditCard />, color: 'purple' },
  Membership: { icon: <FiUsers />, color: 'indigo' },
  'Sign-in': { icon: <FiLock />, color: 'gray' },
  'Data privacy': { icon: <FiShield />, color: 'blue' },
  Fingerprints: { icon: <FiUserCheck />, color: 'teal' },
  'System switches': { icon: <FiToggleRight />, color: 'gray' },
  CIC: { icon: <FiSend />, color: 'purple' },
}
const groupLook = (g: string) => GROUPS[g] ?? { icon: <FiSliders />, color: 'gray' as Tint }

/** A row's small icon, by what kind of value it holds. */
function kindIcon(kind: Policy['kind']): ReactNode {
  switch (kind) {
    case 'ACCOUNT': return <FiBookOpen />
    case 'PAYABLE_TYPE': case 'SHARE_TYPE': case 'TD_TYPES': case 'LOAN_TYPES': return <FiGrid />
    case 'MONEY': return <PesoIcon />
    case 'PERCENT': return <FiPercent />
    case 'SWITCH': return <FiToggleRight />
    case 'TEXT': return <FiType />
    default: return <FiHash />
  }
}

/** Whether a policy matches the search: its name, what it is for, its group or its value. */
function matches(p: Policy, q: string): boolean {
  const t = q.trim().toLowerCase()
  if (!t) return true
  return [p.label, p.help, p.group, shown(p)].some((s) => s.toLowerCase().includes(t))
}

const FOLD_KEY = 'policies.menu.folded'
const COLUMNS = { xs: '1fr', md: 'minmax(0, 1.25fr) minmax(0, 1.2fr) 150px 92px' }

/**
 * Settings > Policies: the ledger accounts, account types, fees, limits and switches the application follows, chosen per cooperative. An account
 * or type is never assumed: until one is chosen, what needs it is refused with directions here. Accounts, types, fees and rates take effect once a
 * second administrator approves; system switches are for super administrators. Every change carries a reason and is in the audit log.
 * Laid out as Reports is: a side menu of the groups (folds to icons with \), a header with the area's tile, and a card per group.
 */
export default function PoliciesPage({ initialGroup }: { initialGroup?: string } = {}) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: KEY, queryFn: getPolicies })
  const data = q.data
  const [editing, setEditing] = useState<{ p: Policy; value: string; name: string } | null>(null)
  const [rejecting, setRejecting] = useState<Policy | null>(null)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [group, setGroup] = useState<string | null>(initialGroup ?? null)
  const [query, setQuery] = useState('')
  const [folded, toggleFold] = useFoldedMenu(FOLD_KEY)
  const done = (d: Policies) => qc.setQueryData(KEY, d)
  const change = useMutation({
    mutationFn: ({ reason }: { reason: string; approval: boolean }) => changePolicy(editing!.p.key, editing!.value, reason),
    onSuccess: (d, { approval }) => {
      done(d)
      setEditing(null)
      notify(approval ? 'Sent for approval: it applies once another administrator approves it.' : 'Saved: it applies from now on. Recorded in the audit log.')
    },
  })
  const approve = useMutation({ mutationFn: approvePolicyChange, onSuccess: done, onError: notifyError, meta: { done: 'Approved: the new value applies from now on.' } })
  const withdraw = useMutation({ mutationFn: withdrawPolicyChange, onSuccess: done, onError: notifyError, meta: { done: 'Your request was withdrawn.' } })
  const reject = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => rejectPolicyChange(id, reason),
    onSuccess: (d) => {
      done(d)
      setRejecting(null)
    },
    meta: { done: 'Rejected: the value stays as it was.' },
  })
  const all = useMemo(() => data?.policies ?? [], [data])
  const groups = useMemo(() => [...new Set(all.map((p) => p.group))], [all])
  const missing = all.filter((p) => p.value == null).length
  const waiting = all.filter((p) => p.pending).length
  const lastChange = useMemo(() => all.filter((p) => p.chosen && p.updatedAt).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0] ?? null, [all])
  const listed = all.filter((p) => (!(onlyMissing && missing > 0) || p.value == null) && (group == null || p.group === group) && matches(p, query))
  const showGroups = groups.filter((g) => listed.some((p) => p.group === g))
  const clear = () => { setOnlyMissing(false); setGroup(null); setQuery('') }

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1400, mx: 'auto', display: 'grid', gridTemplateColumns: { xs: '1fr', md: `${folded ? 56 : 240}px minmax(0, 1fr)` }, gap: 2, alignItems: 'start',
        transition: `grid-template-columns 220ms ${EASE}`, '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
        <Box component="nav" aria-label="Policy groups"
          sx={(t) => ({ ...glass(t), p: 1, position: { md: 'sticky' }, top: { md: 16 }, maxHeight: { md: 'calc(100dvh - 44px - 32px)' }, overflowY: 'auto', overflowX: 'hidden' })}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5, flexDirection: folded ? 'column' : 'row' }}>
            <MenuRow folded={folded} label="All policies" icon={<FiSliders />} selected={group == null} onClick={() => setGroup(null)} strong />
            <FoldButton folded={folded} onToggle={toggleFold} what="policy groups" />
          </Box>
          {folded ? <Divider sx={{ my: 0.75 }} /> : null}
          <List dense disablePadding aria-label="Groups">
            {groups.map((g) => {
              const n = all.filter((p) => p.group === g && p.value == null).length
              return (
                <MenuRow key={g} folded={folded} label={g} icon={groupLook(g).icon} selected={group === g} onClick={() => setGroup(g)}
                  note={n > 0 ? `${n} not chosen` : undefined}
                  end={n > 0 ? <Chip size="small" color="warning" variant="outlined" label={n} aria-hidden sx={{ ml: 0.5 }} /> : undefined} />
              )
            })}
          </List>
        </Box>

        <Box sx={{ minWidth: 0, display: 'grid', gap: 2 }}>
          <Box sx={(t) => ({ ...glass(t), p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' })}>
            <AreaTile color="green"><FiShield /></AreaTile>
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <ScreenTitle title="Policies">
                The accounts, types, fees, limits and switches this cooperative follows. Nothing is assumed from another cooperative: an account or type that is not
                chosen stops only what needs it, with directions here. A change to an account, type, fee or rate applies once another administrator approves it;
                system switches are for super administrators. Every change needs a reason and is kept in the audit log. Press \ to fold the group list.
              </ScreenTitle>
              {data && (
                <Typography variant="body2" color="text.secondary">
                  {all.length} policies in {groups.length} groups{waiting > 0 ? `, ${waiting} waiting for approval` : ''}
                </Typography>
              )}
            </Box>
            {lastChange && (
              <Box sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1, borderRadius: 1, border: 1, borderColor: 'divider', bgcolor: alpha(t.palette.background.paper, 0.6) })}>
                <Box component="span" aria-hidden sx={{ color: 'primary.main', fontSize: 17, display: 'grid' }}><FiCalendar /></Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" component="p">Last changed</Typography>
                  <Typography variant="body2" component="p">{when(lastChange.updatedAt!)}{lastChange.updatedBy ? ` by ${lastChange.updatedBy}` : ''}</Typography>
                </Box>
              </Box>
            )}
          </Box>

          {!data
            ? <Box sx={(t) => ({ ...glass(t), p: 2.5 })}><LoadingBlock q={q} what="the policies" /></Box>
            : (
              <>
                {missing > 0 && (
                  <Alert severity="warning" role="status" action={(
                    <Button size="small" color="inherit" aria-pressed={onlyMissing} onClick={() => setOnlyMissing(!onlyMissing)}>
                      {onlyMissing ? 'Show all policies' : 'Show only these'}
                    </Button>
                  )}>
                    {missing === 1 ? '1 policy is' : `${missing} policies are`} not set yet; what needs {missing === 1 ? 'it' : 'them'} is refused until {missing === 1 ? 'it is' : 'they are'}.
                  </Alert>
                )}
                <Box sx={{ '& .MuiTextField-root': { width: '100%' }, maxWidth: 420 }}>
                  <SearchField value={query} onChange={setQuery} placeholder="Search policies" />
                </Box>
                {showGroups.length === 0 && (
                  <Box role="status" sx={(t) => ({ ...glass(t), py: 4, textAlign: 'center' })}>
                    <Typography variant="subtitle2" component="p">No policy matches</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Try other words, or another group.</Typography>
                    <Button onClick={clear}>Show all policies</Button>
                  </Box>
                )}
                {showGroups.map((g, gi) => {
                  const rows = listed.filter((p) => p.group === g)
                  const inGroup = all.filter((p) => p.group === g)
                  const groupApproval = inGroup.every((p) => p.approval)
                  const groupSuper = inGroup.every((p) => p.superAdmin)
                  const look = groupLook(g)
                  return (
                    <Box key={g} component="section" aria-labelledby={`policy-group-${gi}`} sx={(t) => ({ ...glass(t), p: 2 })}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5, flexWrap: 'wrap' }}>
                        <AreaTile color={look.color} size={36}>{look.icon}</AreaTile>
                        <Box sx={{ flex: 1, minWidth: 180 }}>
                          <Typography id={`policy-group-${gi}`} variant="subtitle2" component="h2">{g}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {inGroup.length} {inGroup.length === 1 ? 'policy' : 'policies'}
                            {inGroup.some((p) => p.value == null) ? `, ${inGroup.filter((p) => p.value == null).length} not chosen` : ''}
                          </Typography>
                        </Box>
                        {groupApproval && <Chip size="small" variant="outlined" label="Changes need approval" />}
                        {groupSuper && <Chip size="small" variant="outlined" label="Super administrators only" />}
                      </Box>
                      <Box aria-hidden sx={(t) => ({ display: { xs: 'none', md: 'grid' }, gridTemplateColumns: COLUMNS.md, gap: 1.5, px: 1, py: 0.75, borderRadius: 1,
                        bgcolor: alpha(t.palette.text.primary, 0.035) })}>
                        {['Policy', 'Value', 'Status', ''].map((h) => <Typography key={h} variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>{h}</Typography>)}
                      </Box>
                      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {rows.map((p) => {
                          const blocked = cannotChange(p, data)
                          const mine = p.pending?.requestedBy.toLowerCase() === data.user.toLowerCase()
                          const st = standing(p)
                          return (
                            <Box component="li" key={p.key} sx={{ display: 'grid', gridTemplateColumns: COLUMNS, alignItems: 'center', columnGap: 1.5, rowGap: 0.5, px: 1, py: 1,
                              borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
                              <Box sx={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 1 }}>
                                <Box aria-hidden sx={(t) => ({ flex: '0 0 auto', width: 26, height: 26, borderRadius: 1, display: 'grid', placeItems: 'center', fontSize: 13,
                                  color: 'primary.main', bgcolor: alpha(t.palette.primary.main, 0.09) })}>{kindIcon(p.kind)}</Box>
                                <Typography variant="body1" sx={{ minWidth: 0 }}>{p.label}</Typography>
                                <InfoTip label={`About ${p.label}`}>{p.help}</InfoTip>
                              </Box>
                              <Box sx={{ minWidth: 0 }}>
                                <Typography variant="body1" color={p.value == null ? 'warning.main' : 'text.primary'} sx={{ fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{shown(p)}</Typography>
                                {p.chosen && p.updatedBy && <Typography variant="caption" color="text.secondary">Set by {p.updatedBy}{p.updatedAt ? `, ${when(p.updatedAt)}` : ''}</Typography>}
                              </Box>
                              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
                                <Chip size="small" color={st.color} variant="outlined" label={st.label} />
                                {p.approval && !groupApproval && <Chip size="small" variant="outlined" label="Needs approval" />}
                                {p.superAdmin && !groupSuper && <Chip size="small" variant="outlined" label="Super administrator" />}
                              </Box>
                              <Box sx={{ display: 'flex', justifyContent: { md: 'flex-end' } }}>
                                <Hinted tip={blocked ?? `Change ${p.label.toLowerCase()}.`} about={`Why ${p.label}`}>
                                  <Button size="small" variant="outlined" disabled={!!blocked} aria-label={`Change ${p.label}`}
                                    onClick={() => setEditing({ p, value: p.value ?? '', name: p.valueName ?? '' })}>Change</Button>
                                </Hinted>
                              </Box>
                              {p.pending && (
                                <Box sx={(t) => ({ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', p: 1, borderRadius: 1, bgcolor: alpha(t.palette.info.main, 0.08) })}>
                                  <Typography variant="body2" sx={{ flex: 1, minWidth: 200 }}>
                                    {p.pending.requestedBy} asks to change it to <strong>{shown(p, p.pending.value, p.pending.valueName)}</strong>: {p.pending.reason}
                                  </Typography>
                                  {mine
                                    ? <Button size="small" disabled={withdraw.isPending} onClick={() => withdraw.mutate(p.pending!.id)}>Withdraw</Button>
                                    : (
                                      <>
                                        <Button size="small" color="error" onClick={() => setRejecting(p)}>Reject</Button>
                                        <Button size="small" variant="contained" disabled={approve.isPending} aria-label={`Approve the change to ${p.label}`}
                                          onClick={() => approve.mutate(p.pending!.id)}>Approve</Button>
                                      </>
                                    )}
                                </Box>
                              )}
                            </Box>
                          )
                        })}
                      </Box>
                    </Box>
                  )
                })}
              </>
            )}
        </Box>
        {editing && data && (
          <ReasonDialog
            open title={`Change ${editing.p.label.toLowerCase()}?`}
            intro={editing.p.approval ? 'It applies once another administrator approves it.' : 'It applies from the next action that uses it.'}
            confirm={editing.p.approval ? 'Ask for approval' : 'Save'}
            canSubmit={editing.value.trim() !== '' && editing.value !== (editing.p.chosen ? editing.p.value : null) && !valueProblem(editing.p, editing.value)}
            busy={change.isPending} error={change.error ? (change.error as Error).message : null}
            onCancel={() => setEditing(null)} onConfirm={(reason) => change.mutate({ reason, approval: editing.p.approval })}
          >
            <Box sx={{ mb: 1.5 }}>
              <ValueInput p={editing.p} data={data} value={editing.value} name={editing.name} onChange={(v, n) => setEditing({ ...editing, value: v, name: n })} />
              {editing.p.start != null && <Typography variant="caption" color="text.secondary">Starting value: {shown(editing.p, editing.p.start, null)}</Typography>}
            </Box>
          </ReasonDialog>
        )}
        <ReasonDialog
          open={!!rejecting} title="Reject the change?" danger intro={rejecting ? `${rejecting.label} stays as it is. Say why, so ${rejecting.pending?.requestedBy} knows.` : undefined}
          confirm="Reject" busy={reject.isPending} error={reject.error ? (reject.error as Error).message : null}
          onCancel={() => setRejecting(null)} onConfirm={(reason) => rejecting?.pending && reject.mutate({ id: rejecting.pending.id, reason })}
        />
      </Box>
    </Box>
  )
}

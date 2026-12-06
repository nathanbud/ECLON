import { Box, Button, Checkbox, Chip, FormControlLabel, FormGroup, MenuItem, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { getChart } from './api'
import {
  approvePolicyChange, changePolicy, getPolicies, rejectPolicyChange, typeClassOf, withdrawPolicyChange, type Policies, type Policy,
} from './api/policies'
import { Hinted, InfoTip, PageTitle, ReasonDialog } from './appleUi'
import { appBackground, glass } from './glass'
import { when } from './profile/format'
import { AccountPicker } from './ui/AccountPicker'
import { LoadingBlock } from './ui/Loading'
import { notify, notifyError } from './ui/notices'

const KEY = ['policies']

/** What a policy's value reads as: the account or type with its name, a switch as On/Off, money with its decimals. */
export function shown(p: Pick<Policy, 'kind' | 'value' | 'valueName'>, value = p.value, name = p.valueName): string {
  if (value == null || value === '') return 'Not chosen'
  if (p.kind === 'SWITCH') return value === 'true' ? 'On' : 'Off'
  if (p.kind === 'PERCENT') return `${value}%`
  if (p.kind === 'ACCOUNT' || p.kind === 'PAYABLE_TYPE' || p.kind === 'SHARE_TYPE') return name ? `${value} ${name}` : value
  if (p.kind === 'TD_TYPES') return name ?? value
  return value
}

/** Why the person cannot change a policy, or null when they can. */
export function cannotChange(p: Policy, data: Pick<Policies, 'superAdmin' | 'approvalsSetUp'>): string | null {
  if (p.superAdmin && !data.superAdmin) return 'A system switch: only a super administrator changes it.'
  if (p.pending) return 'A change is waiting for approval.'
  if (p.approval && !data.approvalsSetUp) return 'This database is not set up for approving policy changes yet (Settings > System > Database changes).'
  return null
}

const NUMERIC = new Set(['MONEY', 'PERCENT', 'NUMBER', 'DECIMAL'])

/** What is wrong with a typed number, checked as the person types; null when it is fine (or not a number policy). */
export function valueProblem(p: Pick<Policy, 'kind' | 'min' | 'max'>, value: string): string | null {
  if (!NUMERIC.has(p.kind) || value.trim() === '') return null
  const v = value.trim()
  if (p.kind === 'NUMBER' ? !/^-?\d+$/.test(v) : !/^-?\d+(\.\d+)?$/.test(v)) return p.kind === 'NUMBER' ? 'Use a whole number.' : 'Use a number.'
  const n = Number(v)
  if (p.min != null && n < Number(p.min)) return `Use at least ${p.min}.`
  if (p.max != null && n > Number(p.max)) return `Use at most ${p.max}.`
  return null
}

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
  if (p.kind === 'TD_TYPES') {
    const chosen = value.split(',').filter(Boolean)
    const other = data.policies.find((x) => x.kind === 'TD_TYPES' && x.key !== p.key)
    const taken = (other?.value ?? '').split(',').filter(Boolean)
    const choices = data.types.filter((t) => t.classCode === 24)
    if (choices.length === 0) return <Typography color="text.secondary">This database has no time deposit types. Add them in Settings &gt; Products &gt; Account Types first.</Typography>
    return (
      <FormGroup aria-label={p.label}>
        {choices.map((t) => {
          const code = String(t.code)
          const elsewhere = taken.includes(code)
          return (
            <FormControlLabel key={code} disabled={t.disabled || elsewhere}
              label={`24/${code} ${t.name}${elsewhere ? ` (${other?.label.toLowerCase()})` : t.disabled ? ' (switched off)' : ''}`}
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

/**
 * Settings > System > Policies: the ledger accounts, account types, fees, limits and switches the application follows, chosen per cooperative. An account
 * or type is never assumed: until one is chosen, what needs it is refused with directions here. Accounts, types, fees and rates take effect once a
 * second administrator approves; system switches are for super administrators. Every change carries a reason and is in the audit log.
 */
export default function PoliciesPage() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: KEY, queryFn: getPolicies })
  const data = q.data
  const [editing, setEditing] = useState<{ p: Policy; value: string; name: string } | null>(null)
  const [rejecting, setRejecting] = useState<Policy | null>(null)
  const [onlyMissing, setOnlyMissing] = useState(false)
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
  const groups = data ? [...new Set(data.policies.map((p) => p.group))] : []
  const missing = data ? data.policies.filter((p) => p.value == null).length : 0
  const listed = data ? data.policies.filter((p) => !(onlyMissing && missing > 0) || p.value == null) : []

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 960, mx: 'auto' }}>
        <PageTitle title="Policies">
          The accounts, types, fees, limits and switches this cooperative follows. Nothing is assumed from another cooperative: an account or type that is not chosen
          stops only what needs it, with directions here. A change to an account, type, fee or rate applies once another administrator approves it; system
          switches are for super administrators. Every change needs a reason and is kept in the audit log.
        </PageTitle>
        {!data
          ? <LoadingBlock q={q} what="the policies" />
          : (
            <>
              {missing > 0 && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
                  <Typography color="warning.main">
                    {missing === 1 ? '1 account or type is' : `${missing} accounts or types are`} not chosen yet; what needs {missing === 1 ? 'it' : 'them'} is refused until {missing === 1 ? 'it is' : 'they are'}.
                  </Typography>
                  <Button size="small" aria-pressed={onlyMissing} onClick={() => setOnlyMissing(!onlyMissing)}>{onlyMissing ? 'Show all policies' : 'Show only these'}</Button>
                </Box>
              )}
              {groups.filter((g) => listed.some((p) => p.group === g)).map((g, gi) => {
                const rows = listed.filter((p) => p.group === g)
                const all = data.policies.filter((p) => p.group === g)
                const groupApproval = all.every((p) => p.approval)
                const groupSuper = all.every((p) => p.superAdmin)
                return (
                <Box key={g} component="section" aria-labelledby={`policy-group-${gi}`} sx={(t) => ({ p: 2, mb: 2, ...glass(t) })}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography id={`policy-group-${gi}`} variant="overline" component="h2" color="text.secondary">{g}</Typography>
                    {groupApproval && <Chip size="small" variant="outlined" label="Changes need approval" />}
                    {groupSuper && <Chip size="small" variant="outlined" label="Super administrators only" />}
                  </Box>
                  <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {rows.map((p) => {
                      const blocked = cannotChange(p, data)
                      const mine = p.pending?.requestedBy.toLowerCase() === data.user.toLowerCase()
                      return (
                        <Box component="li" key={p.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.75, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 }, flexWrap: 'wrap' }}>
                          <Box sx={{ flex: '1 1 260px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.25 }}>
                            <Typography variant="body1">{p.label}</Typography>
                            <InfoTip label={`About ${p.label}`}>{p.help}</InfoTip>
                          </Box>
                          <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                            <Typography variant="body1" color={p.value == null ? 'warning.main' : 'text.primary'} sx={{ fontVariantNumeric: 'tabular-nums' }}>{shown(p)}</Typography>
                            {!p.chosen && p.value != null && <Typography variant="caption" color="text.secondary">Starting value</Typography>}
                            {p.chosen && p.updatedBy && <Typography variant="caption" color="text.secondary">Set by {p.updatedBy}{p.updatedAt ? `, ${when(p.updatedAt)}` : ''}</Typography>}
                          </Box>
                          <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {p.approval && !groupApproval && <Chip size="small" variant="outlined" label="Needs approval" />}
                            {p.superAdmin && !groupSuper && <Chip size="small" variant="outlined" label="Super administrator" />}
                            <Hinted tip={blocked ?? `Change ${p.label.toLowerCase()}.`} about={`Why ${p.label}`}>
                              <Button size="small" disabled={!!blocked} aria-label={`Change ${p.label}`}
                                onClick={() => setEditing({ p, value: p.value ?? '', name: p.valueName ?? '' })}>Change</Button>
                            </Hinted>
                          </Box>
                          {p.pending && (
                            <Box sx={(t) => ({ flexBasis: '100%', display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', p: 1, borderRadius: 1, bgcolor: t.palette.action.hover })}>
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

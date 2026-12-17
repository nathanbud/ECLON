import { Box, Checkbox, FormControlLabel, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getUserTransactionTypes, listJobRoles, type JobRole, type UserProfile } from './api'
import { glass } from './glass'
import { Allowed } from './ui/Allowed'

type Draft = Record<string, { from: string | null; to: string | null }>
type Trans = Record<string, { code: number; column: string; allowed: boolean; from: boolean }>

/**
 * Job roles in a person's Roles tab (defined in Settings > Roles). A role shows as ticked when the person has every setting and transaction right it
 * gives. Ticking one switches all of them on in the window; unticking switches off those no other ticked role needs. Saved with the window's Save,
 * through the same saves as the person's own tabs, which keep showing each setting.
 */
export default function JobRolesCard({ username, profile, editing, draft, set, trans, setTrans }: {
  username: string; profile: UserProfile; editing: boolean
  draft: Draft; set: (key: string, from: string | null, to: string | null) => void
  trans: Trans; setTrans: (code: number, column: string, from: boolean, allowed: boolean) => void
}) {
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles, staleTime: 60_000 })
  const perms = useQuery({ queryKey: ['user-transaction-types', username], queryFn: () => getUserTransactionTypes(username), staleTime: 60_000 })
  const fields = Object.values(profile.tabs).flat().flatMap((s) => s.fields)
  const field = (col: string) => fields.find((f) => f.key === col && f.kind === 'bool')
  const switchOn = (col: string) => { const f = field(col); return !f || ((draft[col] ? draft[col].to : f.raw ?? null) === '1') }
  const rightWas = (code: number, column: string) => {
    const row = perms.data?.rows.find((r) => r.code === code); const i = perms.data?.keys.indexOf(column) ?? -1
    return row && i >= 0 ? row.allowed[i] : null
  }
  // a type this database lacks counts as given; while the rights load, a role that has some is not shown as ticked
  const rightOn = (code: number, column: string) => trans[`${code}|${column}`]?.allowed ?? (perms.data ? rightWas(code, column) ?? true : false)
  const has = (r: JobRole) => r.switches.every(switchOn) && r.rights.every((x) => rightOn(x.code, x.column))
  // what the person had before this edit: a role only looks ticked because another one was ticked does not hold its settings on when that one is unticked
  const had = (r: JobRole) => r.switches.every((c) => { const f = field(c); return !f || f.raw === '1' }) && r.rights.every((x) => rightWas(x.code, x.column) ?? true)
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => { if (!editing) setPicked([]) }, [editing])

  const tick = (r: JobRole, on: boolean) => {
    setPicked((p) => (on ? [...p, r.code] : p.filter((c) => c !== r.code)))
    const others = (roles.data ?? []).filter((o) => o.code !== r.code && has(o) && (had(o) || picked.includes(o.code)))
    for (const col of r.switches) {
      const f = field(col)
      if (!f || !f.editable || (!on && others.some((o) => o.switches.includes(col)))) continue
      set(col, f.raw ?? null, on ? '1' : '0')
    }
    for (const x of r.rights) {
      const was = rightWas(x.code, x.column)
      if (was === null || (!on && others.some((o) => o.rights.some((y) => y.code === x.code && y.column === x.column)))) continue
      setTrans(x.code, x.column, was, on)
    }
  }

  const live = editing && !!perms.data
  return (
    <Box component="section" aria-label="Job roles" sx={(t) => ({ p: 1.5, mb: 1.5, ...glass(t) })}>
      <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 0.5 }} color="text.secondary">Job roles</Typography>
      {roles.data?.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No job roles yet: set them up in Settings &gt; Roles.
        </Typography>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1 }}>
        {roles.data?.map((r) => {
          const on = has(r)
          const note = r.note && <Typography variant="body2" color="text.secondary" sx={{ ml: live ? 3.75 : 3.25, mt: live ? -0.75 : 0 }}>{r.note}</Typography>
          if (!live) return <Box key={r.code}><Allowed on={on} label={r.name} />{note}</Box>
          return (
            <Box key={r.code}>
              <FormControlLabel label={r.name} control={<Checkbox size="small" checked={on} onChange={(e) => tick(r, e.target.checked)} slotProps={{ input: { 'aria-label': `Job role: ${r.name}` } }} />} />
              {note}
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}

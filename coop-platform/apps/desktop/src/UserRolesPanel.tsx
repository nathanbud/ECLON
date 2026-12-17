import { Box, Switch, Typography } from '@mui/material'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { grantRole, revokeRole } from './api'
import { glass } from './glass'
import { notify, notifyError } from './ui/notices'
import { ROLE_GROUPS } from './userRoles'

/**
 * A person's roles, grouped by the work they belong to, one switch each: what they may do beyond their level. A change applies on the person's next
 * action and is kept in the audit log. Giving Membership Officer also switches on the person's Members permissions, and the notice says so.
 */
export default function UserRolesPanel({ username, roles: start, enabled, self, editing }: { username: string; roles: string[]; enabled: boolean; self: boolean; editing: boolean }) {
  const qc = useQueryClient()
  const [roles, setRoles] = useState<string[]>(start)
  const change = useMutation({
    mutationFn: async ({ role, on }: { role: string; on: boolean }) => (on ? grantRole(username, role) : revokeRole(username, role).then(() => undefined)),
    onSuccess: (granted, { role, on }) => {
      setRoles((r) => (on ? [...r, role] : r.filter((x) => x !== role)))
      const label = ROLE_GROUPS.flatMap((g) => g.roles).find((w) => w.role === role)?.label ?? role
      const n = granted?.switchedOn?.length ?? 0
      notify(on
        ? `${username} is now ${/^[AEIOU]/.test(label) ? 'an' : 'a'} ${label}` + (n ? `, and ${n} Members permission${n === 1 ? ' was' : 's were'} switched on.` : '.')
        : `${username} is no longer ${/^[AEIOU]/.test(label) ? 'an' : 'a'} ${label}.` + (role === 'MEMBERSHIP_OFFICER' ? ' Their Members permissions are unchanged.' : ''))
      void qc.invalidateQueries({ queryKey: ['users'] })
      void qc.invalidateQueries({ queryKey: ['user-profile', username] })
    },
    onError: notifyError,
  })
  const why = !enabled ? 'Switch the account on to change its roles.' : self ? 'You cannot change your own roles.' : !editing ? 'Press Edit (Ctrl+E) to change this.' : null
  return (
    <Box>
      {why && <Typography variant="body2" color="text.secondary" role="status" sx={{ mb: 1.5 }}>{why}</Typography>}
      <Box sx={{ columns: '340px', columnGap: '12px' }}>
        {ROLE_GROUPS.map((g) => (
          <Box key={g.title} component="section" aria-label={g.title} sx={(t) => ({ p: 1.5, mb: 1.5, breakInside: 'avoid', ...glass(t) })}>
            <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 0.5 }} color="text.secondary">{g.title}</Typography>
            {g.roles.map((w, i) => (
              <Box key={w.role} sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1, py: 0.75, borderTop: i ? `1px solid ${t.palette.divider}` : 'none' })}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="subtitle2" component="p">{w.label}</Typography>
                  <Typography variant="body2" color="text.secondary">{w.note}</Typography>
                </Box>
                <Switch checked={roles.includes(w.role)} disabled={!!why || change.isPending}
                  onChange={(_, on) => change.mutate({ role: w.role, on })} slotProps={{ input: { 'aria-label': `${w.label} role` } }} />
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    </Box>
  )
}

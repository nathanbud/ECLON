import { ROLE_WORDS } from '../UserRolesDialog'

/**
 * A signed-in person's roles in words, most senior first: their level (Super administrator, else Administrator), then Membership Officer, then the other roles in the
 * order Settings > Users > Roles lists them. Authorities that are not roles (ROLE_USER, PERM_*) are left out. Someone with none is "Staff".
 */
export function roleTitles(authorities: string[]): string[] {
  const has = new Set(authorities.map((a) => a.replace(/^ROLE_/, '')))
  const out: string[] = []
  if (has.has('SUPERADMIN')) out.push('Super administrator')
  else if (has.has('ADMIN')) out.push('Administrator')
  if (has.has('MEMBERSHIP_OFFICER')) out.push('Membership Officer')
  for (const w of ROLE_WORDS) if (has.has(w.role)) out.push(w.label)
  return out.length ? out : ['Staff']
}

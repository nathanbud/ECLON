import { useContext } from 'react'
import type { Me } from '../api'
import { SessionCtx } from '../sessionContext'

/**
 * Offices (the old `restrik` table) are shown to a super administrator always, and to administrators and staff only when a super administrator switches it on
 * (Settings > Organization > Offices, setting `organization.offices_shown`, carried by `/api/me` as `officesShown`; off by default). Hidden, that means: the Offices card of
 * Settings and the screen in the menus, the Office field of the member profile and of a new member, and the Offices setting of a user. A new member still gets office 1.
 */
export const officesVisible = (me: Pick<Me, 'roles' | 'officesShown'> | null | undefined) =>
  !!me && (me.roles.some((r) => r.replace(/^ROLE_/, '') === 'SUPERADMIN') || !!me.officesShown)

/** The same for the signed-in person. Outside a session (a test of one section) offices are shown, as they were before the switch. */
export function useOfficesVisible(): boolean {
  const me = useContext(SessionCtx)
  return me ? officesVisible(me) : true
}

/** The office fields that the switch hides: the member's office (lookup `restrik`) and a user's offices (`access.AccessRestrik`). */
export const isOfficeField = (f: { key?: string; lookup?: string | null }) => f.lookup === 'restrik' || f.key === 'AccessRestrik' || f.key === 'RestrikID'

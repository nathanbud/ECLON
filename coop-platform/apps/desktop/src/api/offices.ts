import { getJson, send } from './http'

// ---- Offices (Settings > Organization > Offices): the cooperative's offices, which members and users belong to ----------------
export interface OfficeRow {
  id: number
  name: string
  /** members whose office this is */
  members: number
  /** users who have this office in their office list */
  users: number
}
export interface Offices {
  /** false until the database lets the application change its offices (PostgreSQL V035, MySQL V072) */
  editable: boolean
  offices: OfficeRow[]
  /** one more than the highest number in use, or 1 */
  nextNumber: number
  maxNameLength: number
}

export const getOffices = () => getJson<Offices>('/api/admin/offices')
export const addOffice = (id: number, name: string, reason: string) => send<Offices>('POST', '/api/admin/offices', { id, name, reason })
export const renameOffice = (id: number, name: string, reason: string) => send<Offices>('PUT', `/api/admin/offices/${id}`, { name, reason })
/** Whether administrators and staff see offices; a super administrator always does and alone switches it (with a reason, audited office.visibility). */
export interface OfficeVisibility { shown: boolean }
export const getOfficeVisibility = () => getJson<OfficeVisibility>('/api/admin/offices/visibility')
export const setOfficeVisibility = (shown: boolean, reason: string) => send<OfficeVisibility>('PUT', '/api/admin/offices/visibility', { shown, reason })
export const deleteOffice = (id: number, reason: string) => send<Offices>('DELETE', `/api/admin/offices/${id}`, { reason })

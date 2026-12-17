import { getJson, send } from './http'

/** One access request: what was asked (New on one transaction type, a cash drawer, a department, front office access), why, and how it was decided. */
export interface AccessRequest {
  id: number; username: string; name: string | null; level: string | null; kind: 'TRANSACTION' | 'DRAWER' | 'DEPARTMENT' | 'FRONT_OFFICE' | 'ROLE'; trCode: number | null; what: string; reason: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string | null; applied: string | null
  /** The person's current assignment and teller number, and the next free number to suggest for a drawer. */
  assignment: string | null; tellerNumber: number; suggestedNumber: number
  /** For a ROLE request, the roles the refusal named; the administrator gives one of them. */
  roles?: string[] | null
}

export const askAccess = (kind: AccessRequest['kind'], trCode: number | null, reason: string, roles: string[] | null = null) => send<AccessRequest>('POST', '/api/access-requests', { kind, trCode, reason, roles })
export const getMyAccessRequests = () => getJson<AccessRequest[]>('/api/access-requests/mine')
export const cancelAccessRequest = (id: number) => send<AccessRequest>('POST', `/api/access-requests/${id}/cancel`)
export const getAccessRequests = (status: 'PENDING' | 'DECIDED') => getJson<AccessRequest[]>(`/api/admin/access-requests?status=${status}`)
/** tellerNumber for a cash drawer, department for a department request, role for a role request; null otherwise. */
export const decideAccessRequest = (id: number, approve: boolean, note: string | null, tellerNumber: number | null, department: number | null = null, role: string | null = null) =>
  send<AccessRequest>('POST', `/api/admin/access-requests/${id}/decide`, { approve, note, tellerNumber, department, role })

import { getJson, send } from './http'

/** One access request: what was asked (New on one transaction type, or a cash drawer), why, and how it was decided. */
export interface AccessRequest {
  id: number; username: string; name: string | null; level: string | null; kind: 'TRANSACTION' | 'DRAWER'; trCode: number | null; what: string; reason: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string | null; applied: string | null
  /** The person's current assignment and teller number, and the next free number to suggest for a drawer. */
  assignment: string | null; tellerNumber: number; suggestedNumber: number
}

export const askAccess = (kind: AccessRequest['kind'], trCode: number | null, reason: string) => send<AccessRequest>('POST', '/api/access-requests', { kind, trCode, reason })
export const getMyAccessRequests = () => getJson<AccessRequest[]>('/api/access-requests/mine')
export const cancelAccessRequest = (id: number) => send<AccessRequest>('POST', `/api/access-requests/${id}/cancel`)
export const getAccessRequests = (status: 'PENDING' | 'DECIDED') => getJson<AccessRequest[]>(`/api/admin/access-requests?status=${status}`)
export const decideAccessRequest = (id: number, approve: boolean, note: string | null, tellerNumber: number | null) =>
  send<AccessRequest>('POST', `/api/admin/access-requests/${id}/decide`, { approve, note, tellerNumber })

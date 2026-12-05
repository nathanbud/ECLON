import { getJson, send } from './http'
import { type MemberRequest } from './members'

export type ContactKind = 'MOBILE' | 'PHONE' | 'EMAIL'
/** One of a member's additional contacts, besides the profile's own mobile, telephone and email. */
export interface MemberContact { id: number; kind: ContactKind; kindLabel: string; value: string; label: string | null; addedBy: string; added: string | null }
/** Asks to add or remove an additional contact. `contactId` names the one to remove; `note` is the reason for a removal. A Membership Officer other than the sender decides it. */
export interface ContactRequest {
  branchCode: number; clientId: number; action: 'ADD' | 'REMOVE'; contactId: number | null; kind: ContactKind | null; value: string | null; label: string | null; note: string | null
}
export const getMemberContacts = (branchCode: number, clientId: number) => getJson<MemberContact[]>(`/api/members/${branchCode}/${clientId}/contacts`)
export const requestMemberContact = (body: ContactRequest) => send<MemberRequest>('POST', '/api/member-requests/contacts', body)

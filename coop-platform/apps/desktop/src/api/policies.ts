import { getJson, send } from './http'

// Settings > Policies: the accounts, types, fees, limits and switches each cooperative chooses for itself (ecis_setting). Accounts, types, fees
// and rates wait for a second administrator; system switches are for super administrators. Every change carries a reason and is audited.

export type PolicyKind = 'ACCOUNT' | 'PAYABLE_TYPE' | 'SHARE_TYPE' | 'TD_TYPES' | 'LOAN_TYPES' | 'MONEY' | 'PERCENT' | 'NUMBER' | 'DECIMAL' | 'SWITCH' | 'TEXT'

export interface PolicyPending { id: number; value: string; valueName: string | null; requestedBy: string; requestedAt: string; reason: string }

export interface Policy {
  key: string; group: string; label: string; kind: PolicyKind; help: string
  /** The value in force; null for an account or type not chosen yet (what needs it is refused until it is). */
  value: string | null; valueName: string | null
  /** The starting value, used until one is chosen; null for accounts and types. */
  start: string | null
  chosen: boolean; min: string | null; max: string | null
  approval: boolean; superAdmin: boolean; updatedBy: string | null; updatedAt: string | null
  pending: PolicyPending | null
}

export interface PolicyTypeChoice { classCode: number; code: number; name: string; disabled: boolean }

export interface Policies { policies: Policy[]; types: PolicyTypeChoice[]; superAdmin: boolean; approvalsSetUp: boolean; user: string }

const BASE = '/api/admin/policies'
export const getPolicies = () => getJson<Policies>(BASE)
export const changePolicy = (key: string, value: string, reason: string) => send<Policies>('PUT', `${BASE}/${encodeURIComponent(key)}`, { value, reason })
export const approvePolicyChange = (id: number) => send<Policies>('POST', `${BASE}/changes/${id}/approve`)
export const rejectPolicyChange = (id: number, reason: string) => send<Policies>('POST', `${BASE}/changes/${id}/reject`, { reason })
export const withdrawPolicyChange = (id: number) => send<Policies>('POST', `${BASE}/changes/${id}/withdraw`)

/** The account class of a type policy: vouchers payable 29, share capital 31, time deposits 24. */
export const typeClassOf = (kind: PolicyKind) => (kind === 'PAYABLE_TYPE' ? 29 : kind === 'SHARE_TYPE' ? 31 : kind === 'TD_TYPES' ? 24 : kind === 'LOAN_TYPES' ? 12 : null)

import { getJson, send } from './http'

/** A transaction right a job role gives: Find or New on one transaction type. */
export interface JobRight { code: number; column: 'CAN_FIND' | 'CAN_NEW' | string }
/** A job such as Teller: the person settings it switches on and the transaction rights it gives (JobRoleController). */
export interface JobRole {
  code: string; name: string; note: string | null; switches: string[]; rights: JobRight[]
  /** roles the same person should not also hold (checked both ways); holding both needs a reason */
  conflicts: string[]
  /** who holds the role: a change to it reaches them */
  holders: string[]
  changedBy: string; changedAt: string
}
export interface JobRoleChoices { switches: { column: string; label: string; section: string }[]; types: { code: number; name: string }[] }

export const listJobRoles = () => getJson<JobRole[]>('/api/admin/job-roles')
export const getJobRoleChoices = () => getJson<JobRoleChoices>('/api/admin/job-roles/choices')
/** Adds a role, or changes one (a change needs a reason). */
export const saveJobRole = (code: string, r: { name: string; note: string | null; switches: string[]; rights: JobRight[]; conflicts: string[]; reason: string | null }) =>
  send<JobRole>('PUT', `/api/admin/job-roles/${encodeURIComponent(code)}`, r)
export const removeJobRole = (code: string, reason: string) =>
  send<void>('DELETE', `/api/admin/job-roles/${encodeURIComponent(code)}?reason=${encodeURIComponent(reason)}`)
/** Records the roles a person holds; conflicting roles held together the first time need a reason. */
export const saveHeldJobRoles = (username: string, codes: string[], reason: string | null) =>
  send<string[]>('PUT', `/api/admin/job-roles/held/${encodeURIComponent(username)}`, { codes, reason })
/** Adds the usual roles that are missing (Teller, Head cashier, Loan officer, Loan approver). */
export const addUsualJobRoles = () => send<JobRole[]>('POST', '/api/admin/job-roles/usual')

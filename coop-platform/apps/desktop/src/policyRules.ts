import type { Policies, Policy } from './api/policies'

/** The rules of the Policies screen (PoliciesPage.tsx): how a value reads, why it cannot be changed, a typed number's problem, where a policy stands. */

/** What a policy's value reads as: the account or type with its name, a switch as On/Off, money with its decimals. */
export function shown(p: Pick<Policy, 'kind' | 'value' | 'valueName'>, value = p.value, name = p.valueName): string {
  if (value == null || value === '') return 'Not chosen'
  if (p.kind === 'SWITCH') return value === 'true' ? 'On' : 'Off'
  if (p.kind === 'PERCENT') return `${value}%`
  if (p.kind === 'ACCOUNT' || p.kind === 'PAYABLE_TYPE' || p.kind === 'SHARE_TYPE') return name ? `${value} ${name}` : value
  if (p.kind === 'TD_TYPES' || p.kind === 'LOAN_TYPES') return name ?? value
  return value
}

/** Why the person cannot change a policy, or null when they can. */
export function cannotChange(p: Policy, data: Pick<Policies, 'superAdmin' | 'approvalsSetUp'>): string | null {
  if (p.superAdmin && !data.superAdmin) return 'A system switch: only a super administrator changes it.'
  if (p.pending) return 'A change is waiting for approval.'
  if (p.approval && !data.approvalsSetUp) return 'This database is not set up for approving policy changes yet (Settings > System > Database changes).'
  return null
}

const NUMERIC = new Set(['MONEY', 'PERCENT', 'NUMBER', 'DECIMAL'])

/** What is wrong with a typed number, checked as the person types; null when it is fine (or not a number policy). */
export function valueProblem(p: Pick<Policy, 'kind' | 'min' | 'max'>, value: string): string | null {
  if (!NUMERIC.has(p.kind) || value.trim() === '') return null
  const v = value.trim()
  if (p.kind === 'NUMBER' ? !/^-?\d+$/.test(v) : !/^-?\d+(\.\d+)?$/.test(v)) return p.kind === 'NUMBER' ? 'Use a whole number.' : 'Use a number.'
  const n = Number(v)
  if (p.min != null && n < Number(p.min)) return `Use at least ${p.min}.`
  if (p.max != null && n > Number(p.max)) return `Use at most ${p.max}.`
  return null
}

/** Where a policy stands, in words and its status colour: waiting for approval, not chosen (what needs it is refused), the starting value, or chosen. */
export function standing(p: Pick<Policy, 'value' | 'chosen' | 'pending'>): { label: string; color: 'warning' | 'info' | 'success' | 'default' } {
  if (p.pending) return { label: 'Waiting for approval', color: 'info' }
  if (p.value == null) return { label: 'Needed', color: 'warning' }
  if (!p.chosen) return { label: 'Starting value', color: 'default' }
  return { label: 'Set', color: 'success' }
}

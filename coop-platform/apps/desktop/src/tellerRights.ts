import type { FoSetup } from './api'

/** The legacy transaction types the teller window posts as (the server checks New on the same codes). */
export const CASH_RECEIPT = 10
export const CASH_VOUCHER = 21
export const SAVINGS_WITHDRAWAL = 23
export const VOUCHER_PAYOUT = 24

/** What the teller does, in their words, and the type it is posted as. */
export const TELLER_ACTIONS: { code: number; what: string }[] = [
  { code: CASH_RECEIPT, what: 'take deposits and payments (savings, share capital, loans, time deposits)' },
  { code: SAVINGS_WITHDRAWAL, what: 'pay savings withdrawals' },
  { code: CASH_VOUCHER, what: 'pay share capital withdrawals and matured time deposits' },
  { code: VOUCHER_PAYOUT, what: 'pay out vouchers payable' },
]

/** Whether the person may create (New) this type, from the rights the teller window loaded when it opened. */
export function mayCreate(setup: FoSetup | undefined, code: number): boolean {
  if (!setup) return true // not known yet: the server still decides
  if (!setup.canAccess) return false
  return setup.tabs.some((t) => t.types.some((x) => x.id === code && x.canNew))
}

/** The name of a type as this cooperative calls it (Cash Receipt), or "type 10". */
export function typeName(setup: FoSetup | undefined, code: number): string {
  for (const t of setup?.tabs ?? []) for (const x of t.types) if (x.id === code) return x.desc
  return `type ${code}`
}

/** The sentence that says what is missing and who can fix it. */
export function rightNeeded(setup: FoSetup | undefined, code: number): string {
  if (setup && !setup.canAccess) return 'Your account may not use the front office, so nothing can be posted here. Ask an administrator to switch on front office access for you in Settings > Users.'
  return `You may not create a ${typeName(setup, code)} (transaction type ${code}), so this cannot be posted. Ask an administrator to tick New for it in Settings > Users > your account > Transaction Types.`
}

/** Why a teller form's Post is held back, in a line: the notice at the top of the window says the rest and offers Request access. */
export function postHeldBack(setup: FoSetup | undefined, code: number): string {
  if (setup && !setup.canAccess) return 'Your account may not use the front office. See the notice at the top of the window to request it.'
  return `You may not create a ${typeName(setup, code)} (transaction type ${code}). See the notice at the top of the window to request it.`
}

/** The teller actions this person cannot do, for the notice shown when the window opens. */
export function missingTellerRights(setup: FoSetup | undefined) {
  if (!setup) return []
  return TELLER_ACTIONS.filter((a) => !mayCreate(setup, a.code)).map((a) => ({ ...a, name: typeName(setup, a.code) }))
}

/** The type a teller form posts as. */
export function tellerCode(kind: 'savings' | 'share' | 'loan', mode: 'deposit' | 'withdraw' | 'payment'): number {
  if (mode !== 'withdraw') return CASH_RECEIPT
  return kind === 'savings' ? SAVINGS_WITHDRAWAL : CASH_VOUCHER
}

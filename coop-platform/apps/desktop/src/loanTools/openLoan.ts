import { useSyncExternalStore } from 'react'
import type { LoanToolId } from './tools'

/**
 * The loan open on the member's Loans tab, for the Loan menu in the title bar: what it is called and how to run one of its tools. Set while a loan's
 * detail is on screen, cleared when it closes, so the menu always works on the loan the person is looking at.
 */
export interface OpenLoan { label: string; run: (id: LoanToolId) => void }

let current: OpenLoan | null = null
const listeners = new Set<() => void>()

export function setOpenLoan(loan: OpenLoan | null) {
  current = loan
  listeners.forEach((f) => f())
}

export function useOpenLoan(): OpenLoan | null {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => current)
}

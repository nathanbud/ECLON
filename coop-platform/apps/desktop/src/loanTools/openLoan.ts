import { useEffect, useSyncExternalStore } from 'react'
import type { LoanToolId } from './tools'

/**
 * What the Loan menu in the title bar needs from the member's Loans tab: whether the tab is on screen (the menu shows only then) and the loan open on it,
 * with how to run one of its tools. The loan is set while its detail is on screen and cleared when it closes, so the menu always works on the loan the
 * person is looking at.
 */
export interface OpenLoan { label: string; run: (id: LoanToolId) => void }
interface State { loansTab: boolean; loan: OpenLoan | null }

let state: State = { loansTab: false, loan: null }
const listeners = new Set<() => void>()
const set = (s: Partial<State>) => { state = { ...state, ...s }; listeners.forEach((f) => f()) }

export const setOpenLoan = (loan: OpenLoan | null) => set({ loan })

/** Marks the Loans tab as on screen while the calling component is mounted. */
export function useLoansTabShown() {
  useEffect(() => { set({ loansTab: true }); return () => set({ loansTab: false, loan: null }) }, [])
}

export function useOpenLoan(): State {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => state)
}

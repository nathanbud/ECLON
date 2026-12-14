import type { Id } from './clients'

/** How long the teller window keeps the last member when it is opened again; after that it starts at the search. */
export const RESUME_MS = 15 * 60_000
/** The member open when the teller window was last left, and when, for as long as the app runs (never stored on disk). */
let lastTeller: { id: Id | null; at: number } | null = null

/** The member to open with: the last one when the window was left less than RESUME_MS ago, otherwise none (the centred search). */
export function resumedMember(now: number): Id | null {
  return lastTeller && lastTeller.id && now - lastTeller.at < RESUME_MS ? lastTeller.id : null
}

/** Where the teller window was left (when it closes), or nothing (tests). */
export function setLastTeller(v: { id: Id | null; at: number } | null) { lastTeller = v }

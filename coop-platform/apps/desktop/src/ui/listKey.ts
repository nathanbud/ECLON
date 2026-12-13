import type { KeyboardEvent } from 'react'

/** F2 opens the list of an account box (the old system's lookup key), as Alt+Down does; shared by every account box. */
export const isListKey = (e: KeyboardEvent) => e.key === 'F2' || (e.altKey && e.key === 'ArrowDown')

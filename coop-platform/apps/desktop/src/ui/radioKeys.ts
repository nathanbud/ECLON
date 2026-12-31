import type { KeyboardEvent } from 'react'

/** In a radio group the arrow keys move to the next choice and pick it; Tab goes in and out of the group (each radio's tabIndex is 0 only when chosen). */
export function radioKeys(e: KeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
  if (!step) return
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')]
  const next = radios[(radios.indexOf(document.activeElement as HTMLElement) + step + radios.length) % radios.length]
  e.preventDefault()
  next?.focus()
  next?.click()
}

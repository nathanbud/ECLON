import { useMemo, useSyncExternalStore } from 'react'
import type { Me } from '../api'
import { visibleScreens, type Screen } from '../nav/screens'

/** Two rows of four, as high as Notifications beside it. */
export const QUICK_MAX = 8
/** Daily member work: what Quick Access has, in this order, unless the person chose their own. */
const USUAL = ['members', 'kycreview', 'businessday', 'loans', 'frontoffice']

const keyOf = (user: string) => `coop.quick.${user.toLowerCase()}`
const changed = new EventTarget()
const subscribe = (on: () => void) => {
  // the other windows of the app are told by the browser, this one by `changed`
  changed.addEventListener('change', on)
  window.addEventListener('storage', on)
  return () => { changed.removeEventListener('change', on); window.removeEventListener('storage', on) }
}
const read = (user: string) => { try { return localStorage.getItem(keyOf(user)) } catch { return null } }
function chosenIn(raw: string | null): string[] | null {
  try {
    const v: unknown = JSON.parse(raw ?? 'null')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, QUICK_MAX) : null
  } catch { return null }
}

/** Every screen a person may put on Quick Access: all they may open, but not the inbox, which is the Notifications panel. */
export const quickChoices = (me: Me): Screen[] => visibleScreens(me).filter((s) => s.id !== 'waiting')

/**
 * The screens on this person's Quick Access, in the order they were chosen; kept on this computer, per person. A screen they may no longer open is left out, so a choice never shows
 * more than their rights. `save(null)` goes back to the usual ones.
 */
export function useQuickAccess(me: Me) {
  const raw = useSyncExternalStore(subscribe, () => read(me.username))
  const screens = useMemo(() => {
    const may = quickChoices(me)
    return (chosenIn(raw) ?? USUAL).flatMap((id) => may.find((s) => s.id === id) ?? [])
  }, [me, raw])
  const save = (ids: string[] | null) => {
    try { if (ids) localStorage.setItem(keyOf(me.username), JSON.stringify(ids)); else localStorage.removeItem(keyOf(me.username)) } catch { /* storage unavailable */ }
    changed.dispatchEvent(new Event('change'))
  }
  return { screens, own: chosenIn(raw) !== null, save }
}

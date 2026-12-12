import { useCallback, useEffect, useState } from 'react'

/** Folding a screen's side menu (ui/SideMenu.tsx) to its icons, remembered per screen on this computer. */

function readFolded(key: string): boolean { try { return localStorage.getItem(key) === '1' } catch { return false } }
function writeFolded(key: string, v: boolean) { try { localStorage.setItem(key, v ? '1' : '0') } catch { /* storage unavailable */ } }

/** Whether the menu is folded, and the toggle; \ folds or opens it unless the person is typing. {@code storageKey} keeps the choice per screen. */
export function useFoldedMenu(storageKey: string): [boolean, () => void] {
  const [folded, setFolded] = useState(() => readFolded(storageKey))
  const toggle = useCallback(() => setFolded((f) => { writeFolded(storageKey, !f); return !f }), [storageKey])
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== '\\' || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [toggle])
  return [folded, toggle]
}

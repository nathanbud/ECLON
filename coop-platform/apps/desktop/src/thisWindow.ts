import { useEffect, useState } from 'react'

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** This desktop window's Minimize and Maximize (or Restore), for a window that draws its own title bar. Outside the desktop app they do nothing. */
export function useThisWindow() {
  const [maximized, setMaximized] = useState(false)
  const [win, setWin] = useState<import('@tauri-apps/api/window').Window | null>(null)
  useEffect(() => {
    if (!inTauri) return
    let off: (() => void) | undefined
    let live = true
    import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const w = getCurrentWindow()
      if (!live) return
      setWin(w)
      setMaximized(await w.isMaximized())
      off = await w.onResized(async () => setMaximized(await w.isMaximized()))
    })
    return () => { live = false; off?.() }
  }, [])
  return { maximized, onMinimize: () => { void win?.minimize() }, onMaximize: () => { void win?.toggleMaximize() } }
}

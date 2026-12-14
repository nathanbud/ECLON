/**
 * What the M key does to the menu of screens: 'toggle' (open it, or close it when open) or null (leave it alone).
 * It is ignored while typing, with a modifier key held, or on a held-down repeat. While the menu is closed it is also ignored when a dialog or list is open,
 * so it never interrupts work. While the menu is open it always closes it: the menu itself is a dialog (MUI's Drawer panel has role="dialog"),
 * so the dialog check would otherwise keep it from ever closing with M.
 */
/**
 * What stops M from opening the menu: a pop-up or an open list. A window inside the app (a dialog marked `data-app-window`, such as the person's window
 * in Settings > Users) does not: the menu opens over it, as over any screen.
 */
export const MENU_BLOCKERS = '[role="dialog"]:not([data-app-window]), [role="listbox"]'

export function menuKey(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean; target: EventTarget | null },
  menuOpen: boolean,
  otherOpen: () => boolean,
): 'toggle' | null {
  if (e.key.toLowerCase() !== 'm' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return null
  const t = e.target as HTMLElement | null
  if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return null
  if (menuOpen) return 'toggle'
  return otherOpen() ? null : 'toggle'
}

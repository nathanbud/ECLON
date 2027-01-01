import { adoptCredentials, currentCredentials, type LoanSearch } from './api'
import { describeSearch, searchQuery } from './loanSearch'
import { MENU_BLOCKERS, menuKey } from './nav/menuKey'
import { unsavedWork } from './leaveGuard'
import { reportWindowHash, reportWindowTitle, type ReportWindowRequest } from './reports/window/route'

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const NEED_SESSION = 'coop:need-session'
const SESSION = 'coop:session'
const SAVED = 'coop:loanapp-saved'
const CLOSE_ALL = 'coop:close-detached'
const KYC_SAVED = 'coop:kyc-saved'
const OPEN_MENU = 'coop:open-menu'
const USERS_SAVED = 'coop:users-saved'
const LOAN_TYPES_SAVED = 'coop:loan-types-saved'

export const LOAN_APP_ROUTE = '#/loan-application'
export const LOAN_SETUP_ROUTE = '#/loan-setup'
export const SETUP_SIZE = { w: 1180, h: 800 }
export const LOAN_TYPE_SIZE = { w: 1000, h: 760 }
export const LOAN_VIEW_ROUTE = '#/loan'
export const LOAN_VIEW_SIZE = { w: 1180, h: 820 }
export const KYC_ROUTE = '#/kyc'
export const KYC_SIZE = { w: 860, h: 760 }

export const USER_ROUTE = '#/user'
export const USER_SIZE = { w: 1240, h: 820 }

export const PAR_ROUTE = '#/par'
// '#/loan-find?' is told from '#/loan?' (one loan) by the dash
export const LOAN_FIND_ROUTE = '#/loan-find'
export const LOAN_FIND_SIZE = { w: 1240, h: 760 }
export const PAR_SIZE = { w: 1180, h: 780 }

export { REPORT_ROUTE } from './reports/window/route'
export const REPORT_SIZE = { w: 1280, h: 820 }

export const SEARCH_SIZE = { w: 560, h: 640 }
export const FORM_SIZE = { w: 1120, h: 780 }

interface Size { w: number; h: number }

/**
 * Opens a window of the app at {@code hash}: a frameless Tauri window labelled {@code <label>-<time>} (the label must be allowed in src-tauri/capabilities), or a pop-up in
 * a browser. It starts hidden and shows itself once drawn (revealThisWindow). Returns false when the browser blocked the pop-up.
 */
function openAppWindow(label: string, hash: string, title: string, size: Size, min: Size, what: string): boolean {
  if (!inTauri) return window.open(`${window.location.pathname}${hash}`, '_blank', `popup,width=${size.w},height=${size.h}`) != null
  import('@tauri-apps/api/webviewWindow').then(({ WebviewWindow }) => {
    const w = new WebviewWindow(`${label}-${Date.now()}`, {
      url: `index.html${hash}`, title, visible: false, width: size.w, height: size.h, minWidth: min.w, minHeight: min.h, decorations: false, center: true,
    })
    w.once('tauri://error', (e) => console.error(`Could not open the ${what} window`, e))
  })
  return true
}

interface Start { branchCode?: number; clientId?: number; typeCode?: number; applicationId?: number }

/** Opens the loan application form in a window of its own. Returns false when the window could not be opened. */
export function openLoanApplicationWindow(start: Start): boolean {
  const q = new URLSearchParams()
  if (start.branchCode != null) q.set('b', String(start.branchCode))
  if (start.clientId != null) q.set('c', String(start.clientId))
  if (start.typeCode != null) q.set('t', String(start.typeCode))
  if (start.applicationId != null) q.set('a', String(start.applicationId))
  const hash = `${LOAN_APP_ROUTE}?${q}`
  // With no member yet it is only a search box, so the window starts small and grows when there is a loan to profile.
  const small = start.clientId == null && start.applicationId == null
  if (!inTauri) return window.open(`${window.location.pathname}${hash}`, '_blank', 'popup,width=900,height=760') != null
  import('@tauri-apps/api/webviewWindow').then(({ WebviewWindow }) => {
    const w = new WebviewWindow(`loanapp-${Date.now()}`, {
      url: `index.html${hash}`, title: 'New loan application', visible: false, width: small ? SEARCH_SIZE.w : FORM_SIZE.w, height: small ? SEARCH_SIZE.h : FORM_SIZE.h, minWidth: 480, minHeight: 400, decorations: false, center: true,
    })
    w.once('tauri://error', (e) => console.error('Could not open the loan application window', e))
  })
  return true
}

/**
 * Find loan applications: the results of one search in a window of their own (Loan Module, Ctrl+F, Search), which runs the search itself and can be
 * refreshed; a window per search, so several can sit side by side. Returns false when the window could not be opened (nothing was searched).
 */
export function openLoanFindWindow(search: LoanSearch): boolean {
  return openAppWindow('loanfind', `${LOAN_FIND_ROUTE}?${searchQuery(search)}`, `Loan applications found: ${describeSearch(search)}`, LOAN_FIND_SIZE, { w: 720, h: 420 }, 'loan applications found')
}

/** Opens Loan Setup in a window of its own (its Amortization tab when asked). Returns false when the window could not be opened. */
export function openLoanSetupWindow(tab: 'types' | 'amortization' = 'types'): boolean {
  const hash = `${LOAN_SETUP_ROUTE}?tab=${tab}`
  if (!inTauri) return window.open(`${window.location.pathname}${hash}`, '_blank', `popup,width=${SETUP_SIZE.w},height=${SETUP_SIZE.h}`) != null
  import('@tauri-apps/api/webviewWindow').then(({ WebviewWindow }) => {
    const w = new WebviewWindow(`loansetup-${Date.now()}`, {
      url: `index.html${hash}`, title: 'Loan Setup', visible: false, width: SETUP_SIZE.w, height: SETUP_SIZE.h, minWidth: 760, minHeight: 520, decorations: false, center: true,
    })
    w.once('tauri://error', (e) => console.error('Could not open the loan setup window', e))
  })
  return true
}

/** Opens New loan type in a window of its own, so a click elsewhere does not close it. Returns false when the window could not be opened; the caller then shows it as a pop-up. */
export function openNewLoanTypeWindow(): boolean {
  return openAppWindow('loansetup', `${LOAN_SETUP_ROUTE}?new=1`, 'New loan type', LOAN_TYPE_SIZE, { w: 760, h: 520 }, 'new loan type')
}

/** Tells the Loan Setup window that a loan type was added or changed in a window of its own, so its list refreshes. */
export function announceLoanTypesSaved() {
  if (!inTauri) { try { new BroadcastChannel(LOAN_TYPES_SAVED).postMessage(1) } catch { /* not supported */ } return }
  void import('@tauri-apps/api/event').then(({ emit }) => emit(LOAN_TYPES_SAVED))
}

/** In the Loan Setup window: calls back when a loan type was added or changed in a window of its own. Returns what stops listening. */
export function onLoanTypesSaved(saved: () => void): () => void {
  if (!inTauri) {
    try { const c = new BroadcastChannel(LOAN_TYPES_SAVED); c.onmessage = saved; return () => c.close() } catch { return () => {} }
  }
  const off = import('@tauri-apps/api/event').then(({ listen }) => listen(LOAN_TYPES_SAVED, saved))
  return () => { void off.then((f) => f()) }
}

/** Opens one member's loan (its facts, schedule and ledger) in a window of its own, so it can be seen whole. It draws its own title bar (name, Loan menu, window buttons) like the main window. Returns false when the window could not be opened. */
export function openLoanWindow(loan: { branchCode: number; clientId: number; typeCode: number; refNo: number }): boolean {
  const q = new URLSearchParams({ b: String(loan.branchCode), c: String(loan.clientId), t: String(loan.typeCode), r: String(loan.refNo) })
  const hash = `${LOAN_VIEW_ROUTE}?${q}`
  if (!inTauri) return window.open(`${window.location.pathname}${hash}`, '_blank', `popup,width=${LOAN_VIEW_SIZE.w},height=${LOAN_VIEW_SIZE.h}`) != null
  import('@tauri-apps/api/webviewWindow').then(({ WebviewWindow }) => {
    const w = new WebviewWindow(`loanview-${Date.now()}`, {
      url: `index.html${hash}`, title: `Loan #${loan.refNo}`, visible: false, width: LOAN_VIEW_SIZE.w, height: LOAN_VIEW_SIZE.h, minWidth: 720, minHeight: 480, decorations: false, center: true,
    })
    w.once('tauri://error', (e) => console.error('Could not open the loan window', e))
  })
  return true
}

/** Opens one member's KYC record in a window of its own, so a teller can put it right without leaving the teller window. Returns false when the window could not be opened. */
export function openKycWindow(member: { branchCode: number; clientId: number }): boolean {
  const hash = `${KYC_ROUTE}?${new URLSearchParams({ b: String(member.branchCode), c: String(member.clientId) })}`
  if (!inTauri) return window.open(`${window.location.pathname}${hash}`, '_blank', `popup,width=${KYC_SIZE.w},height=${KYC_SIZE.h}`) != null
  import('@tauri-apps/api/webviewWindow').then(({ WebviewWindow }) => {
    const w = new WebviewWindow(`kyc-${Date.now()}`, {
      url: `index.html${hash}`, title: 'KYC', visible: false, width: KYC_SIZE.w, height: KYC_SIZE.h, minWidth: 560, minHeight: 480, decorations: false, center: true,
    })
    w.once('tauri://error', (e) => console.error('Could not open the KYC window', e))
  })
  return true
}

/**
 * Opens a person's account (Settings > Users) in a window of its own, with the toolbar of the window inside the app (Account menu, Edit, Save,
 * Cancel, colour, window buttons) as its title bar. Returns false when the window could not be opened; the caller then shows it inside the app.
 */
export function openUserWindow(username: string): boolean {
  return openAppWindow('user', `${USER_ROUTE}?${new URLSearchParams({ u: username })}`, `Account: ${username}`, USER_SIZE, { w: 760, h: 520 }, 'account')
}

/** Tells the main window that a person's account was changed in a window of its own, so the Users list refreshes. */
export function announceUsersSaved() {
  if (!inTauri) { try { new BroadcastChannel(USERS_SAVED).postMessage(1) } catch { /* not supported */ } return }
  void import('@tauri-apps/api/event').then(({ emit }) => emit(USERS_SAVED))
}

/** One part of the Portfolio at Risk report, for a window of its own. */
export type ParPart = 'age' | 'types' | 'dosri' | 'pastdue'
export const PAR_PART_TITLES: Record<ParPart, string> = { age: 'By age', types: 'By loan type', dosri: 'DOSRI loans', pastdue: 'Past-due loans' }

/**
 * Opens one part of the Portfolio at Risk report (by age, by loan type, DOSRI loans or past-due loans) in a window of its own, for the branch and date
 * on screen, so it can sit beside the rest or on another monitor. Several can be open at once. Returns false when the window could not be opened.
 */
export function openParWindow(part: ParPart, branchCode: number, asOf: string): boolean {
  const hash = `${PAR_ROUTE}?${new URLSearchParams({ v: part, b: String(branchCode), d: asOf })}`
  return openAppWindow(`par-${part}`, hash, `Portfolio at Risk: ${PAR_PART_TITLES[part]} (${asOf})`, PAR_SIZE, { w: 640, h: 420 }, 'portfolio at risk')
}

/**
 * Run report, on every report screen: opens the report in a window of its own for the choices given; the window runs it, with Refresh, its files (Excel, PDF, CSV)
 * and Print. A window per run, so several can sit side by side. Returns false when the window could not be opened (nothing was run).
 */
export function openReportWindow(request: ReportWindowRequest): boolean {
  return openAppWindow('report', reportWindowHash(request), reportWindowTitle(request), REPORT_SIZE, { w: 720, h: 480 }, 'report')
}

/** Tells the main window that a member's KYC record was saved in a KYC window, so the teller's KYC sign refreshes. */
export function announceKycSaved() {
  if (!inTauri) { try { new BroadcastChannel(KYC_SAVED).postMessage(1) } catch { /* not supported */ } return }
  void import('@tauri-apps/api/event').then(({ emit }) => emit(KYC_SAVED))
}

/** In the main window: gives the sign-in to detached windows that ask for it, and closes them when the person signs out. */
export async function serveDetachedWindows(onSaved: () => void, onKycSaved: () => void = () => {}, onMenu: () => void = () => {}, onUsersSaved: () => void = () => {}): Promise<() => void> {
  if (!inTauri) {
    const chs: BroadcastChannel[] = []
    try {
      const a = new BroadcastChannel(SAVED); a.onmessage = onSaved; chs.push(a)
      const k = new BroadcastChannel(KYC_SAVED); k.onmessage = onKycSaved; chs.push(k)
      const m = new BroadcastChannel(OPEN_MENU); m.onmessage = () => { window.focus(); onMenu() }; chs.push(m)
      const u = new BroadcastChannel(USERS_SAVED); u.onmessage = onUsersSaved; chs.push(u)
    } catch { /* not supported */ }
    return () => chs.forEach((c) => c.close())
  }
  const { listen, emit } = await import('@tauri-apps/api/event')
  const offs = await Promise.all([
    listen(NEED_SESSION, () => { const token = currentCredentials(); if (token) emit(SESSION, token) }),
    listen(SAVED, onSaved),
    listen(KYC_SAVED, onKycSaved),
    listen(USERS_SAVED, onUsersSaved),
    // M in a window of its own: the main window comes forward with its menu of screens open
    listen(OPEN_MENU, async () => {
      const { getCurrentWindow } = await import('@tauri-apps/api/window')
      const w = getCurrentWindow()
      if (await w.isMinimized()) await w.unminimize()
      await w.setFocus()
      onMenu()
    }),
  ])
  const signedOut = () => { emit(CLOSE_ALL) }
  window.addEventListener('coop:signed-out', signedOut)
  return () => { offs.forEach((f) => f()); window.removeEventListener('coop:signed-out', signedOut) }
}

/** In a detached window: asks the main window for the sign-in (a new window starts without it) and closes itself when the main window signs out. */
export async function adoptSessionFromMainWindow(): Promise<void> {
  if (currentCredentials() || !inTauri) return
  const { listen, emit } = await import('@tauri-apps/api/event')
  await listen(CLOSE_ALL, () => { void closeThisWindow() })
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 2000) // no main window answered: the normal sign-in screen shows
    void listen<string>(SESSION, (e) => { adoptCredentials(e.payload); clearTimeout(timer); resolve() }).then(() => emit(NEED_SESSION))
  })
}

/**
 * In a window of its own (loan application, Loan Setup, a loan, KYC, Portfolio at Risk): M brings the main window forward with its menu of screens
 * open, by the same rules as in the main window (nav/menuKey.ts: not while typing, with a modifier key, or with a pop-up open in this window).
 */
export function menuKeyInDetachedWindow(): () => void {
  const on = (e: KeyboardEvent) => {
    if (menuKey(e, false, () => !!document.querySelector(MENU_BLOCKERS)) !== 'toggle') return
    e.preventDefault()
    if (!inTauri) { try { new BroadcastChannel(OPEN_MENU).postMessage(1) } catch { /* not supported */ } return }
    void import('@tauri-apps/api/event').then(({ emit }) => emit(OPEN_MENU))
  }
  window.addEventListener('keydown', on)
  return () => window.removeEventListener('keydown', on)
}

/** Tells the main window that the detached form saved an application, so its lists refresh. */
export function announceLoanApplicationSaved() {
  if (!inTauri) { try { new BroadcastChannel(SAVED).postMessage(1) } catch { /* not supported */ } return }
  void import('@tauri-apps/api/event').then(({ emit }) => emit(SAVED))
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
let resizing = 0

/**
 * Resizes this window to the given inner size, easing over about a fifth of a second and keeping its centre where it was.
 * The window system has no animated resize of its own, so it is stepped. Does nothing outside the desktop app.
 */
export async function resizeThisWindow(to: { w: number; h: number }): Promise<void> {
  if (!inTauri) return
  const { getCurrentWindow, LogicalSize, LogicalPosition } = await import('@tauri-apps/api/window')
  const win = getCurrentWindow()
  const scale = await win.scaleFactor()
  const from = (await win.innerSize()).toLogical(scale)
  const pos = (await win.outerPosition()).toLogical(scale)
  const dw = to.w - from.width, dh = to.h - from.height
  if (Math.abs(dw) < 2 && Math.abs(dh) < 2) return
  const run = ++resizing
  const place = (t: number) => Promise.all([
    win.setSize(new LogicalSize(Math.round(from.width + dw * t), Math.round(from.height + dh * t))),
    win.setPosition(new LogicalPosition(Math.round(pos.x - (dw * t) / 2), Math.max(0, Math.round(pos.y - (dh * t) / 2)))),
  ])
  if (reducedMotion()) { await place(1); return }
  const start = performance.now(), ms = 220
  await new Promise<void>((resolve) => {
    const step = async (now: number) => {
      if (run !== resizing) return resolve() // a newer resize took over
      const p = Math.min(1, (now - start) / ms)
      await place(1 - Math.pow(1 - p, 3))
      if (p < 1) requestAnimationFrame(step); else resolve()
    }
    requestAnimationFrame(step)
  })
}

/**
 * In a detached window, once the first screen has painted: shows the window (it is created hidden so there is no blank flash) and lets the
 * content ease in. If anything goes wrong the window is shown anyway after a few seconds.
 */
let revealed = false

export async function revealThisWindow(): Promise<void> {
  if (revealed) return
  revealed = true
  const root = document.documentElement
  if (!inTauri) { root.dataset.win = 'in'; return }
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const win = getCurrentWindow()
  // Closing by the title bar goes through the same fade as the Close button.
  // Closing by the system (Alt+F4) with unsaved work: the window asks first (it listens for coop:close-requested), as its own Close does.
  await win.onCloseRequested((e) => { e.preventDefault(); if (unsavedWork()) window.dispatchEvent(new Event('coop:close-requested')); else void closeThisWindow() })
  await win.show()
  root.dataset.win = 'in'
  await win.setFocus()
}

let closing = false

/** Eases the content out, then closes this window. Closes at once when the system asks for less motion. */
export async function closeThisWindow(): Promise<void> {
  if (closing) return
  closing = true
  if (!inTauri) { window.close(); return }
  if (!reducedMotion()) {
    document.documentElement.dataset.win = 'out'
    await new Promise((r) => setTimeout(r, 180))
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  await getCurrentWindow().destroy()
}

import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { openLoanApplicationWindow, openLoanSetupWindow, serveDetachedWindows } from './detachedWindow'
import AccountsPage from './AccountsPage'
import CdaCodesPage from './CdaCodesPage'
import AccountTypesPage from './AccountTypesPage'
import SavingsDormancyPage from './SavingsDormancyPage'
import BusinessDayPage from './BusinessDayPage'
import ApprovalsPage from './ApprovalsPage'
import ClientProfilePage from './ClientProfilePage'
import type { Id } from './clients'
import Dashboard, { type View } from './Dashboard'
import ErrorBoundary from './ErrorBoundary'
import FrontOfficePage from './FrontOfficePage'
import LoanModulePage from './LoanModulePage'
import ChargesPage from './ChargesPage'
import HoldReleasesPage from './HoldReleasesPage'
import LoanApplicationDialog from './LoanApplicationDialog'
import TopBar from './TopBar'
import { BusinessDayClosedNotice } from './BusinessDayClosedNotice'
import { GlobalBusyBar } from './ui/Loading'
import UsersPage from './UsersPage'
import AuditLogPage from './AuditLogPage'
import PrivacyPage from './PrivacyPage'
import CicPage from './CicPage'
import CicSettingsPage from './CicSettingsPage'
import LoanSetupPage from './LoanSetupPage'
import SettingsPage from './SettingsPage'
import AccountingPage from './AccountingPage'
import BackOfficePage from './BackOfficePage'
import ProcurementPage from './ProcurementPage'
import InventoryPage from './InventoryPage'
import PosPage from './PosPage'
import AssetsPage from './AssetsPage'
import ReportsPage from './ReportsPage'
import DocumentsPage from './DocumentsPage'
import DividendsPage from './DividendsPage'
import WorkflowSettingsPage from './WorkflowSettingsPage'
import MembershipPolicyPage from './MembershipPolicyPage'
import TellerLimitsPage from './TellerLimitsPage'
import PoliciesPage from './PoliciesPage'
import AccessRequestsPage from './AccessRequestsPage'
import SlControlsPage from './SlControlsPage'
import ProductRolesPage from './ProductRolesPage'
import JobRolesPage from './JobRolesPage'
import DepartmentsPage from './DepartmentsPage'
import MemberDefaultsPage from './MemberDefaultsPage'
import FeaturesPage from './FeaturesPage'
import DocumentationPage from './DocumentationPage'
import BackupPage from './BackupPage'
import SystemErrorsPage from './SystemErrorsPage'
import StarterSetupPage from './StarterSetupPage'
import BrandingPage from './BrandingPage'
import CoopInfoPage from './CoopInfoPage'
import DatabaseConnectionsPage from './DatabaseConnectionsPage'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import { unsavedWork } from './leaveGuard'
import { screenFor } from './nav/screens'
import { requestSectionFor } from './profile/sectionRequest'
import KycReviewPage from './KycReviewPage'
import { TABS } from './profile/constants'
import SideNav from './nav/SideNav'
import { listenForEscape, pushed } from './nav/back'
import { MENU_BLOCKERS, menuKey } from './nav/menuKey'
import { SessionGate, useMe } from './session'
import { OverridePopup } from './Overrides'
import { ToolbarSlotProvider } from './toolbarSlot'

const titles: Record<View, string> = {
  home: 'Coop Platform', productroles: 'Product roles', jobroles: 'Roles', loans: 'Loan Module', holdreleases: 'Co-maker holds', charges: 'Member charges', members: 'Member Profile', accounts: 'Chart of Accounts', cdacodes: 'CDA codes', accounting: 'Accounting', backoffice: 'Back Office', approvals: 'Waiting for you', users: 'Users', accessrequests: 'Access requests', audit: 'Audit Log', loansetup: 'Loan Setup', amortization: 'Loan Setup', settings: 'Settings', frontoffice: 'Front Office', loanapp: 'Coop Platform', procurement: 'Purchasing', inventory: 'Inventory', pos: 'Point of Sale', assets: 'Fixed Assets', reports: 'Reports', documents: 'Documents', workflows: 'Approval workflows', membershippolicy: 'Membership policy', tellerlimits: 'Teller Limits', policies: 'Policies', slcontrols: 'SL Controls', departments: 'Departments', memberdefaults: 'Member defaults', features: 'Features', documentation: 'Documentation', branding: 'Sign-in screen', coopinfo: 'Coop Information', connections: 'Database connection', backup: 'Backup', privacy: 'Data privacy', cic: 'CIC submission', cicsettings: 'CIC settings', dividends: 'Dividends', kycreview: 'KYC review', accounttypes: 'Account Types', dormancy: 'Savings Dormancy', businessday: 'Business Day', errors: 'Error log', startersetup: 'Starter setup',
}

/** Where the person is: a screen, and the tab inside it when the menu or the search named one. */
interface Place { view: View; tab?: string }

/** A screen as it was left, so Esc can go back to it: with the member that was open and whether it was opened from Settings. */
interface Visit extends Place { client: Id | null; fromSettings: boolean }
const sameClient = (a: Id | null, b: Id | null) => (a === null || b === null ? a === b : a.branchCode === b.branchCode && a.clientId === b.clientId)
const sameVisit = (a: Visit, b: Visit) => a.view === b.view && a.tab === b.tab && sameClient(a.client, b.client)

function Signed() {
  const qc = useQueryClient()
  const me = useMe()
  const [place, setPlace] = useState<Place>({ view: 'home' })
  const { view, tab } = place
  // A loan application saved in its own window refreshes the lists here.
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    const stop = serveDetachedWindows(() => { qc.invalidateQueries({ queryKey: ['member-loans'] }); qc.invalidateQueries({ queryKey: ['loan-applications'] }); qc.invalidateQueries({ queryKey: ['loan-releases'] }) },
      () => { qc.invalidateQueries({ queryKey: ['kyc'] }); qc.invalidateQueries({ queryKey: ['kyc-review'] }) },
      () => setMenuOpen(true),
      () => { qc.invalidateQueries({ queryKey: ['users'] }); qc.invalidateQueries({ queryKey: ['user-profile'] }); qc.invalidateQueries({ queryKey: ['user-transaction-types'] }) })
    return () => { void stop.then((f) => f()) }
  }, [qc])
  // The open client lives here so the app-wide search can open a profile from any screen.
  const [client, setClient] = useState<Id | null>(null)
  // Screens opened from Settings go back to Settings, not to the dashboard.
  const [cameFromSettings, setCameFromSettings] = useState(false)
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  // The menu of screens is hidden until the logo (or M) opens it.
  const [leavingText, setLeavingText] = useState('')
  // The screens left behind, newest last; Esc goes back through them.
  const history = useRef<Visit[]>([])
  /** Remembers this screen before moving away from it. */
  const remember = () => { history.current = pushed(history.current, { view, tab, client, fromSettings: cameFromSettings }, sameVisit) }
  /** Does the move, or asks first when the screen holds unsaved work. Every way of leaving a screen goes through here: the menu, the tiles, the search, Home and the H key. */
  const guarded = (move: () => void) => {
    const unsaved = unsavedWork()
    if (unsaved) { setLeavingText(unsaved); setLeaving(() => move); return }
    move()
  }
  const goTo = (v: View, t: string | undefined, fromSettings: boolean) => guarded(() => { remember(); setCameFromSettings(fromSettings && v !== 'home'); setPlace({ view: v, tab: t }) })
  // The Loan Application tile goes straight to the form in its own window; the in-app dialog is only the fallback if that window cannot open.
  const navigate = (v: View, t?: string, fromSettings = false) => {
    if (v === 'loanapp' && openLoanApplicationWindow({})) return
    if ((v === 'loansetup' || v === 'amortization') && openLoanSetupWindow(v === 'amortization' ? 'amortization' : 'types')) return
    if (v === view && t === tab) return
    goTo(v, t, fromSettings)
  }
  const openClient = (id: Id) => guarded(() => { remember(); setClient(id); setCameFromSettings(false); setPlace({ view: 'members' }) })
  /** Picking another member on the profile screen is a step too, so Esc returns to the one before (or to the search). */
  const selectClient = (id: Id) => { if (!sameClient(id, client)) remember(); setClient(id) }
  const here = screenFor(view, tab)?.label ?? titles[view]
  // The window title names the screen, for the task bar, the window list and screen readers.
  useEffect(() => { document.title = view === 'home' ? 'Coop Platform' : `${here} · Coop Platform` }, [view, here])
  /** Straight to the dashboard, asking first when a screen holds unsaved work. */
  const goHome = () => { setMenuOpen(false); guarded(() => { if (view !== 'home') remember(); setCameFromSettings(false); setPlace({ view: 'home' }) }) }
  /** Esc: back to the screen before (and the member that was open there), asking first when this screen holds unsaved work. With nothing to go back to,
   * a member's profile returns to the search, and any other screen to Settings (when opened from there) or the dashboard. */
  const back = () => guarded(() => {
    const prev = history.current[history.current.length - 1]
    if (prev) {
      history.current = history.current.slice(0, -1)
      if (prev.view === 'members') setClient(prev.client)
      setCameFromSettings(prev.fromSettings)
      setPlace({ view: prev.view, tab: prev.tab })
      return
    }
    if (view === 'members' && client) { setClient(null); return }
    if (view === 'home') return
    if (cameFromSettings && view !== 'settings') { setCameFromSettings(false); setPlace({ view: 'settings' }) } else setPlace({ view: 'home' })
  })
  const backRef = useRef(back)
  backRef.current = back
  const menuRef = useRef(menuOpen)
  menuRef.current = menuOpen
  useEffect(() => listenForEscape(() => backRef.current(), () => menuRef.current), [])
  // M opens and closes the menu of screens (the logo does the same). Rules in nav/menuKey.ts: ignored while typing or with a modifier key held; opening also waits for any open dialog.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (menuKey(e, menuRef.current, () => !!document.querySelector(MENU_BLOCKERS)) === 'toggle') setMenuOpen((o) => !o)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  // H goes to the main dashboard from any screen. It is ignored while typing, with a modifier key held, or while a dialog is open, so it never interrupts work.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'h' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return
      goHome()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })
  return (
    <ToolbarSlotProvider>
      <Dialog open={!!leaving} onClose={() => setLeaving(null)} aria-labelledby="leave-title">
        <DialogTitle id="leave-title">Leave without saving?</DialogTitle>
        <DialogContent><DialogContentText>{leavingText} Leaving this screen will lose it.</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setLeaving(null)} autoFocus>Stay</Button>
          <Button color="error" onClick={() => { const go = leaving; setLeaving(null); go?.() }}>Leave</Button>
        </DialogActions>
      </Dialog>
      <TopBar
        title={here}
        onHome={view === 'home' ? undefined : () => guarded(() => { remember(); if (cameFromSettings && view !== 'settings') { setCameFromSettings(false); setPlace({ view: 'settings' }) } else setPlace({ view: 'home' }) })}
        onNavigate={navigate} onOpenClient={openClient}
        onMenu={() => setMenuOpen((o) => !o)} menuOpen={menuOpen}
      />
      <GlobalBusyBar />
      {/* a supervisor override sent to this person by name pops up wherever they are */}
      <OverridePopup username={me.username} />
      <BusinessDayClosedNotice onOpen={() => navigate('businessday')} hide={view === 'businessday'} />
      <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
        <SideNav view={view} tab={tab} onNavigate={navigate} open={menuOpen} onClose={() => setMenuOpen(false)} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <ErrorBoundary resetKey={`${view}/${tab ?? ''}`}>
            {(view === 'home' || view === 'loanapp') && <Dashboard onOpen={navigate} onMenu={() => setMenuOpen(true)} />}
            {view === 'loanapp' && <LoanApplicationDialog onClose={() => setPlace({ view: 'home' })} />}
            {view === 'members' && <ClientProfilePage selected={client} onSelect={selectClient} />}
            {view === 'accounts' && <AccountsPage />}
            {view === 'cdacodes' && <CdaCodesPage />}
            {view === 'accounttypes' && <AccountTypesPage key={tab ?? ''} kind={tab} />}
            {view === 'dormancy' && <SavingsDormancyPage />}
            {view === 'businessday' && <BusinessDayPage />}
            {view === 'accounting' && <AccountingPage key={tab ?? ''} initialTab={tab} />}
            {view === 'backoffice' && <BackOfficePage key={tab ?? ''} initialTab={tab} />}
            {view === 'approvals' && <ApprovalsPage onOpenClient={openClient} onOpen={navigate} />}
            {view === 'users' && <UsersPage onAuditLog={() => navigate('audit', undefined, cameFromSettings)} />}
            {view === 'audit' && <AuditLogPage />}
            {view === 'privacy' && <PrivacyPage />}
            {view === 'cic' && <CicPage onOpen={navigate} />}
            {view === 'cicsettings' && <CicSettingsPage onOpen={navigate} />}
            {view === 'dividends' && <DividendsPage key={tab ?? ''} initialTab={tab} />}
            {view === 'loansetup' && <LoanSetupPage key="types" />}
            {view === 'amortization' && <LoanSetupPage key="amortization" initialTab="amortization" />}
            {view === 'settings' && <SettingsPage onOpen={(v, t) => navigate(v, t, true)} />}
            {view === 'frontoffice' && <FrontOfficePage key={tab ?? ''} initialTab={tab} onBusinessDay={() => navigate('businessday')} />}
            {view === 'loans' && <LoanModulePage />}
            {view === 'holdreleases' && <HoldReleasesPage />}
            {view === 'charges' && <ChargesPage />}
            {view === 'procurement' && <ProcurementPage key={tab ?? ''} initialTab={tab} />}
            {view === 'inventory' && <InventoryPage key={tab ?? ''} initialTab={tab} />}
            {view === 'pos' && <PosPage />}
            {view === 'assets' && <AssetsPage />}
            {view === 'reports' && <ReportsPage key={tab ?? ''} initialTab={tab} onOpen={navigate} />}
            {view === 'documents' && <DocumentsPage />}
            {view === 'workflows' && <WorkflowSettingsPage />}
            {view === 'membershippolicy' && <MembershipPolicyPage />}
            {view === 'tellerlimits' && <TellerLimitsPage />}
            {view === 'accessrequests' && <AccessRequestsPage />}
            {view === 'slcontrols' && <SlControlsPage />}
            {view === 'productroles' && <ProductRolesPage />}
            {view === 'jobroles' && <JobRolesPage />}
            {view === 'kycreview' && <KycReviewPage onOpenMember={(id) => { requestSectionFor(id, TABS.indexOf('KYC')); openClient(id) }} />}
            {view === 'documentation' && <DocumentationPage />}
            {view === 'branding' && <BrandingPage />}
            {view === 'coopinfo' && <CoopInfoPage />}
            {view === 'departments' && <DepartmentsPage />}
            {view === 'memberdefaults' && <MemberDefaultsPage />}
            {view === 'features' && <FeaturesPage />}
            {view === 'connections' && <DatabaseConnectionsPage />}
            {view === 'backup' && <BackupPage />}
            {view === 'policies' && <PoliciesPage key={tab ?? ''} initialGroup={tab} />}
            {view === 'errors' && <SystemErrorsPage />}
            {view === 'startersetup' && <StarterSetupPage />}
          </ErrorBoundary>
        </Box>
      </Box>
    </ToolbarSlotProvider>
  )
}

export default function App() {
  return (
    <SessionGate>
      <Signed />
    </SessionGate>
  )
}

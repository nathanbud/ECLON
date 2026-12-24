import { Box, Tab, Tabs, Typography } from '@mui/material'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getMe, type Me } from './api'
import { signedIn, signOut, whenSignedOut } from './http'
import AuditPage from './pages/AuditPage'
import BackupsPage from './pages/BackupsPage'
import BatchesPage from './pages/BatchesPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import DashboardPage, { type Go } from './pages/DashboardPage'
import DocumentationPage from './pages/DocumentationPage'
import ImportsPage from './pages/ImportsPage'
import LedgerPage from './pages/ledger/LedgerPage'
import MembersPage from './pages/MembersPage'
import SettingsPage from './pages/SettingsPage'
import SignInPage from './pages/SignInPage'
import UsersPage from './pages/UsersPage'
import { HEADER } from './theme'
import { UserMenu } from './ui/UserMenu'

type View = 'home' | 'batches' | 'ledger' | 'members' | 'imports' | 'settings' | 'users' | 'audit' | 'backups' | 'docs' | 'password'

/** The CIC app: sign-in, then the dashboard, the batches, the loan ledger, the members (read only), the data imports and (administrators) settings, users, the audit log and the backups. */
export default function App() {
  const qc = useQueryClient()
  const [me, setMe] = useState<Me | null>(null)
  const [checking, setChecking] = useState(signedIn())
  const [reason, setReason] = useState<string | null>(null)
  const [view, setView] = useState<View>('home')
  /** the batch the dashboard sent the person to; a tab opens the list */
  const [batchId, setBatchId] = useState<number | null>(null)

  const out = (why: string | null) => { signOut(); setMe(null); setView('home'); setReason(why); qc.clear() }
  useEffect(() => {
    whenSignedOut((e) => out(e.message))
    if (signedIn()) getMe().then(setMe, () => signOut()).finally(() => setChecking(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (checking) return null
  if (!me) return <SignInPage reason={reason} onSignedIn={(m) => { setReason(null); setMe(m) }} />
  if (me.mustChangePassword) return <ChangePasswordPage me={me} forced onDone={setMe} />

  const tabs: [View, string][] = [['home', 'Dashboard'], ['batches', 'Submissions'], ['ledger', 'Loan ledger'], ['members', 'Members'], ['imports', 'Data imports']]
  if (me.admin) tabs.push(['settings', 'Settings'], ['users', 'Users'], ['audit', 'Audit log'], ['backups', 'Backups'])
  tabs.push(['docs', 'Documentation'])
  const go: Go = (to, id) => { setBatchId(id ?? null); setView(to); window.scrollTo(0, 0) }

  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default' }}>
      <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 'appBar', height: HEADER, display: 'flex', alignItems: 'center', gap: 2, px: 2, borderBottom: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Typography variant="subtitle2" component="p" sx={{ fontSize: 15 }}>CIC Submission</Typography>
        <Tabs value={view === 'password' ? false : view} onChange={(_, v: View) => { setBatchId(null); setView(v) }} variant="scrollable" sx={{ flex: 1, minWidth: 0 }} aria-label="Screens">
          {tabs.map(([v, label]) => <Tab key={v} value={v} label={label} />)}
        </Tabs>
        <UserMenu me={me} onPassword={() => setView('password')} onSignOut={() => out(null)} />
      </Box>
      <Box component="main" sx={{ p: { xs: 2, md: 3 } }}>
        {view === 'home' && <DashboardPage admin={me.admin} go={go} />}
        {view === 'batches' && <BatchesPage openId={batchId} admin={me.admin} onSettings={() => setView('settings')} />}
        {view === 'ledger' && <LedgerPage onImports={() => setView('imports')} />}
        {view === 'members' && <MembersPage />}
        {view === 'imports' && <ImportsPage admin={me.admin} />}
        {view === 'settings' && me.admin && <SettingsPage />}
        {view === 'users' && me.admin && <UsersPage me={me.username} />}
        {view === 'audit' && me.admin && <AuditPage />}
        {view === 'backups' && me.admin && <BackupsPage />}
        {view === 'docs' && <DocumentationPage admin={me.admin} go={go} />}
        {view === 'password' && <ChangePasswordPage me={me} forced={false} onDone={(m) => { setMe(m); setView('home') }} onCancel={() => setView('home')} />}
      </Box>
    </Box>
  )
}

import { getMember, type Lookups, type Member } from '../api'
import { BLANK_MEMBER, FRESH_GROUPS, GROUPS, GROUP_KEYS, SECTION_KEYS, TABS, TAB_KEYS, groupForKey, sectionForKey } from './constants'
import { SECTION_FEATURE, featureOn, useFeaturesOff } from '../ui/features'
import { BillingTab, DetailsTab, HistoryTab, MembershipTab, PersonalTab } from './InfoTabs'
import { BeneficiariesTab } from './Beneficiaries'
import { KycTab } from './Kyc'
import { ReceivablesTab } from './Receivables'
import { ShareCapitalTab } from './ShareCapital'
import { SavingsTab } from './Savings'
import { TimeDepositsTab } from './TimeDeposits'
import DocumentsPanel from '../DocumentsPanel'
import LoansTab from '../LoansTab'
import { type Id } from '../clients'
import { type ReactElement, type ReactNode, useEffect, useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Box, ButtonBase, Skeleton, Tab, Tabs } from '@mui/material'
import { Alert } from '../ui/Alert'
import { FiChevronDown, FiChevronRight, FiDatabase, FiList, FiUser } from 'react-icons/fi'
import { SIDE, glass } from '../glass'
import { tabIcon } from './navIcons'
import { ProfileHeader, SideFrame, SideScroll } from './ProfileHeader'
import { ProfileStrip } from './ProfileStrip'
import { StatTiles } from './StatTiles'
import { RADIUS } from '../theme'
import { takePendingSection } from './sectionRequest'

function TabContent({ tab, m, lk, canImages }: { tab: number; m: Member; lk?: Lookups; canImages: boolean }) {
  const key = TAB_KEYS[tab]
  if (key === 'membership') return <MembershipTab m={m} lk={lk} />
  if (key === 'personal') return <PersonalTab m={m} lk={lk} />
  if (key === 'history') return <HistoryTab id={m.id} />
  if (key === 'beneficiaries') return <BeneficiariesTab id={m.id} lk={lk} />
  if (key === 'kyc') return <KycTab id={m.id} canImages={canImages} />
  if (key === 'billing') return <BillingTab id={m.id} />
  if (key === 'shares') return <ShareCapitalTab id={m.id} />
  if (key === 'savings') return <SavingsTab id={m.id} />
  if (key === 'receivables') return <ReceivablesTab id={m.id} />
  if (key === 'timedeposits') return <TimeDepositsTab id={m.id} />
  if (key === 'documents') return <DocumentsPanel entityType="MEMBER" entityId={String(m.id.clientId)} />
  if (key === 'loans') return <LoansTab branchCode={m.id.branchCode} clientId={m.id.clientId} />
  return <DetailsTab id={m.id} tab={key} title={TABS[tab]} lk={lk} />
}

/** The key that opens a menu entry, shown at its right end; `lit` on the open section's. */
function KeyCap({ k, lit }: { k: string; lit: boolean }) {
  return (
    <Box component="kbd" aria-hidden sx={{ fontFamily: 'inherit', fontSize: 11, fontWeight: 600, lineHeight: 1, px: 0.6, py: 0.35, borderRadius: `${RADIUS}px`, border: `1px solid ${lit ? 'color-mix(in srgb, currentColor 40%, transparent)' : SIDE.line}`, opacity: 0.8 }}>{k}</Box>
  )
}

/** What each group is called in the main menu, and its icon. `ownPage` is for a group whose first section is the entry itself rather than a row in its sub-menu (none now). */
const MAIN: Record<string, { label: string; icon: ReactElement; ownPage: boolean }> = {
  Info: { label: 'Member info', icon: <FiUser />, ownPage: false },
  Accounts: { label: 'Accounts', icon: <FiDatabase />, ownPage: false },
  Other: { label: 'Other', icon: <FiList />, ownPage: false },
}

/**
 * The section menu in the side panel: a main menu of the groups (Member info, Accounts, Other). Opening one shows its sections as a sub-menu under it, the open section lit as a
 * bar. Only one group is open at a time. Pressing a main entry opens its first section (Membership, under Member info). Each sub-menu is a vertical tab
 * list, so the arrow keys move within it, as the two tab strips did before.
 */
function SideTabs({ groups, tab, onChange }: { groups: { label: string; tabs: number[] }[]; tab: number; onChange: (tab: number) => void }) {
  const current = Math.max(0, groups.findIndex((g) => g.tabs.includes(tab)))
  // The group whose sub-menu is showing. It follows the open section, and pressing the open group's main entry folds it.
  const [shown, setShown] = useState<number | null>(current)
  const [followed, setFollowed] = useState(current)
  if (followed !== current) { setFollowed(current); setShown(current) }

  const row = (active: boolean) => ({
    width: '100%', display: 'flex', alignItems: 'center', gap: 1.25, minHeight: 38, px: 2, justifyContent: 'flex-start', textAlign: 'left', borderRadius: 0, fontSize: 13,
    fontWeight: active ? 600 : 500, color: active ? SIDE.selectedText : SIDE.text, backgroundColor: active ? SIDE.selected : 'transparent',
    '&:hover': { backgroundColor: active ? SIDE.selected : SIDE.hover },
    '&.Mui-focusVisible': { outline: `2px solid ${active ? SIDE.selectedText : SIDE.selected}`, outlineOffset: -2 },
  }) as const

  return (
    <Box component="nav" aria-label="Profile sections" sx={{ pb: 1, mt: 0.5, borderTop: `1px solid ${SIDE.line}` }}>
      {groups.map((g, gi) => {
        const main = MAIN[g.label] ?? { label: g.label, icon: <FiList />, ownPage: false }
        const open = shown === gi
        const inGroup = gi === current
        const subs = main.ownPage ? g.tabs.slice(1) : g.tabs
        const mainActive = main.ownPage && tab === g.tabs[0]
        return (
          <Box key={g.label}>
            <ButtonBase
              aria-expanded={open} aria-controls={`profile-sub-${gi}`} aria-keyshortcuts={GROUP_KEYS[g.label]}
              onClick={() => {
                if (inGroup && (!main.ownPage || tab === g.tabs[0])) setShown(open ? null : gi)
                else { onChange(g.tabs[0]); setShown(gi) }
              }}
              sx={{ ...row(mainActive), ...(inGroup && !mainActive && { boxShadow: `inset 3px 0 0 ${SIDE.selected}` }) }}
            >
              <Box aria-hidden sx={{ display: 'flex', fontSize: 17, flexShrink: 0, width: 20, justifyContent: 'center' }}>{main.icon}</Box>
              <Box component="span" sx={{ flex: 1, minWidth: 0 }}>{main.label}</Box>
              {GROUP_KEYS[g.label] && <KeyCap k={GROUP_KEYS[g.label]} lit={mainActive} />}
              {subs.length > 0 && <Box aria-hidden sx={{ display: 'flex', fontSize: 15, opacity: 0.8 }}>{open ? <FiChevronDown /> : <FiChevronRight />}</Box>}
            </ButtonBase>
            {open && subs.length > 0 && (
              <Tabs
                id={`profile-sub-${gi}`} orientation="vertical" value={subs.includes(tab) ? tab : false} onChange={(_, v: number) => onChange(v)} aria-label={`${main.label} sections`}
                sx={{
                  minHeight: 0, width: '100%', p: 0, borderRadius: 0, backgroundColor: SIDE.sub, // edge to edge in every look (Modern's tabs are a small pill)
                  '& .MuiTabs-indicator': { display: 'none' },
                  '& .MuiTab-root': {
                    minHeight: 34, pl: 5.5, pr: 2, justifyContent: 'flex-start', textAlign: 'left', textTransform: 'none', fontSize: 13, fontWeight: 400, maxWidth: 'none', gap: 1.25,
                    color: SIDE.muted, borderRadius: 0, alignItems: 'center',
                    '& .MuiTab-iconWrapper': { fontSize: 15, m: 0 },
                    '&:hover': { backgroundColor: SIDE.hover, color: SIDE.text },
                    '&.Mui-focusVisible': { outline: `2px solid ${SIDE.selected}`, outlineOffset: -2 },
                  },
                  '& .MuiTab-root.Mui-selected': { backgroundColor: SIDE.selected, color: SIDE.selectedText, fontWeight: 600, '&.Mui-focusVisible': { outlineColor: SIDE.selectedText } },
                }}
              >
                {subs.map((i) => {
                  const k = SECTION_KEYS[TABS[i]]
                  const label = k
                    ? <Box component="span" sx={{ flex: 1, display: 'flex', alignItems: 'center', gap: 1 }}><Box component="span" sx={{ flex: 1 }}>{TABS[i]}</Box><KeyCap k={k} lit={i === tab} /></Box>
                    : TABS[i]
                  return <Tab key={TABS[i]} value={i} icon={tabIcon(TAB_KEYS[i])} iconPosition="start" label={label} aria-keyshortcuts={k} disableRipple />
                })}
              </Tabs>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

export function Profile({ id, lk, canPhoto = false, onNotice, fresh = false, newHeader, newIdentity }: { id: Id; lk?: Lookups; canPhoto?: boolean; onNotice?: (msg: string) => void; fresh?: boolean; newHeader?: ReactNode; newIdentity?: ReactNode }) {
  const off = useFeaturesOff()
  const groups = useMemo(() => (fresh ? FRESH_GROUPS : GROUPS)
    .map((g) => ({ ...g, tabs: g.tabs.filter((i) => featureOn(off, SECTION_FEATURE[TABS[i]])) }))
    .filter((g) => g.tabs.length > 0), [fresh, off])
  const [tab, setTab] = useState(groups[0].tabs[0])
  const group = Math.max(0, groups.findIndex((g) => g.tabs.includes(tab)))
  const loaded = useQuery({
    queryKey: ['member', id],
    queryFn: () => getMember(id.branchCode, id.clientId),
    enabled: !fresh,
  })
  const m = fresh ? BLANK_MEMBER : loaded.data
  const { error, isLoading } = loaded

  // Another screen (the KYC review list) may have asked for this member to open on a particular section.
  useEffect(() => {
    const want = takePendingSection(id)
    if (want !== null && groups.some((g) => g.tabs.includes(want))) setTab(want)
  }, [id, groups])

  // I, A and O open Member info, Accounts and Other (their first section); C, S, T, L, R, B and P open an Accounts section directly. Like H and M, they do nothing while typing or with a dialog or menu open.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const g = groupForKey(e, groups)
      const s = g < 0 ? sectionForKey(e, groups) : -1
      if (g < 0 && s < 0) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return
      e.preventDefault()
      setTab(g >= 0 ? groups[g].tabs[0] : s)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [groups])

  if (error) return <Alert severity="error" sx={{ m: 2 }}>{(error as Error).message}</Alert>
  if (isLoading || !m) {
    return (
      <Box sx={(t) => ({ p: 2.5, ...glass(t) })}>
        <Box sx={{ display: 'flex', gap: 2.5, mb: 3 }}>
          <Skeleton variant="circular" width={72} height={72} />
          <Box sx={{ flex: 1 }}><Skeleton width="50%" height={36} /><Skeleton width="30%" /></Box>
        </Box>
        <Skeleton variant="rounded" height={220} />
      </Box>
    )
  }
  const nav = <SideTabs groups={groups} tab={tab} onChange={setTab} />
  return (
    <Box sx={{
      flex: 1, minHeight: 0, mt: 0, display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '272px minmax(0, 1fr)' }, gridTemplateRows: { md: 'minmax(0, 1fr)' },
      overflowY: { xs: 'auto', md: 'visible' },
    }}>
      {fresh
        ? (
          <SideFrame label="New member">
            {newIdentity}
            <SideScroll>{nav}</SideScroll>
          </SideFrame>
        )
        : <ProfileHeader m={m} lk={lk} canPhoto={canPhoto} onNotice={onNotice} onReceivables={() => setTab(TABS.indexOf('Receivables'))}>{nav}</ProfileHeader>}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0, minWidth: 0 }}>
        {fresh ? newHeader : <ProfileStrip m={m} lk={lk} title={TABS[tab]} group={groups[group].label} />}
        {/* The balance cards belong to Accounts: they are shown there only, not on every section. */}
        {!fresh && groups[group].label === 'Accounts' && <StatTiles id={m.id} onOpen={setTab} />}
        <Box role="region" aria-label={TABS[tab]} sx={(t) => ({ flex: 1, minHeight: 0, overflow: 'auto', p: 1.5, ...glass(t), background: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.07)' : t.day.panel })}>
          <TabContent tab={tab} m={m} lk={lk} canImages={canPhoto} />
        </Box>
      </Box>
    </Box>
  )
}

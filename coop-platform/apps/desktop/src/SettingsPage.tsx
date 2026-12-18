import { alpha, Box, Button, ButtonBase, Divider, List, Typography, type Theme } from '@mui/material'
import { useMemo, useState, type ReactNode } from 'react'
import { CoinIcon } from './ui/moneyIcons'
import { FiBook, FiFilePlus, FiPackage, FiDatabase, FiImage, FiBookOpen, FiKey, FiLayers, FiMoon, FiPercent, FiChevronRight, FiClipboard, FiDownloadCloud, FiFileText, FiGitMerge, FiLock, FiMonitor, FiSearch, FiShield, FiSliders, FiToggleRight, FiUserCheck, FiUserPlus, FiUsers } from 'react-icons/fi'
import type { View } from './Dashboard'
import { appBackground, glass } from './glass'
import { tint, SURFACE_RADIUS } from './theme'
import { EASE as APPLE_EASE, ScreenTitle, SearchField } from './appleUi'
import { FoldButton, MenuRow } from './ui/SideMenu'
import { nameCase } from './ui/format'
import { useFoldedMenu } from './ui/foldedMenu'
import { useMe } from './session'
import { SchemaStatusNotice } from './SchemaStatusNotice'
import { can, featureAllows, screenFor, type Who } from './nav/screens'

/**
 * An item opens a screen (view, and tab where the screen has several); who may open it comes from the screen list, not from here. An item without a
 * view is not built yet. `who` is only used for an item without a screen in the list.
 */
interface Item { label: string; note: string; icon: ReactNode; color: string; view?: View; tab?: string; who: Who }

/** Who may open an item: its screen's rule from the screen list, else the item's own. */
const whoOf = (i: Item): Who => (i.view ? screenFor(i.view, i.tab)?.who : undefined) ?? i.who

/** Who may open it, in words, for the lock shown to those who may not. */
const WHO_WORDS: Partial<Record<Who, string>> = {
  admin: 'Administrators', superadmin: 'Superadmin', privacy: 'Data protection officers', anyone: 'Everyone', accountant: 'Accountants',
  documents: 'Accountants and document clerks', officer: 'Membership Officers', memberrecords: 'Member editors', settings: 'Administrators',
}
interface Category { id: string; label: string; note: string; icon: ReactNode; color: string; items: Item[] }

const LAST = 'coop.settings.category'

// Every administrator control lives here. An item without a view is not built yet.
const categories: Category[] = [
  // Grouped the way core banking and cooperative systems group their setup: the organization, who may do what, the products members hold, membership
  // rules, the books, compliance and records, the server itself, then help. Products used to be split between Accounting (Account Types) and Loans.
  {
    id: 'organization', note: 'The cooperative’s name, logo and departments', label: 'Organization', icon: <FiImage />, color: tint.indigo[0],
    items: [
      { label: 'Sign-in screen and branding', note: 'The cooperative’s logo, name and tagline shown on the sign-in screen', icon: <FiImage />, color: tint.indigo[0], view: 'branding', who: 'superadmin' },
      { label: 'Coop Information', note: 'The cooperative’s address, TIN and CDA Registration No., shown on the sign-in screen', icon: <FiFileText />, color: tint.indigo[0], view: 'coopinfo', who: 'superadmin' },
      { label: 'Departments', note: 'The cooperative’s units for the books: the main office now, and each branch later, with statements per unit and consolidated', icon: <FiLayers />, color: tint.indigo[0], view: 'departments', who: 'admin' },
      { label: 'Branches, calendar and preferences', note: 'Branch details, holidays and system preferences', icon: <FiShield />, color: tint.gray[0], who: 'admin' },
    ],
  },
  {
    id: 'people', note: 'Who may sign in, what each person may do, and requests for access', label: 'Users and Access', icon: <FiUsers />, color: tint.blue[0],
    items: [
      { label: 'Users', note: 'Temporary passwords, levels, permissions and who may do loans alone', icon: <FiUserCheck />, color: tint.blue[0], view: 'users', who: 'admin' },
      { label: 'Roles', note: 'The jobs, such as Teller or Loan officer: the settings and transaction types each one gives, ticked for a person in one go', icon: <FiUserCheck />, color: tint.blue[0], view: 'jobroles', who: 'admin' },
      { label: 'Access requests', note: 'Rights people asked for from where they found them missing, to approve or reject', icon: <FiUserCheck />, color: tint.blue[0], view: 'accessrequests', who: 'admin' },
      { label: 'Approval workflows', note: 'Extra approvals for purchases and stock adjustments, and the amounts they start at', icon: <FiGitMerge />, color: tint.orange[0], view: 'workflows', who: 'accountant' },
    ],
  },
  {
    id: 'products', note: 'The savings, deposit, share capital and loan products members hold', label: 'Products', icon: <FiLayers />, color: tint.teal[0],
    items: [
      { label: 'Savings and deposit products', note: 'Share capital types, then savings, time deposit and investment deposit plan types: interest rates, minimum and maximum balances, dormancy, the share capital a member must hold, and the chart accounts they post to', icon: <FiLayers />, color: tint.teal[0], view: 'accounttypes', tab: 'deposits', who: 'admin' },
      { label: 'Fund and payable products', note: 'Member funds (mutual benefit, hospitalization) and payables kept per member, and the chart accounts they post to', icon: <FiLayers />, color: tint.purple[0], view: 'accounttypes', tab: 'funds', who: 'admin' },
      { label: 'Receivable products', note: 'Receivables kept per member, such as cash advances, and the chart accounts they post to', icon: <FiLayers />, color: tint.orange[0], view: 'accounttypes', tab: 'receivables', who: 'admin' },
      { label: 'Loan products', note: 'Loan types, purposes, collateral types and the deposits that can be held for co-makers', icon: <FiSliders />, color: tint.green[0], view: 'loansetup', who: 'admin' },
      { label: 'Amortization methods', note: 'How each kind of loan schedule is worked out, and a calculator to try one', icon: <FiPercent />, color: tint.purple[0], view: 'amortization', who: 'admin' },
      { label: 'Account opening (SL Controls)', note: 'Which savings, fund and share capital accounts open by themselves when a member is registered or reactivated, per member type', icon: <FiToggleRight />, color: tint.teal[0], view: 'slcontrols', who: 'admin' },
      { label: 'Product roles', note: 'Which of your own account types the system posts to by itself, such as vouchers payable for loan proceeds and vouchers', icon: <FiToggleRight />, color: tint.orange[0], view: 'productroles', who: 'admin' },
    ],
  },
  {
    id: 'membership', note: 'Rules for new and returning members', label: 'Membership', icon: <FiUserPlus />, color: tint.blue[0],
    items: [
      { label: 'Member defaults', note: 'The department a new member is given, and the member types this cooperative registers', icon: <FiUserPlus />, color: tint.green[0], view: 'memberdefaults', who: 'admin' },
      { label: 'Membership policy', note: 'Whether a returning member must pay share capital again, and whether withdrawals need a complete KYC', icon: <FiUserPlus />, color: tint.blue[0], view: 'membershippolicy', who: 'admin' },
      { label: 'Savings dormancy', note: 'Savings accounts with no deposit or withdrawal for their type’s period, to mark dormant; and reactivating dormant ones', icon: <FiMoon />, color: tint.indigo[0], view: 'dormancy', who: 'admin' },
    ],
  },
  {
    // the teller window's own setup, apart from the books: the drawers people hold (and the accounts their cash, shortages and overages post to) and what they may pay out
    id: 'frontoffice', note: 'Cash drawers, tellers, limits and the business day', label: 'Front Office', icon: <CoinIcon />, color: tint.green[0],
    items: [
      { label: 'Cash and Tellers', note: 'The cash types, each cashier’s and teller’s drawer, the chart accounts they post to, and where cash shortages and overages go', icon: <FiLayers />, color: tint.green[0], view: 'accounttypes', tab: 'cash', who: 'admin' },
      { label: 'Teller Limits', note: 'How much a teller, head cashier and manager may pay out alone, and how much a supervisor may allow', icon: <FiSliders />, color: tint.green[0], view: 'tellerlimits', who: 'admin' },
    ],
  },
  {
    id: 'accounting', note: 'The books: opening balances, periods, banks and closing', label: 'Accounting', icon: <FiBookOpen />, color: tint.orange[0],
    items: [
      { label: 'Chart of Accounts', note: 'Add, rename, move and switch off ledger accounts', icon: <FiBookOpen />, color: tint.orange[0], view: 'accounts', who: 'accountant' },
      { label: 'Opening balances', note: 'The balances the cooperative starts with: ledger accounts and each member’s savings and share capital, typed or imported, approved and posted once', icon: <FiFilePlus />, color: tint.green[1], view: 'accounting', tab: 'Opening balances', who: 'accountant' },
      { label: 'Periods, banks and year-end close', note: 'Accounting periods, bank accounts, the trial balance, statements and closing the year', icon: <FiBookOpen />, color: tint.orange[1], view: 'accounting', who: 'accountant' },
    ],
  },
  {
    id: 'compliance', note: 'Audit trails, data privacy, the CIC and documents', label: 'Compliance and Audit', icon: <FiShield />, color: tint.purple[0],
    items: [
      { label: 'Audit Log', note: 'Every change made in the system, who made it and why', icon: <FiClipboard />, color: tint.gray[1], view: 'audit', who: 'admin' },
      { label: 'Data privacy', note: 'Requests about people’s data, incidents, sharing, assessments, notices, retention and the export log', icon: <FiShield />, color: tint.purple[0], view: 'privacy', who: 'privacy' },
      { label: 'CIC settings', note: 'The provider code and public key the CIC gave the cooperative, which every submission uses', icon: <FiKey />, color: tint.purple[0], view: 'cicsettings', who: 'admin' },
      { label: 'Documents', note: 'Scanned IDs, contracts and deeds kept for members, assets and other records, and who may read them', icon: <FiFileText />, color: tint.indigo[0], view: 'documents', who: 'documents' },
    ],
  },
  {
    id: 'policies', note: 'The ledger accounts, account types, fees, limits and switches the application follows; money changes need a second administrator', label: 'Policies', icon: <FiSliders />, color: tint.green[1],
    items: [
      { label: 'Policies', note: 'The ledger accounts, account types, fees, limits and switches the application follows; money changes need a second administrator', icon: <FiSliders />, color: tint.green[1], view: 'policies', who: 'admin' },
    ],
  },
  {
    id: 'system', note: 'The server, its database, features and backups', label: 'System', icon: <FiMonitor />, color: tint.gray[0],
    items: [
      { label: 'Features', note: 'Which areas this cooperative uses: savings, time deposits, loans, the store and the rest; a super administrator switches them', icon: <FiToggleRight />, color: tint.indigo[0], view: 'features', who: 'admin' },
      { label: 'Database connection', note: 'Which database this server works on, the saved connections and where each one is', icon: <FiDatabase />, color: tint.teal[0], view: 'connections', who: 'superadmin' },
      { label: 'Starter setup', note: 'Load the standard lists a new database needs: account statuses, terms, payment modes, genders and the rest', icon: <FiPackage />, color: tint.indigo[0], view: 'startersetup', who: 'admin' },
      { label: 'Error log', note: 'Unexpected failures with their technical cause and what to do, found by the reference a person quotes', icon: <FiClipboard />, color: tint.red[0], view: 'errors', who: 'admin' },
      { label: 'Backup', note: 'Back up the application’s data and see past backups', icon: <FiDownloadCloud />, color: tint.teal[1], view: 'backup', who: 'admin' },
    ],
  },
  {
    id: 'documentation', note: 'Shortcuts, rules and where things are done', label: 'Help', icon: <FiBook />, color: tint.indigo[0],
    items: [
      { label: 'Documentation', note: 'Keyboard shortcuts, the rules the system follows, where to do things, and the design notes', icon: <FiBook />, color: tint.indigo[0], view: 'documentation', who: 'anyone' },
    ],
  },
]

const stored = () => { try { return sessionStorage.getItem(LAST) } catch { return null } }

/**
 * The icon of a group or item. Classic: a soft square of its colour with the icon in that colour ({@code solid}: filled, the icon in white, for the
 * category's own large tile). Minimal: the icon alone in the secondary text colour.
 */
function Badge({ color, size, solid = false, children }: { color: string; size: number; solid?: boolean; children: ReactNode }) {
  return (
    <Box aria-hidden sx={(t) => (t.minimal
      ? { width: size, height: size, flexShrink: 0, color: 'text.secondary', display: 'grid', placeItems: 'center', fontSize: size * 0.55 }
      : {
          width: size, height: size, flexShrink: 0, borderRadius: `${Math.round(size * 0.27)}px`, display: 'grid', placeItems: 'center', fontSize: size * (solid ? 0.5 : 0.48),
          color: solid ? 'common.white' : color, bgcolor: solid ? color : alpha(color, t.palette.mode === 'dark' ? 0.24 : 0.13),
          boxShadow: solid ? `0 8px 18px -8px ${alpha(color, 0.6)}` : `inset 0 0 0 0.5px ${alpha(color, 0.25)}`,
        })}>{children}</Box>
  )
}

/** One setting as a full-width row: its icon, name and what it is for, and a chevron; or, when the person may not open it, who may. */
function ItemRow({ item, allowed, onOpen, where }: { item: Item; allowed: boolean; onOpen: (v: View, tab?: string) => void; where?: string }) {
  const enabled = !!item.view && allowed
  return (
    <ButtonBase
      disabled={!enabled} onClick={() => item.view && onOpen(item.view, item.tab)}
      aria-label={enabled ? item.label : item.view ? `${item.label} (not allowed for your role)` : `${item.label} (coming soon)`}
      sx={(t: Theme) => ({
        display: 'flex', alignItems: 'center', gap: 2, textAlign: 'left', px: 2, py: 1.75, borderRadius: `${SURFACE_RADIUS}px`, width: '100%',
        bgcolor: 'background.paper', border: 1, borderColor: 'divider', transition: 'border-color 160ms, box-shadow 160ms, transform 160ms',
        '&:hover': { borderColor: alpha(t.palette.primary.main, 0.45), boxShadow: `0 6px 16px -10px ${alpha(t.palette.primary.main, 0.6)}`, transform: 'translateY(-1px)' },
        '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 2 },
        '&.Mui-disabled': { bgcolor: 'transparent' },
        '@media (prefers-reduced-motion: reduce)': { '&:hover': { transform: 'none' } },
      })}
    >
      <Badge color={item.color} size={44}>{item.icon}</Badge>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="subtitle2" component="span" sx={{ display: 'block' }}>{item.label}</Typography>
        <Typography variant="body2" component="span" color="text.secondary" sx={{ display: 'block' }}>{item.note}</Typography>
        {where && <Typography variant="caption" component="span" color="text.secondary" sx={{ display: 'block' }}>In {where}</Typography>}
      </Box>
      {enabled ? (
        <Box aria-hidden sx={(t) => ({ flex: '0 0 auto', width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', color: 'primary.main',
          bgcolor: alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.2 : 0.1) })}><FiChevronRight /></Box>
      ) : (
        <Typography variant="body2" color="text.secondary" component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
          {item.view ? <><FiLock size={12} />{WHO_WORDS[whoOf(item)] ?? 'Not your role'}</> : 'Coming soon'}
        </Typography>
      )}
    </ButtonBase>
  )
}

/**
 * The home of the administrator controls (after pics/design/settings_dashboard): a side menu with the person, a search and the categories (folds to
 * icons with \, as on Reports and Policies); on the right a trail, the category's header with its large tile, and its settings as full-width rows.
 * A search lists the matching settings of every category.
 */
export default function SettingsPage({ onOpen }: { onOpen: (v: View, tab?: string) => void }) {
  const me = useMe()
  // Who may open a screen is decided once, in the screen list (nav/screens.tsx), which the side menu, the tiles and the search also read.
  const allowed = (i: Item) => !!i.view && can(me, whoOf(i)) && featureAllows(me, { view: i.view, tab: i.tab })
  const [pick, setPick] = useState(() => { const s = stored(); return s && categories.some((c) => c.id === s) ? s : categories[0].id })
  const [q, setQ] = useState('')
  const [folded, toggleFold] = useFoldedMenu('settings.menu.folded')
  const query = q.trim().toLowerCase()
  const category = categories.find((c) => c.id === pick) ?? categories[0]
  const hits = useMemo(() => (!query ? [] : categories.flatMap((c) => c.items
    .filter((i) => `${i.label} ${i.note} ${c.label}`.toLowerCase().includes(query)).map((i) => ({ i, c })))), [query])
  const choose = (id: string) => { setPick(id); setQ(''); try { sessionStorage.setItem(LAST, id) } catch { /* storage unavailable */ } }
  const initials = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || me.username.slice(0, 1).toUpperCase()
  const role = can(me, 'superadmin') ? 'Super administrator' : me.admin ? 'Administrator' : 'Accountant'

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1280, mx: 'auto', display: 'grid', gridTemplateColumns: { xs: '1fr', md: `${folded ? 56 : 264}px minmax(0, 1fr)` }, gap: 2, alignItems: 'start',
        transition: `grid-template-columns 220ms ${APPLE_EASE}`, '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
        <Box component="nav" aria-label="Settings categories"
          sx={(t) => ({ ...glass(t), p: 1, position: { md: 'sticky' }, top: { md: 16 }, maxHeight: { md: 'calc(100dvh - 44px - 32px)' }, overflowY: 'auto', overflowX: 'hidden' })}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, p: folded ? 0.5 : 1, mb: 0.5, flexDirection: folded ? 'column' : 'row' }}>
            <Box aria-hidden sx={(t) => ({ flex: '0 0 auto', width: folded ? 32 : 40, height: folded ? 32 : 40, borderRadius: '50%', display: 'grid', placeItems: 'center',
              typography: 'subtitle2', color: 'common.white', bgcolor: t.palette.primary.main })}>{initials}</Box>
            {!folded && (
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="subtitle2" component="p" noWrap>{nameCase(me.name)}</Typography>
                <Typography variant="body2" noWrap color="text.secondary">{role}</Typography>
              </Box>
            )}
            <FoldButton folded={folded} onToggle={toggleFold} what="settings categories" />
          </Box>
          {!folded && <Box sx={{ px: 0.5, mb: 1, '& .MuiTextField-root': { width: '100%' } }}><SearchField value={q} onChange={setQ} placeholder="Search settings" /></Box>}
          {folded && <Divider sx={{ my: 0.75 }} />}
          <List dense disablePadding aria-label="Categories">
            {categories.map((c) => (
              <MenuRow key={c.id} folded={folded} label={c.label} icon={c.icon} selected={!query && pick === c.id} onClick={() => choose(c.id)} />
            ))}
          </List>
        </Box>

        <Box sx={{ minWidth: 0, display: 'grid', gap: 2 }}>
          <Box component="nav" aria-label="Where you are" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: 'text.secondary', px: 0.5 }}>
            <Typography variant="body2" component="span">Settings</Typography>
            <FiChevronRight aria-hidden />
            <Typography variant="body2" component="span" color="text.primary" sx={{ fontWeight: 600 }} aria-current="page">{query ? 'Search' : category.label}</Typography>
          </Box>
          {me.admin && <SchemaStatusNotice canApply={can(me, 'superadmin')} />}
          <Box sx={(t) => ({ ...glass(t), p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' })}>
            {query ? <Badge color={tint.gray[0]} size={56} solid><FiSearch /></Badge> : <Badge color={category.color} size={56} solid>{category.icon}</Badge>}
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <ScreenTitle title={query ? 'Search' : category.label}>
                Every administrator control is in Settings, by category. Pick a category on the left, or search across all of them; a setting you may not open
                says who may. Press \ to fold the category list.
              </ScreenTitle>
              <Typography variant="body2" color="text.secondary">
                {query ? `${hits.length} ${hits.length === 1 ? 'setting matches' : 'settings match'} “${q.trim()}”` : category.note}
              </Typography>
            </Box>
          </Box>
          {query && hits.length === 0 && (
            <Box role="status" sx={(t) => ({ ...glass(t), py: 4, textAlign: 'center' })}>
              <Typography variant="subtitle2" component="p">Nothing matches</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Try other words, or pick a category.</Typography>
              <Button onClick={() => setQ('')}>Clear the search</Button>
            </Box>
          )}
          <Box component="section" aria-label={query ? 'Search results' : category.label} sx={{ display: 'grid', gap: 1.25 }}>
            {query
              ? hits.map(({ i, c }) => <ItemRow key={`${c.id}-${i.label}`} item={i} allowed={allowed(i)} onOpen={onOpen} where={c.label} />)
              : category.items.map((i) => <ItemRow key={i.label} item={i} allowed={allowed(i)} onOpen={onOpen} />)}
          </Box>
        </Box>
      </Box>
    </Box>
  )
}

import { Box, Button, ButtonBase, IconButton, Skeleton, Tooltip, Typography, alpha } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { FiArrowRight, FiChevronDown, FiChevronRight, FiEdit2 } from 'react-icons/fi'
import {
  TbBell, TbBolt, TbBuildingBank, TbBuildingStore, TbCalculator, TbCalendarEvent, TbChartBar, TbChartDonut, TbChartPie, TbClipboardList, TbClock, TbFileDescription, TbFileText, TbLayoutGridFilled, TbMoonStars,
  TbPackages, TbSend, TbSettings, TbShieldCheck, TbShieldCheckFilled, TbShoppingCart, TbSunFilled, TbTag, TbTrendingUp, TbUserCheck, TbUsersGroup,
} from 'react-icons/tb'
import { getInbox, getTdMaturityCount } from './api'
import type { InboxItem } from './api/inbox'
import { inboxFamily } from './inboxKinds'
import { appBackground, glass } from './glass'
import HomeScene from './HomeScene'
import { DOMAINS, visibleScreens, type Screen } from './nav/screens'
import QuickAccessDialog from './QuickAccessDialog'
import { useQuickAccess } from './ui/quickAccess'
import { useMe } from './session'
import { MODERN_RADIUS, SURFACE_RADIUS, tileFill, tint, TYPE, type Tint } from './theme'
import { nameCase } from './ui/format'
import { roleTitles } from './ui/roleTitles'
import { REDUCED_MOTION } from './motion'

export type View = 'home' | 'accessrequests' | 'jobroles' | 'productroles' | 'members' | 'accounts' | 'cdacodes' | 'accounting' | 'backoffice' | 'approvals' | 'users' | 'audit' | 'loansetup' | 'amortization' | 'settings' | 'frontoffice' | 'loanapp' | 'loans' | 'holdreleases' | 'charges' | 'procurement' | 'inventory' | 'pos' | 'assets' | 'reports' | 'documents' | 'workflows' | 'membershippolicy' | 'tellerlimits' | 'policies' | 'documentation' | 'branding' | 'coopinfo' | 'connections' | 'backup' | 'privacy' | 'cic' | 'dividends' | 'kycreview' | 'accounttypes' | 'dormancy' | 'businessday' | 'slcontrols' | 'errors' | 'startersetup'  | 'departments' | 'memberdefaults' | 'features' | 'cicsettings'

const EASE = 'cubic-bezier(.2,.8,.2,1)'

/** Only the first view after the window opens fades in, all together and briefly; coming back home shows the page straight away. */
let shownOnce = false
const boardIn = {
  animation: `boardIn 180ms ${EASE} both`,
  '@keyframes boardIn': { from: { opacity: 0 }, to: { opacity: 1 } },
  ...REDUCED_MOTION,
}

/**
 * The home page (after `pics/design/main.png`): the time, date and greeting over faint flowing lines, then Quick Access beside Notifications, then Applications.
 * Which screens appear still comes from the registry (nav/screens.tsx); this only gives each its order, colour and picture here. A screen not listed comes last, in its area's colour.
 */
const HOME_LOOK: Record<string, { color: Tint; icon: ReactNode }> = {
  members: { color: 'orange', icon: <TbUsersGroup /> },
  kycreview: { color: 'purple', icon: <TbUserCheck /> },
  businessday: { color: 'green', icon: <TbCalendarEvent /> },
  loans: { color: 'blue', icon: <TbBuildingBank /> },
  frontoffice: { color: 'teal', icon: <TbBuildingStore /> },
  accounting: { color: 'blue', icon: <TbCalculator /> },
  'acc-dividends': { color: 'indigo', icon: <TbChartPie /> },
  assets: { color: 'purple', icon: <TbTrendingUp /> },
  procurement: { color: 'green', icon: <TbShoppingCart /> },
  pos: { color: 'blue', icon: <TbTag /> },
  reports: { color: 'purple', icon: <TbChartBar /> },
  cic: { color: 'teal', icon: <TbSend /> },
  privacy: { color: 'teal', icon: <TbShieldCheck /> },
  settings: { color: 'purple', icon: <TbSettings /> },
  backoffice: { color: 'blue', icon: <TbFileText /> },
  accounts: { color: 'purple', icon: <TbChartDonut /> },
  inventory: { color: 'green', icon: <TbPackages /> },
  documents: { color: 'orange', icon: <TbFileDescription /> },
  audit: { color: 'indigo', icon: <TbClipboardList /> },
}
const ORDER = Object.keys(HOME_LOOK)
const place = (s: Screen) => (s.id in HOME_LOOK ? ORDER.indexOf(s.id) : ORDER.length)
const lookOf = (s: Screen) => HOME_LOOK[s.id] ?? { color: DOMAINS[s.domain].color, icon: s.icon }

type Kind = 'Operations' | 'Reports' | 'Admin'
const KINDS: Kind[] = ['Operations', 'Reports', 'Admin']
const kindOf = (s: Screen): Kind => (s.domain === 'reports' ? 'Reports' : s.domain === 'compliance' || s.domain === 'admin' ? 'Admin' : 'Operations')

/** The page fits the window at its opening height (720) without scrolling, so its heights and gaps are kept tight. */
const QUICK_H = 78
const GAP = 12
const focusRing = { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '2px' }
const fillOf = (c: string) => `linear-gradient(150deg, color-mix(in srgb, ${c} 86%, white) 0%, ${c} 100%)`
const still = { '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover': { transform: 'none' }, '&:active': { transform: 'none' } } }

/** A Quick Access tile: filled with its colour (Minimal: paper, only the icon coloured), its icon over its name, and a count, when there is one, at the top right. */
function QuickTile({ screen, onOpen, badge }: { screen: Screen; onOpen: () => void; badge?: number }) {
  const { color, icon } = lookOf(screen)
  const c = tileFill[color]
  return (
    <ButtonBase
      onClick={onOpen} aria-label={badge ? `${screen.label}, ${badge} waiting` : screen.label} title={screen.note}
      sx={(t) => ({
        position: 'relative', height: QUICK_H, px: 1, borderRadius: `${MODERN_RADIUS}px`, display: 'flex', flexDirection: 'column', gap: 0.5,
        transition: `transform 200ms ${EASE}, box-shadow 200ms ${EASE}, filter 200ms ${EASE}, background-color 160ms ${EASE}`,
        ...(t.minimal
          ? { color: 'text.primary', bgcolor: 'background.paper', border: 1, borderColor: 'divider', '&:hover': { bgcolor: alpha(c, 0.06), borderColor: alpha(c, 0.35) } }
          : {
              color: 'common.white', background: fillOf(c), boxShadow: `inset 0 1px 0 ${alpha(t.palette.common.white, 0.2)}, 0 4px 12px ${alpha(c, 0.3)}`,
              '&:hover': { filter: 'brightness(1.08)', transform: 'translateY(-2px)' },
            }),
        '&:active': { transform: 'scale(0.97)', transitionDuration: '90ms' },
        '&.Mui-focusVisible': focusRing,
        ...still,
      })}
    >
      <Box aria-hidden sx={(t) => ({ fontSize: 34, lineHeight: 0, color: t.minimal ? (t.palette.mode === 'dark' ? tint[color][1] : c) : undefined })}>{icon}</Box>
      <Typography variant="subtitle2" component="span" sx={{ lineHeight: 1.2, textAlign: 'center' }}>{screen.label}</Typography>
      {!!badge && (
        <Box aria-hidden sx={{ position: 'absolute', top: 8, right: 8, minWidth: 20, height: 20, px: 0.75, borderRadius: '10px', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 600, bgcolor: 'error.main', color: 'error.contrastText' }}>{badge}</Box>
      )}
    </ButtonBase>
  )
}

/** An Applications tile: a wash of its colour, the icon on a filled square, the name, and an arrow. */
function AppTile({ screen, onOpen }: { screen: Screen; onOpen: () => void }) {
  const { color, icon } = lookOf(screen)
  const c = tileFill[color]
  return (
    <ButtonBase
      onClick={onOpen} aria-label={screen.label} title={screen.note}
      sx={(t) => {
        const dark = t.palette.mode === 'dark'
        const wash = (a: number) => `linear-gradient(110deg, ${alpha(c, a)}, ${alpha(c, a * 0.45)})`
        return {
          minHeight: 54, p: 0.75, gap: 1.25, justifyContent: 'flex-start', textAlign: 'left', borderRadius: `${MODERN_RADIUS}px`, border: 1, borderColor: t.minimal ? 'divider' : alpha(c, dark ? 0.45 : 0.2),
          background: t.minimal ? t.palette.background.paper : wash(dark ? 0.5 : 0.14),
          transition: `transform 160ms ${EASE}, border-color 160ms ${EASE}, background-color 160ms ${EASE}`,
          '&:hover': { borderColor: alpha(dark ? tint[color][1] : c, 0.6), transform: 'translateY(-1px)' },
          '&:active': { transform: 'scale(0.98)', transitionDuration: '90ms' },
          '&.Mui-focusVisible': focusRing,
          ...still,
        }
      }}
    >
      <Box aria-hidden sx={(t) => ({
        width: 40, height: 40, flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 26, borderRadius: `${SURFACE_RADIUS}px`,
        ...(t.minimal ? { color: t.palette.mode === 'dark' ? tint[color][1] : c } : { color: 'common.white', background: fillOf(c) }),
      })}>{icon}</Box>
      <Typography variant="subtitle2" component="span" sx={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>{screen.label}</Typography>
      <Box aria-hidden sx={{ width: 22, height: 22, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 15, bgcolor: 'action.selected' }}><FiChevronRight /></Box>
    </ButtonBase>
  )
}

/** One panel of the page: an icon and a heading, what goes at its right, then its content. */
function Panel({ title, name = title, icon, note, action, busy, children }: { title: string; name?: string; icon: ReactNode; note?: string; action?: ReactNode; busy?: boolean; children: ReactNode }) {
  return (
    <Box component="section" aria-label={name} aria-busy={busy} sx={(t) => ({ ...glass(t), p: 2, minWidth: 0 })}>
      <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.25, mb: 1.25, minHeight: 32 }}>
        <Box aria-hidden sx={{ display: 'flex', fontSize: 22, color: 'primary.main' }}>{icon}</Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h5" component="h2">{title}</Typography>
          {note && <Typography variant="body2" color="text.secondary">{note}</Typography>}
        </Box>
        {action}
      </Box>
      {children}
    </Box>
  )
}

const when = (at: string | null) => (at ? new Date(at.replace(' ', 'T')).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '')

/** Notifications is as high as two rows of Quick Access tiles whatever it shows, so nothing on the page moves when its answer comes or changes. */
const TALL = 2 * QUICK_H + GAP
const SHOWN = 4
const ROW_GAP = 4

/** A message in place of the items, under a bell. */
function NothingShown({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ height: TALL, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.5, textAlign: 'center', color: 'text.secondary' }}>
      <Box aria-hidden sx={{ fontSize: 36, lineHeight: 0 }}><TbBell strokeWidth={1.4} /></Box>
      <Typography color="text.secondary">{children}</Typography>
    </Box>
  )
}

/** One waiting item as a thin row: a bar and a light wash in its area's colour; the title and when on the first line, the area and what it is on the second. */
function WaitingRow({ item, onOpen }: { item: InboxItem; onOpen: () => void }) {
  const fam = inboxFamily(item.kind)
  const dated = when(item.at)
  return (
    <ButtonBase
      onClick={onOpen} title={[item.summary, item.by && `From ${item.by}`, dated].filter(Boolean).join(' · ')}
      aria-label={`${fam.area}: ${item.label}. ${item.summary}${item.by ? `. From ${item.by}` : ''}${dated ? `, ${dated}` : ''}`}
      sx={(t) => {
        const c = t.palette.mode === 'dark' ? tint[fam.color][1] : tileFill[fam.color]
        return {
          position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', width: '100%', height: '100%', minWidth: 0,
          textAlign: 'left', pl: 1.5, pr: 1, borderRadius: `${SURFACE_RADIUS - 2}px`, overflow: 'hidden',
          bgcolor: alpha(c, t.palette.mode === 'dark' ? 0.2 : 0.1), border: 1, borderColor: alpha(c, 0.22),
          transition: `background-color 160ms ${EASE}, transform 160ms ${EASE}`,
          '&::before': { content: '""', position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, bgcolor: c },
          '&:hover': { bgcolor: alpha(c, t.palette.mode === 'dark' ? 0.3 : 0.17), transform: 'translateX(2px)' },
          '&.Mui-focusVisible': focusRing,
          '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover': { transform: 'none' } },
        }
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" component="span" sx={{ flex: 1, minWidth: 0, lineHeight: 1.25 }} noWrap>{item.label}</Typography>
        {dated && <Typography variant="caption" component="span" color="text.secondary" sx={{ lineHeight: 1.25, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{dated}</Typography>}
      </Box>
      <Typography variant="body2" component="span" color="text.secondary" sx={{ lineHeight: 1.25 }} noWrap>
        <Box component="span" sx={(t) => ({ fontWeight: 600, color: t.palette.mode === 'dark' ? tint[fam.color][1] : tileFill[fam.color] })}>{fam.area}</Box>
        {' · '}{item.summary}
      </Typography>
    </ButtonBase>
  )
}

/**
 * What is waiting on this person: the first four items as thin colour-coded rows, each one a link to the screen that decides it. It is drawn from the first frame at its full
 * size (placeholder rows while the inbox is asked).
 */
function Notifications({ onOpen }: { onOpen: (v: View, tab?: string) => void }) {
  const { data, error } = useQuery({ queryKey: ['inbox'], queryFn: getInbox, refetchInterval: 30_000, retry: false })
  const loading = !data && !error
  const items = data ? data.items.slice(0, SHOWN) : []
  const more = data ? data.total - items.length : 0
  const rows = { display: 'grid', gap: `${ROW_GAP}px`, height: TALL, gridTemplateRows: `repeat(${SHOWN}, minmax(0, 1fr))` }
  return (
    <Panel
      title={`Notifications${data?.total ? ` (${data.total})` : ''}`} name="Notifications" icon={<TbClock />} busy={loading}
      action={<Button size="small" endIcon={<FiArrowRight />} aria-label={`View all notifications${more > 0 ? ` (${more} more)` : ''}`} onClick={() => onOpen('approvals')}>{more > 0 ? `View all (${more} more)` : 'View all'}</Button>}
    >
      {loading && (
        <Box sx={rows} aria-label="Checking what is waiting">
          {Array.from({ length: SHOWN }, (_, n) => <Skeleton key={n} variant="rounded" sx={{ height: '100%', borderRadius: `${SURFACE_RADIUS - 2}px` }} />)}
        </Box>
      )}
      {/* a failed check is said as such, never shown as an empty list */}
      {!data && error && <NothingShown>Couldn&apos;t check what is waiting for you. It is tried again in a moment.</NothingShown>}
      {data && items.length === 0 && <NothingShown>Nothing is waiting for you.</NothingShown>}
      {items.length > 0 && (
        <Box sx={rows}>
          {items.map((i, n) => <WaitingRow key={`${i.kind}-${n}`} item={i} onOpen={() => onOpen(i.view as View, i.tab ?? undefined)} />)}
        </Box>
      )}
    </Panel>
  )
}

/** Every other screen with a tile, narrowed by kind of work. The choices are radios, so "Reports" the filter is never mistaken for the Reports tile. */
function Applications({ screens, onOpen }: { screens: Screen[]; onOpen: (v: View, tab?: string) => void }) {
  const [kind, setKind] = useState<Kind | 'All'>('All')
  const kinds = KINDS.filter((k) => screens.some((s) => kindOf(s) === k))
  // a kind the person no longer has (their rights changed while here) shows everything
  const chosen = kind !== 'All' && kinds.includes(kind) ? kind : 'All'
  return (
    <Panel
      title="Applications" icon={<TbLayoutGridFilled />} note="Access all cooperative services and tools"
      action={kinds.length > 1 && (
        <Box role="radiogroup" aria-label="Show applications" sx={{ display: 'flex', border: 1, borderColor: 'divider', borderRadius: '16px' }}>
          {(['All', ...kinds] as const).map((k) => (
            <ButtonBase key={k} role="radio" aria-checked={chosen === k} onClick={() => setKind(k)}
              sx={{
                height: 30, px: 2, borderRadius: '15px', typography: 'body1', fontWeight: 500, transition: `background-color 160ms ${EASE}`,
                ...(chosen === k ? { bgcolor: 'primary.main', color: 'primary.contrastText' } : { '&:hover': { bgcolor: 'action.hover' } }),
              }}
            >{k}</ButtonBase>
          ))}
        </Box>
      )}
    >
      <Box sx={{ display: 'grid', gap: `${GAP}px`, gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
        {screens.filter((s) => chosen === 'All' || kindOf(s) === chosen).map((s) => <AppTile key={s.id} screen={s} onOpen={() => onOpen(s.view, s.tab)} />)}
      </Box>
    </Panel>
  )
}

/** How many roles show before the rest fold behind the expand button. */
const ROLES_SHOWN = 2

/**
 * The signed-in person's roles in words, in the pill at the top right. Up to two show; more fold behind a chevron that opens the full list (and closes it again), so a person with
 * many roles keeps a short line.
 */
function Roles({ titles }: { titles: string[] }) {
  const [open, setOpen] = useState(false)
  const hidden = titles.length - ROLES_SHOWN
  const shown = open || hidden <= 0 ? titles : titles.slice(0, ROLES_SHOWN)
  const action = open ? 'Show fewer roles' : `Show all ${titles.length} roles`
  return (
    <Box sx={(t) => ({ ...glass(t), display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, minHeight: 40, px: 1.75, py: 0.5, borderRadius: '20px' })}>
      <Box aria-hidden sx={{ display: 'flex', fontSize: 20, color: 'success.main' }}><TbShieldCheckFilled /></Box>
      <Typography id="dashboard-roles" variant="body1" component="p" sx={{ lineHeight: 1.35, overflowWrap: 'anywhere' }}>
        {shown.join(' · ')}{!open && hidden > 0 && ` +${hidden}`}
      </Typography>
      {hidden > 0 && (
        <Tooltip title={action}>
          <IconButton size="small" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="dashboard-roles" aria-label={action}>
            <FiChevronDown style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 160ms' }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  )
}

export default function Dashboard({ onOpen, onMenu }: { onOpen: (v: View, tab?: string) => void; onMenu: () => void }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 20_000)
    return () => clearInterval(tick)
  }, [])
  const hour = now.getHours()
  const day = hour >= 5 && hour < 18
  const me = useMe()
  const { data: tdCount } = useQuery({ queryKey: ['td-maturity-count'], queryFn: getTdMaturityCount, refetchInterval: 60_000, retry: false })
  // What waits is the Notifications panel, so its tile is not repeated
  const tiles = visibleScreens(me).filter((s) => s.tile && s.id !== 'waiting').sort((a, b) => place(a) - place(b))
  // A tile not on Quick Access is under Applications, so none is ever lost.
  const { screens: quick } = useQuickAccess(me)
  const apps = tiles.filter((s) => !quick.includes(s))
  const [choosing, setChoosing] = useState(false)
  const [clock, half] = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).split(/\s+/)
  const [fadeIn] = useState(() => !shownOnce)
  useEffect(() => { shownOnce = true }, [])

  return (
    <Box component="main" sx={(t) => ({ position: 'relative', height: 'calc(100dvh - 44px)', overflowY: 'auto', overflowX: 'hidden', px: { xs: 2, md: 4 }, py: 1.5, background: appBackground(t) })}>
      <HomeScene />
      {choosing && <QuickAccessDialog onClose={() => setChoosing(false)} />}
      <Box sx={{ position: 'relative', maxWidth: 1320, mx: 'auto', display: 'grid', gap: 1.5, ...(fadeIn ? boardIn : {}) }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 4, rowGap: 1 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: TYPE.clock, fontWeight: 500, lineHeight: 1.05, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' }}>
              {clock}{half && <Box component="span" sx={{ fontSize: TYPE.title2, ml: 1 }}>{half}</Box>}
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: TYPE.title3, lineHeight: 1.3 }}>
              {now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mt: 0.5 }}>
              <Box aria-hidden sx={(t) => ({ fontSize: 34, lineHeight: 0, color: day ? tint.orange[t.palette.mode === 'dark' ? 1 : 0] : tint.indigo[t.palette.mode === 'dark' ? 1 : 0] })}>{day ? <TbSunFilled /> : <TbMoonStars />}</Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="h4" component="h1" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                  Good {hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, {nameCase(me.name)}!
                </Typography>
                <Typography variant="subtitle1" component="p" color="text.secondary" sx={{ fontWeight: 400 }}>Your Cooperative Management System</Typography>
              </Box>
            </Box>
          </Box>
          <Roles titles={roleTitles(me.roles)} />
        </Box>

        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1.47fr) minmax(0, 1fr)' } }}>
          <Panel title="Quick Access" icon={<TbBolt />} action={<>
            <Tooltip title="Choose what is here"><IconButton size="small" aria-label="Choose the screens on Quick Access" onClick={() => setChoosing(true)}><FiEdit2 /></IconButton></Tooltip>
            <Button size="small" endIcon={<FiArrowRight />} aria-label="View all screens" onClick={onMenu}>View all</Button>
          </>}>
            {quick.length === 0 && <Typography color="text.secondary">Nothing here yet. Press the pencil to choose the screens you use most.</Typography>}
            <Box sx={{ display: 'grid', gap: `${GAP}px`, gridTemplateColumns: { xs: 'repeat(auto-fill, minmax(130px, 1fr))', md: 'repeat(4, minmax(0, 1fr))' } }}>
              {quick.map((s) => <QuickTile key={s.id} screen={s} onOpen={() => onOpen(s.view, s.tab)} badge={s.view === 'frontoffice' ? tdCount?.[0] : undefined} />)}
            </Box>
          </Panel>
          <Notifications onOpen={onOpen} />
        </Box>

        {apps.length > 0 && <Applications screens={apps} onOpen={onOpen} />}
      </Box>
    </Box>
  )
}

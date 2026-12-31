import { flatIcon, titleBar } from './titleBar'
import { Avatar, Badge, Box, ButtonBase, Divider, IconButton, Popover, Tooltip, Typography } from '@mui/material'
import { useEffect, useState } from 'react'
import { FiChevronDown, FiChevronRight, FiHome, FiLogOut } from 'react-icons/fi'
import { VscChromeClose, VscChromeMaximize, VscChromeMinimize, VscChromeRestore } from 'react-icons/vsc'
import type { Id } from './clients'
import type { View } from './Dashboard'
import GlobalSearch from './GlobalSearch'
import QuickAccessDialog from './QuickAccessDialog'
import { signOut } from './api'
import { useInboxCount } from './nav/SideNav'
import { BusinessDayChip } from './BusinessDayChip'
import { useMe } from './session'
import { tileFill, RADIUS } from './theme'
import { ToolbarSlotTarget, useHasMenu } from './toolbarSlot'
import { Appearance } from './ui/Appearance'
import { nameCase } from './ui/format'
import { roleTitles } from './ui/roleTitles'
import { useBranding } from './BrandBlock'

// Empty areas of the bar drag the window; interactive children are left out so they stay clickable.
const drag = { 'data-tauri-drag-region': '' }

// Toolbar icons are flat and square-cornered, like a code editor's title bar.
const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window


export function Logo() {
  // The dashboard's bento motif: four rounded squares in the module colours.
  const q = [tileFill.orange, tileFill.teal, tileFill.indigo, tileFill.green]
  return (
    <Box component="svg" viewBox="0 0 20 20" role="img" aria-label="Coop Platform" sx={{ width: 20, height: 20, flexShrink: 0, pointerEvents: 'none' }}>
      {q.map((c, i) => <rect key={c} x={i % 2 ? 11 : 1} y={i > 1 ? 11 : 1} width="8" height="8" rx="2.4" fill={c} />)}
    </Box>
  )
}

/** The time; today's date is in its tooltip, because the date beside it is the business day's. */
function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <Tooltip title={now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}>
      <Typography variant="body2" component="time" dateTime={now.toISOString()} {...drag} sx={{ display: { xs: 'none', lg: 'block' }, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flexShrink: 0 }}>
        {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </Typography>
    </Tooltip>
  )
}

/** Minimise / maximise / close, in the Windows style. Only shown inside the Tauri window. */
export function WindowControls() {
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

  if (!inTauri) return null
  return <WindowButtons maximized={maximized} onMinimize={() => win?.minimize()} onMaximize={() => win?.toggleMaximize()} onClose={() => win?.close()} />
}

/**
 * Minimize, Maximize (or Restore) and Close at the right end of a title bar: plain icons in the bar's own colour, Close turning red under the pointer. The app's
 * own window uses it, and so do windows inside the app that copy the title bar (the person's window in Settings > Users), with their own actions.
 */
export function WindowButtons({ maximized, onMinimize, onMaximize, onClose, label = 'Window' }: {
  maximized: boolean; onMinimize: () => void; onMaximize: () => void; onClose: () => void; label?: string
}) {
  const btn = (name: string, onClick: () => void, icon: React.ReactNode, danger = false) => (
    <Tooltip title={name}><IconButton aria-label={name} onClick={onClick}
      sx={{ ...flatIcon, width: 32, height: 28, p: 0, ...(danger && { '&:hover, &:active': { opacity: 1, bgcolor: 'error.main', color: 'error.contrastText' } }) }}>{icon}</IconButton></Tooltip>
  )
  return (
    <Box role="group" aria-label={label} sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, gap: 0.25, ml: 0.5, pr: 0.75 }}>
      {btn('Minimize', onMinimize, <VscChromeMinimize />)}
      {btn(maximized ? 'Restore' : 'Maximize', onMaximize, maximized ? <VscChromeRestore /> : <VscChromeMaximize />)}
      {btn('Close', onClose, <VscChromeClose />, true)}
    </Box>
  )
}

/** The thin line between parts of the bar. */
const Rule = () => <Box aria-hidden {...drag} sx={{ width: '1px', height: 20, bgcolor: 'divider', flexShrink: 0, mx: 0.75 }} />

/**
 * Who is signed in: the name and initials, opening a panel with their name, sign-in name and roles, how the app looks (Appearance), and Sign out. A panel, not a menu: a menu may
 * hold only commands, and closes at the first one.
 */
function Account() {
  const me = useMe()
  const [at, setAt] = useState<HTMLElement | null>(null)
  const [quick, setQuick] = useState(false)
  const name = nameCase(me.name)
  const initials = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || me.username.slice(0, 2).toUpperCase()
  const face = (size: number) => <Avatar aria-hidden sx={{ width: size, height: size, borderRadius: '50%', typography: size > 30 ? 'subtitle2' : 'caption', fontWeight: 600, color: 'primary.contrastText', bgcolor: 'primary.main' }}>{initials}</Avatar>
  return (
    <>
      <ButtonBase onClick={(e) => setAt(e.currentTarget)} aria-label={`Account, ${name}`} aria-haspopup="dialog" aria-expanded={!!at}
        sx={{ gap: 0.75, height: 34, pl: 0.75, pr: 0.5, borderRadius: `${RADIUS}px`, minWidth: 0, color: 'inherit', bgcolor: at ? 'action.selected' : undefined, '&:hover': { bgcolor: 'action.hover' } }}>
        <Typography variant="body2" component="span" noWrap sx={{ fontWeight: 500, maxWidth: 160, display: { xs: 'none', lg: 'block' } }}>{name}</Typography>
        <FiChevronDown aria-hidden style={{ flexShrink: 0 }} />
        {face(28)}
      </ButtonBase>
      <Popover anchorEl={at} open={!!at} onClose={() => setAt(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Account', sx: { width: 336, maxWidth: 'calc(100vw - 32px)', mt: 0.75 } } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 2 }}>
          {face(40)}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" component="p" sx={{ overflowWrap: 'anywhere' }}>{name}</Typography>
            <Typography variant="body2" color="text.secondary" noWrap>{me.username}</Typography>
            <Typography variant="body2" color="text.secondary">{roleTitles(me.roles).join(' · ')}</Typography>
          </Box>
        </Box>
        <Divider />
        <Box sx={{ p: 2 }}><Appearance onQuick={() => { setAt(null); setQuick(true) }} /></Box>
        <Divider />
        <Box sx={{ p: 1 }}>
          <ButtonBase onClick={() => { setAt(null); signOut() }}
            sx={{ width: '100%', height: 36, px: 1, gap: 1.25, justifyContent: 'flex-start', borderRadius: `${RADIUS}px`, typography: 'body1', '&:hover, &.Mui-focusVisible': { bgcolor: 'action.hover' } }}>
            <FiLogOut aria-hidden size={16} />Sign out
          </ButtonBase>
        </Box>
      </Popover>
      {quick && <QuickAccessDialog onClose={() => setQuick(false)} />}
    </>
  )
}

export default function TopBar({ title, onHome, onNavigate, onOpenClient, onMenu, menuOpen }: {
  title: string; onHome?: () => void; onNavigate: (v: View, tab?: string) => void; onOpenClient: (id: Id) => void; onMenu: () => void; menuOpen: boolean
}) {
  const hasMenu = useHasMenu()
  const { name: coop } = useBranding()
  const waiting = useInboxCount()
  return (
    <Box component="header" {...drag} sx={(t) => ({
      position: 'sticky', top: 0, zIndex: 10, display: 'grid', alignItems: 'center', gap: 1.5, pl: 1.75, pr: 0,
      gridTemplateColumns: 'minmax(0, 1fr) minmax(160px, min(520px, 32vw)) minmax(max-content, 1fr)', ...titleBar(t),
    })}>
      {/* Left: brand, then the current screen (or its menu), level with the window controls like a native title bar. */}
      <Box {...drag} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
        {/* The logo is the menu button: it opens and closes the menu of screens. */}
        <Tooltip title="Menu (M)">
          <IconButton aria-label={waiting ? `Menu, ${waiting} waiting for you` : 'Menu'} aria-haspopup="true" aria-expanded={menuOpen} aria-keyshortcuts="M" onClick={onMenu} size="small"
            sx={(t) => ({ borderRadius: `${RADIUS}px`, p: 0.5, mr: 0.25, bgcolor: menuOpen ? t.palette.action.selected : 'transparent', '&:hover': { bgcolor: t.palette.action.hover } })}>
            <Badge color="error" variant={waiting ? 'dot' : undefined} invisible={!waiting} overlap="circular" sx={{ '& .MuiBadge-badge': { right: -1, top: -1 } }}><Logo /></Badge>
          </IconButton>
        </Tooltip>
        {/* On the home page the cooperative's name; elsewhere the way back and the screen's name or menus take its place. */}
        {!onHome && <><Rule /><Typography {...drag} noWrap title={coop} sx={{ fontWeight: 500, minWidth: 0 }}>{coop}</Typography></>}
        {onHome && (
          <>
            <Box aria-hidden sx={{ display: 'flex', color: 'text.disabled', fontSize: 13 }}><FiChevronRight /></Box>
            <Tooltip title="Home (H)"><IconButton aria-label="Home" aria-keyshortcuts="H" onClick={onHome} size="small" sx={flatIcon}><FiHome /></IconButton></Tooltip>
            {!hasMenu && <Typography {...drag} noWrap sx={{ fontWeight: 400, color: 'inherit', opacity: 0.8 }}>{title}</Typography>}
          </>
        )}
        <ToolbarSlotTarget />
      </Box>

      {/* Centre: search for the whole app. */}
      <GlobalSearch onNavigate={onNavigate} onOpenClient={onOpenClient} />

      {/* Right: business day, clock, who is signed in and window controls (the theme is in the account menu). */}
      <Box {...drag} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, minWidth: 0 }}>
        <BusinessDayChip onOpen={() => onNavigate('businessday')} />
        <Clock />
        <Rule />
        <Account />
        <WindowControls />
      </Box>
    </Box>
  )
}

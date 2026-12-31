import { Box, ButtonBase, Drawer, Tooltip, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FiChevronDown, FiChevronRight, FiLogOut } from 'react-icons/fi'
import { getInboxCount, signOut } from '../api'
import { Mark, useBranding } from '../BrandBlock'
import type { View } from '../Dashboard'
import { useMe } from '../session'
import { SURFACE_RADIUS } from '../theme'
import { nameCase } from '../ui/format'
import { byDomain, HOME, screenFor, type Screen } from './screens'

const EASE = 'cubic-bezier(.2,.8,.2,1)'
const WIDTH = 252
/** Height of the title bar the menu opens under. */
const BAR = 44

/** The shape every row of the menu shares. */
const row = { width: 'calc(100% - 16px)', mx: 1, px: 1.25, display: 'flex', alignItems: 'center', gap: 1.25, justifyContent: 'flex-start', textAlign: 'left', borderRadius: `${SURFACE_RADIUS}px` } as const

const SHUT = 'coop.nav.shut'
const shutStored = (): string[] => { try { return JSON.parse(localStorage.getItem(SHUT) ?? '[]') as string[] } catch { return [] } }

/** The number waiting on the signed-in person, for the badge. Refreshed every half minute; a failure just shows no number. */
export function useInboxCount(): number {
  const { data } = useQuery({ queryKey: ['inbox-count'], queryFn: getInboxCount, refetchInterval: 30_000, retry: false })
  return data?.count ?? 0
}

/**
 * The menu, built from the screen registry: what this person may open, grouped by what they are doing. It is hidden until the logo in the title bar is pressed (or the M key),
 * opens as a panel under the title bar, and closes when a screen is chosen, on Esc, or when the screen behind it is pressed.
 * Entries are links (they take you somewhere); the tile on the home page is the button. Its look follows `pics/design/main.png`: the cooperative's mark at the top, rounded rows
 * with quiet icons, the open screen filled with the accent, and Sign out after the screens.
 */
export default function SideNav({ view, tab, onNavigate, open, onClose }: { view: View; tab?: string; onNavigate: (v: View, tab?: string) => void; open: boolean; onClose: () => void }) {
  const me = useMe()
  const coop = useBranding()
  const waiting = useInboxCount()
  const [shut, setShut] = useState<string[]>(shutStored)
  const fold = (id: string) => setShut((c) => { const n = c.includes(id) ? c.filter((x) => x !== id) : [...c, id]; try { localStorage.setItem(SHUT, JSON.stringify(n)) } catch { /* storage unavailable */ } return n })
  const here = view === 'home' ? 'home' : screenFor(view, tab)?.id
  const groups = byDomain(me)

  const item = (key: string, label: string, note: string, icon: React.ReactNode, active: boolean, go: () => void, count = 0, sub = false) => (
    <Box key={key} component="li" sx={{ listStyle: 'none' }}>
      <Tooltip title={note} placement="right" enterDelay={700}>
        <ButtonBase
          role="link" component="a" aria-current={active ? 'page' : undefined} aria-label={count ? `${label}, ${count} waiting` : label} onClick={(e) => { e.preventDefault(); go(); onClose() }}
          sx={(t) => ({
            ...row, pl: sub ? 3.5 : 1.25, minHeight: sub ? 30 : 36,
            fontSize: 13, fontWeight: active ? 500 : 400, color: active ? 'primary.contrastText' : 'text.primary',
            bgcolor: active ? 'primary.main' : 'transparent',
            transition: `background-color 140ms ${EASE}`,
            '&:hover': { bgcolor: active ? undefined : t.palette.action.hover },
            '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: -1 },
          })}
        >
          <Box aria-hidden sx={{ display: 'flex', fontSize: sub ? 15 : 17, color: active ? 'inherit' : 'text.secondary', flexShrink: 0, width: sub ? 14 : 20, justifyContent: 'center' }}>{icon}</Box>
          <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</Box>
          {count > 0 && (
            <Box component="span" aria-hidden sx={{ minWidth: 20, height: 20, px: 0.75, borderRadius: '10px', bgcolor: 'error.main', color: 'error.contrastText', fontSize: 12, fontWeight: 700, display: 'grid', placeItems: 'center' }}>{count > 99 ? '99+' : count}</Box>
          )}
        </ButtonBase>
      </Tooltip>
    </Box>
  )

  return (
    <Drawer
      open={open} onClose={onClose} anchor="left"
      // The title bar stays usable (the logo closes the menu again, and the window can still be dragged and closed), so the panel and the dimmed screen start below it.
      // above a window inside the app (the person's window in Settings > Users), which M can open the menu over
      sx={(t) => ({ top: BAR, zIndex: t.zIndex.modal + 1 })}
      // The menu is not a trap: the logo that opened it must still work while it is open.
      ModalProps={{ disableEnforceFocus: true, disableScrollLock: true }}
      slotProps={{
        backdrop: { sx: (t) => ({ backgroundColor: t.palette.mode === 'dark' ? 'rgba(0,0,0,0.4)' : 'rgba(30,40,70,0.18)' }) },
        paper: {
          sx: (t) => ({
            top: BAR, height: `calc(100dvh - ${BAR}px)`, width: WIDTH, maxWidth: '86vw', boxSizing: 'border-box', backgroundImage: 'none', overflowY: 'auto', overflowX: 'hidden',
            display: 'flex', flexDirection: 'column', px: 0, pt: 0.5, pb: 0, borderRight: `1px solid ${t.palette.divider}`, backgroundColor: t.palette.background.paper,
            // thin scrollbar as in VS Code: invisible until the pointer is over the menu, square thumb, darker when grabbed
            scrollbarWidth: 'thin', scrollbarColor: 'transparent transparent',
            '&:hover': { scrollbarColor: `${t.palette.mode === 'dark' ? 'rgba(121,121,121,0.4)' : 'rgba(100,100,100,0.4)'} transparent` },
            '&::-webkit-scrollbar': { width: 10, height: 10 },
            '&::-webkit-scrollbar-track': { background: 'transparent' },
            '&::-webkit-scrollbar-thumb': { backgroundColor: 'transparent', borderRadius: 0 },
            '&:hover::-webkit-scrollbar-thumb': { backgroundColor: t.palette.mode === 'dark' ? 'rgba(121,121,121,0.4)' : 'rgba(100,100,100,0.4)' },
            '&:hover::-webkit-scrollbar-thumb:hover': { backgroundColor: 'rgba(100,100,100,0.7)' },
            '&:hover::-webkit-scrollbar-thumb:active': { backgroundColor: t.palette.mode === 'dark' ? 'rgba(191,191,191,0.4)' : 'rgba(0,0,0,0.6)' },
          }),
        },
      }}
      transitionDuration={{ enter: 180, exit: 140 }}
    >
      <Box sx={{ display: 'grid', justifyItems: 'center', gap: 0.75, px: 2, pt: 2, pb: 1.5, textAlign: 'center' }}>
        <Mark size={64} logo={coop.logo} alt={coop.name} />
        <Typography variant="subtitle1" component="p" sx={{ fontWeight: 600, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{coop.name}</Typography>
        <Box aria-label="Signed in as" role="group" sx={{ minWidth: 0, maxWidth: '100%' }}>
          <Typography variant="body2" noWrap color="text.secondary">{nameCase(me.name)} · {me.username}</Typography>
        </Box>
      </Box>
      <Box component="nav" aria-label="Main">
        <Box component="ul" sx={{ m: 0, p: 0, display: 'grid', gap: 0 }}>
          {item('home', HOME.label, HOME.note, HOME.icon, here === 'home', () => onNavigate('home'))}
        </Box>
        {groups.map((g) => {
          const expanded = !shut.includes(g.id)
          return (
            <Box key={g.id} component="section" aria-label={g.label} sx={{ mt: 1 }}>
              <ButtonBase
                onClick={() => fold(g.id)} aria-expanded={expanded} aria-label={`${g.label} section`}
                sx={(t) => ({ ...row, gap: 0.5, minHeight: 26, '&:hover': { bgcolor: t.palette.action.hover } })}
              >
                <Box aria-hidden sx={{ display: 'flex', fontSize: 13, color: 'text.secondary' }}>{expanded ? <FiChevronDown /> : <FiChevronRight />}</Box>
                <Typography variant="caption" component="h2" sx={{ fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }} color="text.secondary">{g.label}</Typography>
              </ButtonBase>
              {expanded && (
                <Box component="ul" sx={{ m: 0, p: 0, display: 'grid', gap: 0 }}>
                  {g.screens.map((s: Screen) => item(s.id, s.label, s.note, s.icon, here === s.id, () => onNavigate(s.view, s.tab), s.id === 'waiting' ? waiting : 0, !!s.tab))}
                </Box>
              )}
            </Box>
          )
        })}
      </Box>
      <Box sx={(t) => ({ mt: 1.5, mb: 1, pt: 1, mx: 1, borderTop: `1px solid ${t.palette.divider}` })}>
        <ButtonBase onClick={() => signOut()} sx={(t) => ({ ...row, mx: 0, width: '100%', minHeight: 36, fontSize: 13, '&:hover': { bgcolor: t.palette.action.hover } })}>
          <Box aria-hidden sx={{ display: 'flex', fontSize: 17, color: 'text.secondary', width: 20, justifyContent: 'center' }}><FiLogOut /></Box>Sign out
        </ButtonBase>
      </Box>
    </Drawer>
  )
}

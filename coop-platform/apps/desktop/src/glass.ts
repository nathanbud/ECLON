import { alpha, type Theme } from '@mui/material'
import { MODERN_RADIUS } from './theme'

/**
 * The light theme's whites, faintly green (the owner chose a minimal light-green look, 2026-12-05). Pure white (#FFFFFF) next to a dark-on-light interface glares, so surfaces are soft off-whites on a cool grey canvas, the colour washes are muted
 * and a thin dark hairline defines the edges instead of a bright rim. Text stays #1D1D1F on these (about 16:1).
 */
export const LIGHT = {
  canvas: '#F2F5F3',          // the page
  paper: '#FAFBFA',           // dialogs, menus, tables
  field: 'rgba(250,252,251,0.7)', // text fields on a glass surface
  panel: 'rgba(250,252,251,0.62)', // a panel inside a glass frame
  bar: 'rgba(245,248,246,0.8)',    // the title bar
  hairline: 'rgba(0,0,0,0.07)',
  modernCanvas: '#F2F2F7',    // the Modern look's page: Apple's grouped background
  card: '#FDFDFE',            // the Modern look's cards: near-white, as Apple's grouped cells
  washMint: '#DDEDE2',
  washSage: '#E8EEE6',
} as const

/**
 * The dark side panel of the member profile (a charcoal column with a light-on-dark menu), the same in both themes so it reads as the profile's anchor. `selected` is the open
 * section's row: a light bar with dark text. Text and line colours pass WCAG AA on `bg`.
 */
export const SIDE = {
  bg: '#3A3D42',
  bgDark: '#141831',   // the navy dark theme
  bgPlain: '#1F2125',  // the dark theme's Minimal look
  text: '#F2F3F5',
  muted: 'rgba(242,243,245,0.72)',
  line: 'rgba(255,255,255,0.14)',
  hover: 'rgba(255,255,255,0.08)',
  selected: '#F3F4F6',
  selectedText: '#1D1D1F',
  // status colours for tags on the panel (light tints of the usual green, amber and red, readable on the charcoal)
  ok: '#8FE0A6',
  warn: '#FFCB7A',
  bad: '#FFA3A3',
} as const

/** The sign-in panel's tint (and its preview in Settings): the chosen colour, faint, from corner to corner. */
export const brandPanel = (t: Theme) => {
  const p = t.palette.primary.main
  return t.palette.mode === 'dark'
    ? `linear-gradient(160deg, ${alpha(p, 0.16)} 0%, ${alpha(p, 0.05)} 55%, ${alpha(p, 0.11)} 100%), #101312`
    : `linear-gradient(160deg, ${alpha(p, 0.15)} 0%, ${alpha(p, 0.05)} 55%, ${alpha(p, 0.1)} 100%), ${LIGHT.canvas}`
}

/** The soft colour wash behind glass surfaces, so the glass has something to refract: a faint wash of the chosen colour (accents.ts) on the canvas. */
export const appBackground = (t: Theme) =>
  t.modern
    ? (t.palette.mode === 'dark' ? NIGHT.canvas : LIGHT.modernCanvas)
    : t.minimal
    ? (t.palette.mode === 'dark' ? '#0a0d0b' : LIGHT.canvas)
    : t.palette.mode === 'dark'
      ? `radial-gradient(1200px 600px at 15% 0%, ${alpha(HOME.dark.sky, 0.34)} 0%, transparent 60%), radial-gradient(900px 600px at 100% 100%, ${alpha(t.palette.primary.main, 0.06)} 0%, transparent 55%), ${NIGHT.canvas}`
      : `radial-gradient(1200px 600px at 15% 0%, ${alpha(t.palette.primary.main, 0.13)} 0%, transparent 60%), radial-gradient(900px 600px at 100% 100%, ${alpha(t.palette.primary.main, 0.07)} 0%, transparent 55%), ${LIGHT.canvas}`

/** The dark theme's navy (after `pics/design/main.png`), on every screen of the Classic and Modern looks; Minimal keeps plain greys. */
export const NIGHT = {
  canvas: '#0A0E1F',
  paper: '#171B32',                // dialogs, menus, tables, the side menu
  secondary: '#A3A8C0',            // second-in-importance text, 7:1 on paper
  bar: 'rgba(15,18,34,0.82)',      // the title bar
  panel: 'rgba(33,37,64,0.6)',     // a panel inside a glass frame
  tip: 'rgba(58,63,98,0.97)',      // a tooltip
  card: 'linear-gradient(160deg, rgba(38,42,72,0.74), rgba(22,25,46,0.74))',
  modernCard: 'rgba(25,29,52,0.92)', // the Modern look's near-solid card
} as const

/** The hills drawn behind the home page's greeting (HomeScene): a night in the dark theme, a pale dawn in the light one. */
export const HOME = {
  dark: { sky: '#2B3A7E', glow: '#F0B99A', far: '#26326A', hill: '#1D2857', near: '#141C40', trees: '#0C1229' },
  light: { sky: '#C9D8F0', glow: '#FFD9B8', far: '#C3D0E8', hill: '#AEBFDD', near: '#9FB3CF', trees: '#7F97B0' },
} as const

/**
 * Frosted-glass surface: translucent fill, background blur, a lit rim and layered shadows for depth.
 * `elevated` adds the deep shadow used for the main card; the default suits smaller cards.
 */
export function glass(t: Theme, { elevated = false }: { elevated?: boolean } = {}) {
  const dark = t.palette.mode === 'dark'
  if (t.modern) return {
    // Modern: an Apple grouped card. Near-solid white (dark: elevated grey), no edge, a soft wide shadow; still frosted where something shows through.
    background: dark ? NIGHT.modernCard : 'rgba(253,253,254,0.92)',
    backdropFilter: 'blur(30px) saturate(180%)',
    border: dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid transparent',
    borderRadius: `${MODERN_RADIUS}px`,
    '@media (prefers-reduced-transparency: reduce)': { background: t.palette.background.paper, backdropFilter: 'none' },
    '@media (prefers-contrast: more)': { background: t.palette.background.paper, backdropFilter: 'none', border: `1px solid ${dark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.6)'}` },
    boxShadow: dark
      ? 'none'
      : (elevated ? '0 1px 3px rgba(0,0,0,0.04), 0 8px 28px rgba(0,0,0,0.07)' : '0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(0,0,0,0.05)'),
  } as const
  return {
    background: dark
      ? (t.minimal ? 'linear-gradient(145deg, rgba(58,58,64,0.62), rgba(28,28,32,0.5))' : NIGHT.card)
      : 'linear-gradient(145deg, rgba(251,252,251,0.8), rgba(246,249,247,0.6))',
    backdropFilter: 'blur(24px) saturate(180%)',
    border: `1px solid ${dark ? 'rgba(255,255,255,0.12)' : LIGHT.hairline}`,
    borderRadius: `${MODERN_RADIUS}px`,
    // apple-design, Reduced transparency and contrast: a person who asked the system for less transparency gets a solid surface; one who asked for more
    // contrast gets a firm border.
    '@media (prefers-reduced-transparency: reduce)': { background: t.palette.background.paper, backdropFilter: 'none' },
    '@media (prefers-contrast: more)': { background: t.palette.background.paper, backdropFilter: 'none', border: `1px solid ${dark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.6)'}` },
    // A very small shadow and no lit rim (the owner found the glassy edge too strong, 2026-11-30): the border and the frosted fill set the surface apart.
    boxShadow: dark
      ? (elevated ? '0 1px 2px rgba(0,0,0,0.25), 0 4px 12px rgba(0,0,0,0.2)' : '0 1px 1px rgba(0,0,0,0.2)')
      : (elevated ? '0 1px 2px rgba(20,50,35,0.05), 0 4px 12px rgba(20,50,35,0.05)' : '0 1px 1px rgba(20,50,35,0.04)'),
  } as const
}

/**
 * On paper a window's surfaces are plain: no background, glass, shadow, padding or scrolling, black on white (white is paper, DESIGN.md), so printing a
 * report window prints only the report and all of it, not a box cut at the window's height.
 */
export const printPlain = {
  '@media print': {
    background: 'none', backdropFilter: 'none', boxShadow: 'none', border: 0, p: 0, m: 0,
    overflow: 'visible', height: 'auto', minHeight: 0, maxHeight: 'none', color: '#000', bgcolor: '#fff',
  },
} as const

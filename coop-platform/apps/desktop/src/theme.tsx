import { CssBaseline, ThemeProvider, alpha, createTheme } from '@mui/material'
import { LIGHT, NIGHT } from './glass'
import { accentOf, DEFAULT_ACCENT, isAccent, ON_DARK_ACCENT, surfacesOf, type AccentId } from './accents'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { materializeIn } from './motion'

export type ThemeMode = 'light' | 'dark' | 'system'
/**
 * The look: Classic (coloured tiles, icon squares, the green wash), Minimal (flat canvas, paper tiles, plain icons) or Modern (Apple's grouped style: a light grey
 * canvas, white cards with soft shadows and no edges, segmented tabs, app-icon tiles, large titles). Kept on this computer.
 */
export type AppLook = 'classic' | 'minimal' | 'modern'
const LOOKS: readonly AppLook[] = ['classic', 'minimal', 'modern']

declare module '@mui/material/styles' {
  /** `day` and `night` are the light and dark theme's surfaces (LIGHT and NIGHT in glass.ts) in the hue of the person's colour. */
  interface Theme { look: AppLook; minimal: boolean; modern: boolean; day: Record<keyof typeof LIGHT, string>; night: Record<keyof typeof NIGHT, string> }
  interface ThemeOptions { look?: AppLook; minimal?: boolean; modern?: boolean; day?: Record<keyof typeof LIGHT, string>; night?: Record<keyof typeof NIGHT, string> }
}

const KEY = 'coop.themeMode'
const LOOK_KEY = 'coop.look'
const readLook = (): AppLook => { try { const v = localStorage.getItem(LOOK_KEY); return LOOKS.includes(v as AppLook) ? (v as AppLook) : 'classic' } catch { return 'classic' } }
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI Variable", "Segoe UI", Inter, Roboto, sans-serif'

// Apple system colours as [light, dark], used for tiles and accents.
export const tint = {
  blue: ['#007AFF', '#0A84FF'], green: ['#34C759', '#30D158'], orange: ['#FF9500', '#FF9F0A'],
  red: ['#FF3B30', '#FF453A'], purple: ['#AF52DE', '#BF5AF2'], teal: ['#30B0C7', '#40C8E0'],
  indigo: ['#5856D6', '#5E5CE6'], yellow: ['#FFCC00', '#FFD60A'], gray: ['#636366', '#8E8E93'],
} as const
export type Tint = keyof typeof tint

/** Corner radius of every control: inputs, buttons, chips, toggles. */
export const RADIUS = 5
/** Corner radius of the surfaces controls sit on (cards and panels); menus and dialogs are derived from it below. */
export const SURFACE_RADIUS = 10
/** Glass panels, cards and the home tiles: rounder than the pieces inside them. */
export const MODERN_RADIUS = 14
/** The inner padding of every input, select and text area in the app (top and bottom, left and right, in pixels). Change it here and nowhere else. */
export const INPUT_PAD = { y: 7, x: 10 } as const
const inputPad = `${INPUT_PAD.y}px ${INPUT_PAD.x}px`

/**
 * The type scale, in pixels. Every font size in the app is one of these (`typeScale.test.ts` fails on any other), so text on one screen is the same size as the same kind of
 * text on another. 13 is the size of body text, inputs, buttons, menus and table cells.
 */
export const TYPE = { caption: 11, footnote: 12, body: 13, headline: 15, title3: 17, title2: 20, title1: 22, large: 26, largeTitle: 28, display: 34, clock: 36 } as const
/** The height of a one-line control: an input, a select and a button are all this tall, so they line up in a row. */
export const CONTROL_H = 32
const LINE = CONTROL_H - 2 * INPUT_PAD.y // the text line inside a control, at body size
/** The same line as a multiple of the font size, so a field that sets larger type (the member finder, the sign-in form) grows with it and descenders are not cut. */
const LINE_EM = LINE / TYPE.body

// Tile fills deep enough for white labels to reach WCAG AA (4.5:1); `tint` stays for accents on neutral surfaces.
export const tileFill: Record<Tint, string> = {
  blue: '#0062CC', green: '#1E7B34', orange: '#B8530A', red: '#C8102E', purple: '#8944AB',
  teal: '#0F7A8C', indigo: '#4F4DC4', yellow: '#8A6100', gray: '#5A5A5E',
}

function readStored(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch { /* storage unavailable */ }
  return 'system'
}

const DEFAULT_KEY = 'coop.accent.default'
const personalKey = (user: string) => `coop.accent.user.${user.toLowerCase()}`
const readAccent = (key: string): AccentId | null => {
  try { const v = localStorage.getItem(key); return isAccent(v) ? v : null } catch { return null }
}

interface ThemeCtx {
  mode: ThemeMode; resolved: 'light' | 'dark'; setMode: (m: ThemeMode) => void
  look: AppLook; setLook: (l: AppLook) => void
  /** the colour in use: the person's own choice, else the cooperative's default */
  accent: AccentId
  /** the cooperative's default (set by an administrator), and the person's own choice (null: follow the default) */
  orgAccent: AccentId; personalAccent: AccentId | null
  /** who is signed in (null when no one): their own choice is read back for them */
  setAccentUser: (user: string | null) => void
  setPersonalAccent: (a: AccentId | null) => void
  /** what the server says the default is (remembered on this computer for the sign-in screen) */
  setOrgAccent: (a: AccentId) => void
}

const Ctx = createContext<ThemeCtx>({
  mode: 'system', resolved: 'light', setMode: () => {}, look: 'classic', setLook: () => {}, accent: DEFAULT_ACCENT, orgAccent: DEFAULT_ACCENT, personalAccent: null,
  setAccentUser: () => {}, setPersonalAccent: () => {}, setOrgAccent: () => {},
})

export const useThemeMode = () => useContext(Ctx)

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readStored)
  const [look, setLookState] = useState<AppLook>(readLook)
  const setLook = useCallback((l: AppLook) => {
    setLookState(l)
    try { localStorage.setItem(LOOK_KEY, l) } catch { /* storage unavailable */ }
  }, [])
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [orgAccent, setOrgAccentState] = useState<AccentId>(() => readAccent(DEFAULT_KEY) ?? DEFAULT_ACCENT)
  const [user, setUser] = useState<string | null>(null)
  const [personalAccent, setPersonalState] = useState<AccentId | null>(null)
  const setAccentUser = useCallback((u: string | null) => { setUser(u); setPersonalState(u ? readAccent(personalKey(u)) : null) }, [])
  const setPersonalAccent = useCallback((a: AccentId | null) => {
    setPersonalState(a)
    if (!user) return
    try { if (a) localStorage.setItem(personalKey(user), a); else localStorage.removeItem(personalKey(user)) } catch { /* storage unavailable */ }
  }, [user])
  const setOrgAccent = useCallback((a: AccentId) => {
    setOrgAccentState(a)
    try { localStorage.setItem(DEFAULT_KEY, a) } catch { /* storage unavailable */ }
  }, [])
  const accentId = personalAccent ?? orgAccent

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  // Another window of the app (a loan application, Loan Setup, a person's account…) changed the colour, light or dark, or the look: follow it, so every
  // open window looks the same. Windows share this computer's saved choices, and the browser tells the others when one of them is changed.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.storageArea !== localStorage) return
      if (e.key === KEY) setModeState(readStored())
      else if (e.key === LOOK_KEY) setLookState(readLook())
      else if (e.key === DEFAULT_KEY) setOrgAccentState(readAccent(DEFAULT_KEY) ?? DEFAULT_ACCENT)
      else if (user && e.key === personalKey(user)) setPersonalState(readAccent(personalKey(user)))
    }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [user])

  const resolved = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode
  const setMode = (m: ThemeMode) => {
    setModeState(m)
    try { localStorage.setItem(KEY, m) } catch { /* ignore */ }
  }

  const theme = useMemo(() => {
    const dark = resolved === 'dark'
    const navy = dark && look !== 'minimal' // the dark theme's navy (NIGHT); Minimal keeps plain greys
    const accent = dark ? accentOf(accentId).dark : accentOf(accentId).light // the chosen colour (accents.ts); the dark theme's carries dark text
    const day = surfacesOf(accentId, LIGHT)
    const night = surfacesOf(accentId, NIGHT)
    const danger = dark ? '#FF453A' : '#FF3B30'
    // Amber that can carry text: on the light theme Apple's #FF9500 reaches only 2.1:1 as text or under white text, so warnings use a deeper amber
    // (4.96:1 on paper, 4.7:1 on the canvas, white on it 5.2:1). The bright one stays in `tint.orange` for decoration.
    const warn = dark ? '#FF9F0A' : '#A85800'
    const ink = dark ? '#F5F5F7' : '#1D1D1F'
    const secondary = navy ? night.secondary : dark ? '#98989D' : '#636366'
    const line = dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.09)'           // dividers and quiet edges
    const edge = dark ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.17)'           // the edge of a control
    const edgeHover = dark ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.32)'
    const fill = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)'          // hover on quiet controls
    const fillStrong = dark ? 'rgba(255,255,255,0.11)' : 'rgba(0,0,0,0.08)'     // pressed
    const fieldBg = dark ? 'rgba(255,255,255,0.05)' : day.field
    const ring = (c: string) => `0 0 0 3px ${alpha(c, dark ? 0.4 : 0.26)}`      // the focus ring around a control
    const floating = dark
      ? '0 0 0 0.5px rgba(255,255,255,0.14), 0 10px 32px rgba(0,0,0,0.5)'
      : '0 0 0 0.5px rgba(0,0,0,0.10), 0 10px 32px rgba(0,0,0,0.14)'
    const quick = '140ms cubic-bezier(.2,.8,.2,1)'
    const tip = navy ? night.tip : dark ? 'rgba(72,72,76,0.97)' : 'rgba(38,38,40,0.94)'
    const itemSx = { fontSize: TYPE.body, lineHeight: `${LINE + 2}px`, minHeight: CONTROL_H, padding: '4px 8px', margin: '0 4px', borderRadius: RADIUS }
    return createTheme({
      look, minimal: look === 'minimal', modern: look === 'modern', day, night,
      palette: {
        mode: resolved,
        primary: dark ? { main: accent, contrastText: ON_DARK_ACCENT } : { main: accent, contrastText: '#fff' },
        success: { main: dark ? '#30D158' : '#34C759' },
        warning: { main: warn },
        error: { main: danger },
        background: { default: navy ? night.canvas : dark ? '#000000' : day.canvas, paper: navy ? night.paper : dark ? '#1C1C1E' : day.paper },
        text: { primary: ink, secondary },
        divider: line,
      },
      shape: { borderRadius: RADIUS },
      typography: {
        fontFamily: FONT,
        fontSize: TYPE.body,
        h1: { fontSize: TYPE.display, fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.15 },
        h2: { fontSize: TYPE.largeTitle, fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.2 },
        h3: { fontSize: TYPE.title1, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.25 },
        h4: { fontSize: TYPE.title2, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.25 },
        h5: { fontSize: TYPE.title3, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.3 },
        h6: { fontSize: TYPE.headline, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.35 },
        subtitle1: { fontSize: TYPE.headline, fontWeight: 500, lineHeight: 1.4 },
        subtitle2: { fontSize: TYPE.body, fontWeight: 600, lineHeight: 1.4 },
        body1: { fontSize: TYPE.body, lineHeight: 1.45, letterSpacing: 0 },
        body2: { fontSize: TYPE.footnote, lineHeight: 1.4, letterSpacing: '0.005em' },
        caption: { fontSize: TYPE.caption, lineHeight: 1.35, letterSpacing: '0.01em' },
        overline: { fontSize: TYPE.caption, fontWeight: 600, lineHeight: 1.35, letterSpacing: '0.06em', textTransform: 'uppercase' },
        button: { fontSize: TYPE.body, textTransform: 'none', fontWeight: 500, letterSpacing: 0 },
      },
      components: {
        MuiCssBaseline: {
          styleOverrides: {
            // The browser draws its own controls (the calendar icon of a date field and the calendar it opens, time and month pickers) for this scheme,
            // so in dark mode the icon is white instead of black on the dark field.
            html: { colorScheme: dark ? 'dark' : 'light' },
            // Printing a report or a receipt leaves out the app bar and the controls marked no-print (window buttons, toolbars). This was in index.css, which
            // nothing loads; here it reaches the main window and every window of its own.
            '@media print': { '.no-print, .MuiAppBar-root': { display: 'none !important' } },
            body: { fontSize: TYPE.body, lineHeight: 1.45, WebkitFontSmoothing: 'antialiased', MozOsxFontSmoothing: 'grayscale', textRendering: 'optimizeLegibility' },
            '::selection': { backgroundColor: alpha(accent, dark ? 0.5 : 0.24) },
            // Thin scroll bars, as on macOS.
            '*': { scrollbarWidth: 'thin', scrollbarColor: `${dark ? 'rgba(255,255,255,0.24)' : 'rgba(0,0,0,0.24)'} transparent` },
          },
        },
        // MUI 9 reads `color="textSecondary"`, not the dotted `color="text.secondary"` the screens use, so secondary text was drawn in the primary colour. The dotted names are mapped here.
        MuiTypography: {
          styleOverrides: {
            root: {
              variants: [
                { props: { color: 'text.primary' }, style: { color: ink } },
                { props: { color: 'text.secondary' }, style: { color: secondary } },
                { props: { color: 'text.disabled' }, style: { color: dark ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.38)' } },
                { props: { color: 'success.main' }, style: { color: dark ? '#30D158' : '#34C759' } },
                { props: { color: 'error.main' }, style: { color: danger } },
              ],
            },
          },
        },
        MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' }, rounded: { borderRadius: RADIUS } } },
        MuiCard: { styleOverrides: { root: look === 'modern'
          ? { borderRadius: MODERN_RADIUS, border: 'none', boxShadow: dark ? '0 0 0 1px rgba(255,255,255,0.08)' : '0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(0,0,0,0.06)' }
          : { borderRadius: MODERN_RADIUS, boxShadow: 'none', border: `1px solid ${line}` } } },

        // ---- buttons: no ripple and no lift; a press darkens, and the keyboard focus shows as a ring ----
        MuiButtonBase: {
          defaultProps: { disableRipple: true },
          styleOverrides: { root: { '&.Mui-focusVisible': { outline: `3px solid ${alpha(accent, dark ? 0.55 : 0.4)}`, outlineOffset: 1 } } },
        },
        MuiButton: {
          defaultProps: { disableElevation: true },
          styleOverrides: {
            // Every size is the height of an input, so a button beside a field lines up with it. `large` is the one taller size, for a screen's single main action.
            root: {
              minHeight: CONTROL_H, padding: '4px 12px', fontSize: TYPE.body, fontWeight: 500, lineHeight: '20px', borderRadius: RADIUS, letterSpacing: 0,
              transition: `background-color ${quick}, border-color ${quick}, box-shadow ${quick}, filter ${quick}`,
              // A disabled button keeps its own colours and fades, as on macOS, so it still reads as the button it will become. (MUI greys it out instead; with a fade on
              // top it all but disappeared.)
              '&.Mui-disabled': { opacity: 0.42 },
              variants: [
                ...([['primary', accent], ['error', danger], ['success', dark ? '#30D158' : '#34C759'], ['warning', warn]] as const).flatMap(([color, c]) => [
                  { props: { variant: 'contained' as const, color }, style: { '&.Mui-disabled': { color: color === 'primary' && dark ? ON_DARK_ACCENT : '#fff', backgroundColor: c } } },
                  { props: { variant: 'text' as const, color }, style: { '&.Mui-disabled': { color: c } } },
                  { props: { variant: 'outlined' as const, color }, style: { '&.Mui-disabled': { color: color === 'primary' ? ink : c, borderColor: color === 'primary' ? edge : alpha(c, 0.5) } } },
                ]),
                { props: { color: 'inherit' as const }, style: { '&.Mui-disabled': { color: 'inherit' } } },
                {
                  props: { variant: 'contained' },
                  style: {
                    boxShadow: dark ? 'inset 0 1px 0 rgba(255,255,255,0.14)' : '0 1px 1px rgba(0,0,0,0.12), inset 0 1px 0 rgba(255,255,255,0.14)',
                    '&:hover': { filter: 'brightness(1.07)' }, '&:active': { filter: 'brightness(0.9)' },
                  },
                },
                { props: { variant: 'outlined' }, style: { padding: '3px 11px', '&:active': { backgroundColor: fillStrong } } },
                // A plain outlined button is the neutral push button: the field's fill and edge with ordinary text. A coloured one (error, success) keeps its colour.
                {
                  props: { variant: 'outlined', color: 'primary' },
                  style: { color: ink, backgroundColor: fieldBg, borderColor: edge, boxShadow: dark ? 'none' : '0 1px 1px rgba(0,0,0,0.04)', '&:hover': { backgroundColor: fill, borderColor: edgeHover } },
                },
                { props: { variant: 'outlined', color: 'inherit' }, style: { backgroundColor: fieldBg, borderColor: edge, '&:hover': { backgroundColor: fill, borderColor: edgeHover } } },
                { props: { variant: 'text' }, style: { '&:active': { backgroundColor: fillStrong } } },
                { props: { size: 'large' }, style: { minHeight: 34, padding: '7px 18px', fontSize: TYPE.headline } },
                { props: { size: 'large', variant: 'outlined' }, style: { padding: '6px 17px' } },
              ],
            },
            startIcon: { marginRight: 6, '& > *:nth-of-type(1)': { fontSize: 15 } },
            endIcon: { marginLeft: 6, '& > *:nth-of-type(1)': { fontSize: 15 } },
          },
        },
        MuiIconButton: { styleOverrides: { root: { borderRadius: RADIUS, transition: `background-color ${quick}`, '&:hover': { backgroundColor: fill }, '&:active': { backgroundColor: fillStrong } } } },
        MuiToggleButton: {
          styleOverrides: {
            root: {
              borderRadius: RADIUS, minHeight: CONTROL_H, padding: '3px 12px', fontSize: TYPE.body, fontWeight: 500, lineHeight: '20px', textTransform: 'none', letterSpacing: 0, borderColor: edge,
              '&.Mui-selected': { backgroundColor: alpha(accent, dark ? 0.26 : 0.12), color: dark ? ink : accent, '&:hover': { backgroundColor: alpha(accent, dark ? 0.32 : 0.17) } },
            },
          },
        },

        // ---- fields: one height, one edge, a soft ring when focused ----
        MuiTextField: { defaultProps: { size: 'small' } },
        MuiInputBase: { styleOverrides: { root: { fontSize: TYPE.body, lineHeight: LINE_EM }, input: { '&::placeholder': { color: secondary, opacity: 0.75 } } } },
        MuiOutlinedInput: {
          styleOverrides: {
            root: {
              borderRadius: RADIUS, fontSize: TYPE.body, backgroundColor: fieldBg, transition: `box-shadow ${quick}, background-color ${quick}`,
              '& .MuiOutlinedInput-notchedOutline': { borderColor: edge, borderWidth: 1, transition: `border-color ${quick}`, '& legend': { fontSize: `${TYPE.caption / TYPE.body}em` } },
              '&:hover:not(.Mui-focused):not(.Mui-error):not(.Mui-disabled) .MuiOutlinedInput-notchedOutline': { borderColor: edgeHover },
              // Focus shows on the border itself, made heavier, not as a halo around the box: the border has a gap where a floating label sits,
              // and a halo cannot follow that gap, so it ran on behind the label and showed it sitting in a hole cut out of the frame.
              '&.Mui-focused': { '& .MuiOutlinedInput-notchedOutline': { borderColor: accent, borderWidth: 2 } },
              '&.Mui-error': { '& .MuiOutlinedInput-notchedOutline': { borderColor: danger }, '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: danger, borderWidth: 2 } },
              '&.Mui-disabled': { backgroundColor: fill, '& .MuiOutlinedInput-notchedOutline': { borderColor: line } },
              // An icon inside the field already keeps its own distance from the text.
              '&.MuiInputBase-adornedStart': { paddingLeft: INPUT_PAD.x, '& .MuiOutlinedInput-input': { paddingLeft: 0 } },
              '&.MuiInputBase-adornedEnd': { paddingRight: INPUT_PAD.x, '& .MuiOutlinedInput-input': { paddingRight: 0 } },
              // A text area gets its padding on the field, not on the text inside it, or it would be counted twice.
              '&.MuiInputBase-multiline': { padding: inputPad, '& .MuiOutlinedInput-input': { padding: 0, height: 'auto' } },
            },
            input: { padding: inputPad, height: `${LINE_EM}em`, lineHeight: LINE_EM },
          },
        },
        MuiSelect: { styleOverrides: { select: { minHeight: `${LINE_EM}em`, lineHeight: LINE_EM, height: 'auto' }, icon: { fontSize: 18, right: 5 } } },
        // The resting label sits where the typed text would: same size, same left padding, centred between the top and bottom padding (MUI's own offsets assume a roomier field).
        // Raised onto the edge it is caption size (11), not MUI's three quarters, which would be under 10 pixels.
        MuiInputLabel: {
          styleOverrides: {
            root: {
              fontSize: TYPE.body, lineHeight: LINE_EM,
              '&.MuiInputLabel-outlined:not(.MuiInputLabel-shrink)': { transform: `translate(${INPUT_PAD.x}px, ${INPUT_PAD.y}px)` },
              '&.MuiInputLabel-outlined.MuiInputLabel-shrink': { transform: `translate(13px, -8px) scale(${TYPE.caption / TYPE.body})`, maxWidth: 'calc(118% - 32px)' },
            },
          },
        },
        MuiFormHelperText: { styleOverrides: { root: { fontSize: TYPE.caption, lineHeight: 1.35, margin: '3px 2px 0' } } },
        MuiFormLabel: { styleOverrides: { root: { fontSize: TYPE.body } } },
        MuiFormControlLabel: { styleOverrides: { root: { marginLeft: -6, marginRight: 14 }, label: { fontSize: TYPE.body } } },
        MuiInputAdornment: { styleOverrides: { root: { color: secondary, '& .MuiTypography-root': { fontSize: TYPE.body }, '& svg': { fontSize: 15 } } } },
        MuiCheckbox: { styleOverrides: { root: { padding: 6, borderRadius: RADIUS, '& .MuiSvgIcon-root': { fontSize: 18 } } } },
        MuiRadio: { styleOverrides: { root: { padding: 6, '& .MuiSvgIcon-root': { fontSize: 18 } } } },
        // The switch is the iOS one: a pill that fills green and a white knob that slides.
        MuiSwitch: {
          styleOverrides: {
            root: {
              width: 36, height: 22, padding: 0, margin: '0 8px 0 6px', overflow: 'visible',
              '& .MuiSwitch-switchBase': {
                padding: 2, color: '#fff', transitionDuration: '180ms',
                '&:hover': { backgroundColor: 'transparent' },
                '&.Mui-checked': { transform: 'translateX(14px)', color: '#fff', '&:hover': { backgroundColor: 'transparent' }, '& + .MuiSwitch-track': { backgroundColor: dark ? '#30D158' : '#34C759', opacity: 1 } },
                '&.Mui-disabled': { color: '#fff', '& + .MuiSwitch-track': { opacity: 0.45 } },
                '&.Mui-focusVisible': { outline: 'none', '& + .MuiSwitch-track': { boxShadow: ring(accent) } },
              },
              '& .MuiSwitch-thumb': { width: 18, height: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.3)' },
              '& .MuiSwitch-track': { borderRadius: 11, opacity: 1, backgroundColor: dark ? 'rgba(120,120,128,0.36)' : 'rgba(120,120,128,0.28)', transition: 'background-color 180ms' },
            },
          },
        },

        // ---- lists that drop down: a floating panel, rows inset with rounded highlights ----
        MuiPopover: { styleOverrides: { paper: { borderRadius: SURFACE_RADIUS - 2, boxShadow: floating } } },
        MuiMenu: { styleOverrides: { paper: { borderRadius: SURFACE_RADIUS - 2, boxShadow: floating }, list: { padding: '4px 0' } } },
        MuiMenuItem: {
          styleOverrides: {
            root: {
              ...itemSx, transition: `background-color ${quick}`,
              '&:hover': { backgroundColor: fill },
              '&.Mui-focusVisible': { outline: 'none', backgroundColor: fillStrong },
              '&.Mui-selected': { backgroundColor: alpha(accent, dark ? 0.3 : 0.14), '&:hover, &.Mui-focusVisible': { backgroundColor: alpha(accent, dark ? 0.38 : 0.2) } },
            },
          },
        },
        MuiAutocomplete: {
          styleOverrides: {
            // MUI pads the box around a picker's input (6px small, 9px medium) on top of the input's own padding, so a picker stood taller than the fields
            // beside it; the box gets none and the input the same INPUT_PAD as every other field (the right side keeps room for the arrow and clear button)
            inputRoot: {
              '&.MuiOutlinedInput-root, &.MuiOutlinedInput-root.MuiInputBase-sizeSmall': { paddingTop: 0, paddingBottom: 0, paddingLeft: 0 },
              '&.MuiOutlinedInput-root .MuiAutocomplete-input, &.MuiOutlinedInput-root.MuiInputBase-sizeSmall .MuiAutocomplete-input': { padding: `${INPUT_PAD.y}px ${INPUT_PAD.x}px` },
            },
            paper: { borderRadius: SURFACE_RADIUS - 2, boxShadow: floating },
            listbox: { padding: '4px 0' },
            option: { ...itemSx },
            noOptions: { fontSize: TYPE.body },
            loading: { fontSize: TYPE.body },
          },
        },
        MuiListItemButton: { styleOverrides: { root: { borderRadius: RADIUS, '&.Mui-focusVisible': { outline: 'none', backgroundColor: fillStrong } } } },
        MuiListItemText: { styleOverrides: { primary: { fontSize: TYPE.body }, secondary: { fontSize: TYPE.footnote } } },
        MuiListSubheader: { styleOverrides: { root: { fontSize: TYPE.caption, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', lineHeight: '28px' } } },

        // ---- small pieces ----
        MuiChip: {
          styleOverrides: {
            root: { borderRadius: RADIUS, height: 22, fontSize: TYPE.footnote, fontWeight: 500 },
            sizeSmall: { height: 20, fontSize: TYPE.caption, '& .MuiChip-label': { paddingLeft: 7, paddingRight: 7 } },
            label: { paddingLeft: 8, paddingRight: 8 },
            outlined: { borderColor: edge },
          },
        },
        MuiAvatar: { styleOverrides: { root: { borderRadius: RADIUS } } },
        // A badge with a number; the plain dot keeps its own small size.
        MuiBadge: { styleOverrides: { badge: { '&:not(.MuiBadge-dot)': { fontSize: TYPE.caption, fontWeight: 600, minWidth: 18, height: 18, padding: '0 5px' } } } },
        MuiTooltip: {
          defaultProps: { enterDelay: 400 },
          styleOverrides: {
            tooltip: { fontSize: TYPE.caption, fontWeight: 500, lineHeight: 1.35, padding: '4px 8px', borderRadius: RADIUS + 1, backgroundColor: tip, color: '#F5F5F7' },
            arrow: { color: tip },
          },
        },
        // Modern: tabs are a segmented control (a grey track, the open one a raised white pill), as in macOS and iOS.
        MuiTabs: { styleOverrides: look === 'modern'
          ? {
              root: { minHeight: 30, padding: 2, borderRadius: RADIUS + 3, backgroundColor: fillStrong, width: 'fit-content', maxWidth: '100%' },
              indicator: { height: '100%', borderRadius: RADIUS + 1, backgroundColor: dark ? '#636366' : day.card, boxShadow: '0 1px 2px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.04)' },
            }
          : { root: { minHeight: 34 }, indicator: { height: 2, borderRadius: 1 } } },
        MuiTab: {
          styleOverrides: {
            root: {
              minHeight: 34, minWidth: 0, padding: '6px 14px', fontSize: TYPE.body, fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: secondary,
              '&.Mui-selected': { fontWeight: 600 },
              ...(look === 'modern' ? { minHeight: 26, padding: '3px 14px', zIndex: 1, '&.Mui-selected': { fontWeight: 600, color: ink } } : {}),
              '&.Mui-focusVisible': { outlineOffset: -3 },
            },
          },
        },
        MuiLinearProgress: { styleOverrides: { root: { height: 4, borderRadius: 2 }, bar: { borderRadius: 2 } } },
        MuiDivider: { styleOverrides: { root: { borderColor: line } } },

        // A table row that opens something (tabIndex 0) shows the keyboard where it is: an accent outline inside the row and a light tint.
        MuiTableRow: {
          styleOverrides: {
            root: { '&[tabindex]:not([tabindex="-1"]):focus-visible': { outline: `2px solid ${accent}`, outlineOffset: -2, backgroundColor: alpha(accent, dark ? 0.16 : 0.07) } },
          },
        },

        // ---- tables ----
        MuiTableCell: {
          styleOverrides: {
            root: { fontSize: TYPE.body, lineHeight: 1.4, padding: '6px 12px', borderBottomColor: line },
            head: { fontWeight: 600, fontSize: TYPE.footnote, color: secondary },
          },
        },
        MuiTablePagination: { styleOverrides: { root: { fontSize: TYPE.footnote }, selectLabel: { fontSize: TYPE.footnote }, displayedRows: { fontSize: TYPE.footnote } } },
        MuiAlert: {
          styleOverrides: {
            root: {
              fontSize: TYPE.body, lineHeight: 1.45, padding: '2px 12px', borderRadius: RADIUS,
              // A word button in a notice (Business Day, Show details) is outlined in the notice's own colour, so it reads as a button and not as more of the message.
              // The border takes the place of a pixel of padding, so it is the same size as any other button.
              '& .MuiButton-text': { border: '1px solid color-mix(in srgb, currentColor 55%, transparent)', padding: '3px 11px', '&:hover': { borderColor: 'currentColor' } },
            },
            icon: { fontSize: 18, marginRight: 8 },
          },
        },
        MuiAlertTitle: { styleOverrides: { root: { fontSize: TYPE.body, fontWeight: 600, marginBottom: 2 } } },

        // ---- windows over the screen ----
        // A dialog settles in with a slight scale as it fades in, and fades out a little faster than it came.
        MuiDialog: {
          defaultProps: { transitionDuration: { enter: 260, exit: 160 } },
          styleOverrides: {
            paper: {
              borderRadius: SURFACE_RADIUS + 2,
              boxShadow: dark ? '0 0 0 0.5px rgba(255,255,255,0.16), 0 24px 70px rgba(0,0,0,0.6)' : '0 0 0 0.5px rgba(0,0,0,0.12), 0 24px 70px rgba(0,0,0,0.22)',
              ...materializeIn,
            },
          },
        },
        MuiDialogTitle: { styleOverrides: { root: { fontSize: TYPE.title3, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.3 } } },
        // A dialog's dividers (DialogContent dividers): the edge of a control, so the line under the title and above the buttons is plainly seen.
        MuiDialogContent: { styleOverrides: { dividers: { borderTopColor: edge, borderBottomColor: edge } } },
        MuiDialogContentText: { styleOverrides: { root: { fontSize: TYPE.body, color: secondary } } },
        MuiBackdrop: { styleOverrides: { root: { '&:not(.MuiBackdrop-invisible)': { backgroundColor: dark ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.26)' } } } },
        MuiSnackbarContent: { styleOverrides: { root: { fontSize: TYPE.body, borderRadius: SURFACE_RADIUS - 2 } } },
      },
    })
  }, [resolved, accentId, look])

  useEffect(() => { document.documentElement.dataset.theme = resolved }, [resolved])

  return (
    <Ctx.Provider value={{ mode, resolved, setMode, look, setLook, accent: accentId, orgAccent, personalAccent, setAccentUser, setPersonalAccent, setOrgAccent }}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </Ctx.Provider>
  )
}

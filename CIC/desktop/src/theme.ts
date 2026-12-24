import { createTheme } from '@mui/material/styles'

declare module '@mui/material/styles' {
  /** the wash of table heads and pressed or hovered controls */
  interface Palette { mint: string }
  interface PaletteOptions { mint?: string }
}

/**
 * The look of the Coop Platform, kept small: a minimal green, light or dark, control height 32, corners 5 (controls) and 10 (surfaces). Colours are named only here; screens use
 * the palette ('background.paper', 'mint' ...), so both themes work. Light, dark or as the computer is set is chosen in the user menu and kept in the browser.
 */
export const RADIUS = 5
/** The height of the header, which stays at the top while the page scrolls: what sticks or is jumped to goes below it. */
export const HEADER = 49
export const SURFACE_RADIUS = 10
export const MONO = { fontFamily: 'Consolas, "Courier New", monospace' }

export const theme = createTheme({
  colorSchemes: {
    light: { palette: {
      primary: { main: '#2F7A4F' }, background: { default: '#F2F5F3', paper: '#FAFBFA' }, text: { secondary: '#636366' }, divider: 'rgba(16, 24, 20, 0.10)', mint: '#E8F2EC',
    } },
    dark: { palette: {
      primary: { main: '#6CC08F', contrastText: '#0C1A12' }, background: { default: '#121614', paper: '#1B211E' }, text: { primary: '#E8EDEA', secondary: '#A3ADA7' },
      divider: 'rgba(232, 240, 235, 0.14)', mint: '#25342C',
    } },
  },
  shape: { borderRadius: RADIUS },
  typography: {
    fontFamily: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    fontSize: 13,
    h4: { fontSize: 24, fontWeight: 650 },
    h5: { fontSize: 19, fontWeight: 650 },
    subtitle2: { fontSize: 13.5, fontWeight: 650 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { minHeight: 32 } } },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiTableCell: { styleOverrides: { root: { padding: '6px 10px' }, head: ({ theme: t }) => ({ fontWeight: 650, background: t.palette.mint }) } },
  },
})

/** A surface on the canvas: paper, a hairline, the surface corner. */
export const card = { bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px` } as const

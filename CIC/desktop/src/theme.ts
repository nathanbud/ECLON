import { createTheme } from '@mui/material/styles'

/** The look of the Coop Platform, kept small: a minimal light green, control height 32, corners 5 (controls) and 10 (surfaces). */
export const LIGHT = { canvas: '#F2F5F3', paper: '#FAFBFA', mint: '#E8F2EC', sage: '#DCE8E0', hairline: 'rgba(16, 24, 20, 0.10)' }
export const ACCENT = '#2F7A4F'
export const RADIUS = 5
/** The height of the header, which stays at the top while the page scrolls: what sticks or is jumped to goes below it. */
export const HEADER = 49
export const SURFACE_RADIUS = 10
export const MONO = { fontFamily: 'Consolas, "Courier New", monospace' }

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: ACCENT },
    background: { default: LIGHT.canvas, paper: LIGHT.paper },
    text: { secondary: '#636366' },
    divider: LIGHT.hairline,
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
    MuiTableCell: { styleOverrides: { root: { padding: '6px 10px' }, head: { fontWeight: 650, background: LIGHT.mint } } },
  },
})

/** A surface on the canvas: paper, a hairline, the surface corner. */
export const card = { bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px` } as const

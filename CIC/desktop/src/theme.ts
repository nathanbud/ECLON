import { createTheme } from '@mui/material/styles'

declare module '@mui/material/styles' {
  /** the wash of table heads and pressed or hovered controls */
  interface Palette { mint: string }
  interface PaletteOptions { mint?: string }
}

/**
 * The look of the Coop Platform, kept small: one main colour (green unless another is chosen), light or dark, control height 32, corners 5 (controls) and 10 (surfaces). Colours are named only here; screens use
 * the palette ('background.paper', 'mint' ...), so both themes work. Both choices are in the user menu (`colorway.tsx`).
 */
export const COLORWAYS = {
  green: { label: 'Green', light: { main: '#2F7A4F', mint: '#E8F2EC', canvas: '#F2F5F3', paper: '#FAFBFA' }, dark: { main: '#6CC08F', mint: '#25342C', canvas: '#121614', paper: '#1B211E' } },
  teal: { label: 'Teal', light: { main: '#0F7278', mint: '#E3F1F2', canvas: '#F1F5F5', paper: '#FAFBFB' }, dark: { main: '#5CC2C7', mint: '#203537', canvas: '#111617', paper: '#1A2122' } },
  blue: { label: 'Blue', light: { main: '#1F66B5', mint: '#E6EEF8', canvas: '#F2F4F7', paper: '#FAFBFC' }, dark: { main: '#7DB4F0', mint: '#23303F', canvas: '#121518', paper: '#1B2025' } },
  purple: { label: 'Purple', light: { main: '#6B4FB3', mint: '#EEEAF8', canvas: '#F4F3F7', paper: '#FBFAFC' }, dark: { main: '#B7A1F0', mint: '#2E2940', canvas: '#141318', paper: '#1E1C24' } },
  pink: { label: 'Pink', light: { main: '#A83279', mint: '#F8E8F1', canvas: '#F7F3F5', paper: '#FCFAFB' }, dark: { main: '#EE97C6', mint: '#3B2632', canvas: '#171315', paper: '#231C20' } },
} as const
export type Colorway = keyof typeof COLORWAYS

export const RADIUS = 5
/** The height of the header, which stays at the top while the page scrolls: what sticks or is jumped to goes below it. */
export const HEADER = 49
export const SURFACE_RADIUS = 10
export const MONO = { fontFamily: 'Consolas, "Courier New", monospace' }

export const makeTheme = (color: Colorway) => createTheme({
  colorSchemes: {
    light: { palette: {
      primary: { main: COLORWAYS[color].light.main }, background: { default: COLORWAYS[color].light.canvas, paper: COLORWAYS[color].light.paper }, text: { secondary: '#636366' },
      divider: 'rgba(16, 24, 20, 0.10)', mint: COLORWAYS[color].light.mint,
    } },
    dark: { palette: {
      primary: { main: COLORWAYS[color].dark.main, contrastText: '#0C1A12' }, background: { default: COLORWAYS[color].dark.canvas, paper: COLORWAYS[color].dark.paper },
      text: { primary: '#E8EDEA', secondary: '#A3ADA7' },
      divider: 'rgba(232, 240, 235, 0.14)', mint: COLORWAYS[color].dark.mint,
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
export const theme = makeTheme('green')

/** A surface on the canvas: paper, a hairline, the surface corner. */
export const card = { bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px` } as const

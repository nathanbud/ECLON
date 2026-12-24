import { CssBaseline, ThemeProvider } from '@mui/material'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { COLORWAYS, makeTheme, type Colorway } from './theme'

const KEY = 'cic.color'
const Ctx = createContext<{ color: Colorway; setColor: (c: Colorway) => void }>({ color: 'green', setColor: () => {} })
export const useColorway = () => useContext(Ctx)

/** The app's theme: the main colour chosen in the user menu, light or dark; both kept in the browser. */
export function AppTheme({ children }: { children: ReactNode }) {
  const [color, set] = useState<Colorway>(() => {
    const kept = localStorage.getItem(KEY)
    return kept !== null && Object.hasOwn(COLORWAYS, kept) ? (kept as Colorway) : 'green'
  })
  const theme = useMemo(() => makeTheme(color), [color])
  const value = useMemo(() => ({ color, setColor: (c: Colorway) => { localStorage.setItem(KEY, c); set(c) } }), [color])
  return (
    <Ctx.Provider value={value}>
      <ThemeProvider theme={theme} defaultMode="system"><CssBaseline enableColorScheme />{children}</ThemeProvider>
    </Ctx.Provider>
  )
}

import { Alert, Snackbar } from '@mui/material'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Notice = { text: string; severity: 'success' | 'error' | 'info' }
const Ctx = createContext<(n: Notice) => void>(() => {})

/** Short messages after an action: what was done, or why it was refused. */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [n, setN] = useState<Notice | null>(null)
  const show = useCallback((x: Notice) => setN(x), [])
  return (
    <Ctx.Provider value={show}>
      {children}
      <Snackbar open={!!n} autoHideDuration={n?.severity === 'error' ? 12000 : 5000} onClose={() => setN(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {n ? <Alert severity={n.severity} variant="filled" onClose={() => setN(null)} sx={{ maxWidth: 720 }}>{n.text}</Alert> : undefined}
      </Snackbar>
    </Ctx.Provider>
  )
}

export function useNotice() {
  const show = useContext(Ctx)
  return {
    done: (text: string) => show({ text, severity: 'success' }),
    error: (e: unknown) => show({ text: e instanceof Error ? e.message : String(e), severity: 'error' }),
  }
}

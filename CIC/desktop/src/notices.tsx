import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Snackbar } from '@mui/material'
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { FiAlertCircle } from 'react-icons/fi'

type Notice = { text: string; severity: 'success' | 'error' }
const Ctx = createContext<(n: Notice) => void>(() => {})

/** After an action: what was done, as a short message that goes by itself; why it was refused, as a pop-up that stays until it is closed (over any open form, which keeps what was typed). */
export function NoticeProvider({ children }: { children: ReactNode }) {
  const [done, setDone] = useState<string | null>(null)
  // the text is kept while the pop-up fades out
  const [error, setError] = useState({ open: false, text: '' })
  const show = useCallback((n: Notice) => { if (n.severity === 'error') setError({ open: true, text: n.text }); else setDone(n.text) }, [])
  const close = () => setError((e) => ({ ...e, open: false }))
  return (
    <Ctx.Provider value={show}>
      {children}
      <Snackbar open={!!done} autoHideDuration={5000} onClose={() => setDone(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {done ? <Alert severity="success" variant="filled" onClose={() => setDone(null)} sx={{ maxWidth: 720 }}>{done}</Alert> : undefined}
      </Snackbar>
      <Dialog open={error.open} onClose={close} role="alertdialog" fullWidth maxWidth="xs" aria-labelledby="error-title" aria-describedby="error-text">
        <DialogTitle id="error-title" sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'error.main' }}><FiAlertCircle aria-hidden />This could not be done</DialogTitle>
        <DialogContent>
          <DialogContentText id="error-text" sx={{ color: 'text.primary', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{error.text}</DialogContentText>
        </DialogContent>
        <DialogActions><Button variant="contained" onClick={close} autoFocus>OK</Button></DialogActions>
      </Dialog>
    </Ctx.Provider>
  )
}

export function useNotice() {
  const show = useContext(Ctx)
  return useMemo(() => ({
    done: (text: string) => show({ text, severity: 'success' }),
    error: (e: unknown) => show({ text: e instanceof Error ? e.message : String(e), severity: 'error' }),
  }), [show])
}

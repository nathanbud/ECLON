import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Typography } from '@mui/material'
import { useEffect, useState, type ReactNode } from 'react'
import { closeThisWindow } from '../detachedWindow'
import { appBackground, printPlain } from '../glass'
import { unsavedWork } from '../leaveGuard'
import { titleBar } from '../titleBar'
import { useThisWindow } from '../thisWindow'
import { WindowButtons } from '../TopBar'

/** Lets the window be moved by dragging its toolbar (it has no system title bar). */
const DRAG = { 'data-tauri-drag-region': '' }

/** The window's name as its page sets it (document.title), kept in step when the page changes it (a member's name once loaded). */
function useDocumentTitle() {
  const [title, setTitle] = useState(document.title)
  useEffect(() => {
    const head = document.querySelector('head')
    if (!head) return
    const seen = new MutationObserver(() => setTitle(document.title))
    seen.observe(head, { subtree: true, childList: true, characterData: true })
    return () => seen.disconnect()
  }, [])
  return title
}

/**
 * A window of its own (loan application, Loan Setup, a member's loan, KYC, Portfolio at Risk): the same toolbar as the main window's title bar and the
 * person's account window. It shows the window's name and any menus of its own (`tools`), can be dragged to move the window, and ends with
 * Minimize, Maximize and Close on the accent-coloured panel. Close asks first while the window holds unsaved work (useLeaveGuard).
 */
export default function WindowFrame({ title, tools, children }: { title?: string; tools?: ReactNode; children: ReactNode }) {
  const frame = useThisWindow()
  const named = useDocumentTitle()
  const [asking, setAsking] = useState<string | null>(null)
  const close = () => { const work = unsavedWork(); if (work) setAsking(work); else void closeThisWindow() }
  // the system asks to close (Alt+F4) while work is not saved: ask here (detachedWindow.revealThisWindow)
  useEffect(() => {
    const asked = () => setAsking(unsavedWork() ?? 'Anything not saved in it is lost.')
    window.addEventListener('coop:close-requested', asked)
    return () => window.removeEventListener('coop:close-requested', asked)
  }, [])

  return (
    <Box sx={(t) => ({ height: '100dvh', display: 'flex', flexDirection: 'column', background: appBackground(t), ...printPlain })}>
      <Box component="nav" aria-label="Title bar" className="no-print" {...DRAG} sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1, pl: 1.5, pr: 0, flexShrink: 0, ...titleBar(t) })}>
        <Typography {...DRAG} variant="subtitle2" component="span" noWrap sx={{ minWidth: 0, flexShrink: 1 }}>{title ?? named}</Typography>
        {tools}
        <Box {...DRAG} sx={{ flex: 1, alignSelf: 'stretch' }} />
        <WindowButtons maximized={frame.maximized} onMinimize={frame.onMinimize} onMaximize={frame.onMaximize} onClose={close} />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', ...printPlain }}>{children}</Box>
      <Dialog open={asking != null} onClose={() => setAsking(null)} maxWidth="xs" fullWidth aria-labelledby="close-frame-title">
        <DialogTitle id="close-frame-title">Close this window?</DialogTitle>
        <DialogContent><DialogContentText>{asking}</DialogContentText></DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(null)}>Stay</Button>
          <Button variant="contained" color="error" onClick={() => { setAsking(null); void closeThisWindow() }}>Close window</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

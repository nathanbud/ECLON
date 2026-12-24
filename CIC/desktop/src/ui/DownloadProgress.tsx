import { Box, Button, IconButton, LinearProgress, Portal, Typography, alpha, useTheme } from '@mui/material'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { FiCheck, FiDownload, FiFolder, FiX } from 'react-icons/fi'
import { dismissDownload, downloadsNow, FOLDER, openSaved, sizeText, subscribeDownloads, type DownloadItem } from '../download'
import { SURFACE_RADIUS } from '../theme'

/** How long a saved file's card stays (not while the pointer or focus is on it). */
const DONE_MS = 8000

/** " › Excel" from a path like ...\CIC_System\Excel\file.xlsx: the kind folder the file went to. */
function subfolder(path: string): string {
  const parts = path.split(/[\\/]/)
  const i = parts.lastIndexOf(FOLDER)
  return i >= 0 && i < parts.length - 2 ? ` › ${parts[i + 1]}` : ''
}

function Card({ d }: { d: DownloadItem }) {
  const t = useTheme()
  const [held, setHeld] = useState(false)
  const [openError, setOpenError] = useState('')
  const done = d.phase === 'done'
  useEffect(() => {
    if (!done || held) return
    const id = window.setTimeout(() => dismissDownload(d.id), DONE_MS)
    return () => window.clearTimeout(id)
  }, [done, held, d.id])

  const pct = d.total ? Math.min(100, Math.round((d.loaded / d.total) * 100)) : null
  const status = done ? (d.path ? `Saved in Desktop › ${FOLDER}${subfolder(d.path)}` : 'Saved to your downloads')
    : d.phase === 'preparing' ? 'The server is preparing the file…'
    : d.phase === 'receiving' ? (pct != null ? `Downloading… ${pct}% · ${sizeText(d.loaded)} of ${sizeText(d.total ?? 0)}` : `Downloading… ${sizeText(d.loaded)}`)
    : 'Saving…'
  const open = (reveal: boolean) => {
    if (!d.path) return
    setHeld(true)
    openSaved(d.path, reveal).catch((e: unknown) => setOpenError(e instanceof Error ? e.message : String(e)))
  }
  const tone = done ? t.palette.success.main : t.palette.primary.main

  return (
    <Box role="status" aria-live="polite" aria-label={`${d.name}: ${status}`}
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      sx={{
        pointerEvents: 'auto', width: 360, maxWidth: 'calc(100vw - 32px)', px: 2, py: 1.5, borderRadius: `${SURFACE_RADIUS + 4}px`, bgcolor: 'background.paper',
        boxShadow: `0 10px 24px -8px ${alpha(t.palette.common.black, 0.25)}, 0 0 0 1px ${alpha(tone, 0.18)}`,
        animation: 'cicDownloadIn 320ms cubic-bezier(0.22, 1, 0.36, 1) both',
        '@keyframes cicDownloadIn': { from: { opacity: 0, transform: 'translateY(16px) scale(0.97)' }, to: { opacity: 1, transform: 'none' } },
        '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
      }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25 }}>
        <Box aria-hidden sx={{ flex: '0 0 auto', width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', mt: 0.25,
          color: done ? 'success.main' : 'primary.main', bgcolor: alpha(tone, 0.12) }}>
          {done ? <FiCheck /> : <FiDownload />}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" component="p" noWrap>{d.name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{status}</Typography>
        </Box>
        <IconButton size="small" aria-label={done ? `Close the note about ${d.name}` : `Hide the progress of ${d.name}`} onClick={() => dismissDownload(d.id)} sx={{ mt: -0.5, mr: -0.75 }}>
          <FiX />
        </IconButton>
      </Box>
      <LinearProgress variant={done || pct != null ? 'determinate' : 'indeterminate'} value={done ? 100 : pct ?? 0} color={done ? 'success' : 'primary'}
        aria-label={`Progress of ${d.name}`} sx={{ mt: 1.25, borderRadius: 2, height: 6 }} />
      {done && d.path && (
        <Box sx={{ display: 'flex', gap: 1, mt: 1.25 }}>
          <Button size="small" variant="contained" onClick={() => open(false)}>Open</Button>
          <Button size="small" startIcon={<FiFolder />} onClick={() => open(true)}>Show in folder</Button>
        </Box>
      )}
      {openError && <Typography variant="body2" color="error" sx={{ mt: 1 }}>{openError}</Typography>}
    </Box>
  )
}

/** Mounted once: a card for each file being prepared, downloaded or just saved, stacked at the bottom right. */
export function DownloadProgress() {
  const list = useSyncExternalStore(subscribeDownloads, downloadsNow)
  const t = useTheme()
  if (list.length === 0) return null
  return (
    <Portal>
      <Box sx={{ position: 'fixed', right: 16, bottom: 16, zIndex: t.zIndex.snackbar + 1, display: 'flex', flexDirection: 'column', gap: 1, pointerEvents: 'none' }}>
        {list.slice(-4).map((d) => <Card key={d.id} d={d} />)}
      </Box>
    </Portal>
  )
}

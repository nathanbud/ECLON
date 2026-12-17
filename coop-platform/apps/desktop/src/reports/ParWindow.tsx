import { Box, Button, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FiPrinter, FiRefreshCw } from 'react-icons/fi'
import { getPortfolioAtRisk } from '../api/par'
import { PAR_PART_TITLES, type ParPart } from '../detachedWindow'
import { appBackground, glass, printPlain } from '../glass'
import { Alert } from '../ui/Alert'
import { LoadingBlock } from '../ui/Loading'
import { AgeView, DosriView, PastDueView, TypesView } from './parViews'

const PARTS = Object.keys(PAR_PART_TITLES) as ParPart[]

/** The window's inner height, kept current as it is resized, so a list fills the window. */
function useWindowHeight() {
  const [h, setH] = useState(() => window.innerHeight)
  useEffect(() => {
    const on = () => setH(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return h
}

/**
 * One part of the Portfolio at Risk report in a window of its own (opened from the report's tabs), for the branch and date it was opened with. It runs
 * the report itself (audited like any run), so it can be refreshed on its own; it asks the main window for the sign-in and closes when the main window signs out.
 */
export default function ParWindow() {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const part = q.get('v') as ParPart
  const branch = Number(q.get('b'))
  const asOf = q.get('d') ?? ''
  const valid = PARTS.includes(part) && Number.isInteger(branch) && branch > 0 && /^\d{4}-\d{2}-\d{2}$/.test(asOf)
  const run = useQuery({ queryKey: ['par', branch, asOf], queryFn: () => getPortfolioAtRisk(branch, asOf), enabled: valid, staleTime: Infinity, retry: false })
  const height = useWindowHeight()
  const title = valid ? PAR_PART_TITLES[part] : 'Portfolio at Risk'
  useEffect(() => { document.title = `Portfolio at Risk: ${title}` }, [title])
  const r = run.data
  // the list fills the window below its heading and toolbar
  const listHeight = Math.max(240, height - 190)

  return (
    <Box component="main" sx={(t) => ({ minHeight: '100%', p: 2, display: 'flex', flexDirection: 'column', gap: 1.5, background: appBackground(t), ...printPlain })}>
      {!valid
        ? <Alert severity="error">This window was opened without a part of the report, a branch or a date. Close it and open it again from Reports &gt; Portfolio at Risk.</Alert>
        : (
          <>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="h5" component="h1" noWrap>Portfolio at Risk: {title}</Typography>
                <Typography variant="body2" color="text.secondary">
                  As of {asOf} · branch {branch}{r ? ` · run by ${r.ranBy} on ${r.ranAt.replace('T', ' ').slice(0, 19)}` : ''}
                </Typography>
              </Box>
              <Box className="no-print" sx={{ display: 'flex', gap: 1 }}>
                <Button startIcon={<FiRefreshCw />} disabled={run.isFetching} onClick={() => { void run.refetch() }}>{run.isFetching && r ? 'Working it out…' : 'Refresh'}</Button>
                <Button startIcon={<FiPrinter />} disabled={!r} onClick={() => window.print()}>Print</Button>
              </Box>
            </Box>
            <Box sx={(t) => ({ flex: 1, minHeight: 0, overflow: 'auto', p: 1.5, ...glass(t), ...printPlain })}>
              <LoadingBlock q={run} what="the portfolio at risk" />
              {r && (
                <Box id="report-result">
                  {part === 'age' && <AgeView r={r} />}
                  {part === 'types' && <TypesView r={r} maxHeight={listHeight} />}
                  {part === 'dosri' && <DosriView r={r} />}
                  {part === 'pastdue' && <PastDueView r={r} maxHeight={listHeight} />}
                </Box>
              )}
            </Box>
          </>
        )}
    </Box>
  )
}

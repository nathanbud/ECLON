import { Box, Button, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { FiPrinter, FiRefreshCw } from 'react-icons/fi'
import { appBackground, glass, printPlain } from '../../glass'

/**
 * The page of every report window: a toolbar (Refresh, the report's own buttons such as Excel, PDF and CSV, then Print) that is left off the paper, and under it the
 * report with its centred heading (title, then the lines about the run: its date or period, its choices, who ran it). On paper only the heading and the report show.
 */
export default function ReportWindowFrame({ title, lines = [], onRefresh, refreshing = false, actions, ready, children }: {
  title: string
  /** lines under the title; empty ones are left out */
  lines?: (string | null | undefined | false)[]
  onRefresh?: () => void
  refreshing?: boolean
  /** the report's own buttons, before Print */
  actions?: ReactNode
  /** whether there is a report to print yet */
  ready: boolean
  children: ReactNode
}) {
  return (
    <Box component="main" sx={(t) => ({ minHeight: '100%', p: 2, display: 'flex', flexDirection: 'column', gap: 1.5, background: appBackground(t), ...printPlain })}>
      <Box className="no-print" role="toolbar" aria-label="Report" sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
        {onRefresh && <Button size="small" startIcon={<FiRefreshCw />} disabled={refreshing} onClick={onRefresh}>{refreshing && ready ? 'Running…' : 'Refresh'}</Button>}
        {ready && actions}
        <Button size="small" startIcon={<FiPrinter />} disabled={!ready} onClick={() => window.print()}>Print</Button>
      </Box>
      <Box id="report-result" sx={(t) => ({ flex: 1, minHeight: 0, overflow: 'auto', p: 2, ...glass(t), ...printPlain })}>
        <Box component="header" sx={{ textAlign: 'center', mb: 2 }}>
          <Typography variant="h6" component="h1">{title}</Typography>
          {lines.filter(Boolean).map((l) => <Typography key={String(l)} variant="body2" color="text.secondary">{l}</Typography>)}
        </Box>
        {children}
      </Box>
    </Box>
  )
}

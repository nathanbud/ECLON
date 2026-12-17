import { Box } from '@mui/material'
import { useEffect, useMemo } from 'react'
import { Alert } from '../../ui/Alert'
import ListingWindow from './ListingWindow'
import AgingWindow from './AgingWindow'
import ParReportWindow from './ParReportWindow'
import ReconWindow from './ReconWindow'
import { readReportWindow, reportWindowTitle } from './route'
import ServerReportWindow from './ServerReportWindow'

/**
 * A report window (Run report on any report screen): reads which report and its choices from the window's address and shows that report's view. Each view runs the
 * report itself (audited like any run) inside the same frame (`ReportWindowFrame`); the window asks the main window for the sign-in and closes when it signs out.
 */
export default function ReportWindow() {
  const req = useMemo(() => readReportWindow(window.location.hash), [])
  useEffect(() => { document.title = req ? reportWindowTitle(req) : 'Report' }, [req])
  if (!req) {
    return (
      <Box component="main" sx={{ p: 2 }}>
        <Alert severity="error">This window was opened without the report&apos;s choices. Close it and press Run report again on the report&apos;s screen.</Alert>
      </Box>
    )
  }
  switch (req.kind) {
    case 'server': return <ServerReportWindow req={req} />
    case 'listing': return <ListingWindow form={req.form} />
    case 'aging': return <AgingWindow request={req.request} />
    case 'par': return <ParReportWindow branch={req.branch} asOf={req.asOf} />
    case 'recon': return <ReconWindow branch={req.branch} asOf={req.asOf} />
  }
}

import { Box, Button, TextField } from '@mui/material'
import { useState } from 'react'
import { ScreenTitle } from '../appleUi'
import { openReportWindow } from '../detachedWindow'
import { useMe } from '../session'
import { BranchSelect } from '../ui/BranchSelect'
import { notifyError } from '../ui/notices'
import { NO_REPORT_WINDOW } from './window/route'

const today = () => new Date().toLocaleDateString('en-CA')

/**
 * Portfolio at Risk (Reports > Loans): the loan portfolio's PAR as CDA Memorandum Circular 2024-07 defines it, for the Board's monthly delinquency report. Read only;
 * administrators, accountants and auditors. Run report opens the report in a window of its own (`window/ParReportWindow`).
 */
export default function PortfolioAtRisk() {
  const me = useMe()
  const [branch, setBranch] = useState(me.branchCode ?? 1)
  const [asOf, setAsOf] = useState(today())
  const go = () => { if (!openReportWindow({ kind: 'par', branch, asOf })) notifyError(new Error(NO_REPORT_WINDOW)) }
  return (
    <Box>
      <ScreenTitle title="Portfolio at Risk" sx={{ mb: 2 }}>
        CDA MC 2024-07: PAR is the outstanding balance of the loans with at least one day of missed payment over the total loans outstanding. A loan counts in full once its oldest
        unpaid instalment is late. Past-due loans are aged by PAR; the allowance for probable losses is booked on PAR with a 30-day grace period (PAR 30), at the cooperative&apos;s
        own rates per age (Settings &gt; System &gt; Policies, Loans), not lower than CDA&apos;s allocation percentages. Written-off loans are left out.
      </ScreenTitle>
      <Box className="no-print" sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
        <BranchSelect value={branch} onChange={setBranch} />
        <TextField size="small" type="date" label="As of" value={asOf} onChange={(e) => setAsOf(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
        <Button variant="contained" onClick={go} disabled={!asOf}>Run report</Button>
      </Box>
    </Box>
  )
}

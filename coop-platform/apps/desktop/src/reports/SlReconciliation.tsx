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
 * SL reconciliation (Reports > Accounting): whether each control account in the chart equals the members' accounts posted through it. A group is a
 * member account type with every account its principal posts to (a loan type's current, past due, restructured and in litigation accounts together),
 * joined with the other types sharing an account. Differences come first; each group opens to its types and accounts. Read only. It adds up the whole
 * member ledger, so a run takes a few minutes (over four on the main database); one from the last ten minutes is shown again unless the report window's Refresh is pressed.
 * Run report opens the report in a window of its own (`window/ReconWindow`).
 */
export default function SlReconciliation() {
  const me = useMe()
  const [branch, setBranch] = useState(me.branchCode ?? 1)
  const [asOf, setAsOf] = useState(today())
  const go = () => { if (!openReportWindow({ kind: 'recon', branch, asOf })) notifyError(new Error(NO_REPORT_WINDOW)) }
  return (
    <Box>
      <ScreenTitle title="SL reconciliation" sx={{ mb: 2 }}>
        Each control account in the chart must equal the total of the members&apos; accounts that post to it (savings, share capital, loans, time deposits,
        payables and funds). A difference means an entry reached one ledger and not the other, such as a journal posted straight to a control account.
      </ScreenTitle>
      <Box className="no-print" sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
        <BranchSelect value={branch} onChange={setBranch} />
        <TextField size="small" type="date" label="As of" value={asOf} onChange={(e) => setAsOf(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
        <Button variant="contained" onClick={go} disabled={!asOf}>Run report</Button>
      </Box>
    </Box>
  )
}

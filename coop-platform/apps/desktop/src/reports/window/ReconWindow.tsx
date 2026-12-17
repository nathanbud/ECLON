import { Box, Button, Chip, CircularProgress, Collapse, IconButton, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { FiAlertTriangle, FiCheckCircle, FiChevronDown, FiChevronRight, FiDownload } from 'react-icons/fi'
import { downloadReport, getSlReconciliation, type ReconGroup } from '../../api'
import { logExport } from '../../api/privacy'
import { saveDownload } from '../../ui/download'
import { money, tabular } from '../../ui/format'
import { LoadingBlock } from '../../ui/Loading'
import { notifyError } from '../../ui/notices'
import { reconCsv } from '../recon'
import FileButtons from './FileButtons'
import ReportWindowFrame from './ReportWindowFrame'

function GroupRows({ g }: { g: ReconGroup }) {
  const [open, setOpen] = useState(!g.reconciled)
  const sub = { pl: 6, fontSize: 12, color: 'text.secondary', borderBottom: 'none', py: 0.25 } as const
  return (
    <Fragment>
      <TableRow hover sx={{ '& > td': { borderBottom: open ? 'none' : undefined } }}>
        <TableCell sx={{ width: 36, p: 0, pl: 0.5 }}>
          <IconButton size="small" aria-label={open ? `Hide the details of ${g.title}` : `Show the details of ${g.title}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? <FiChevronDown /> : <FiChevronRight />}
          </IconButton>
        </TableCell>
        <TableCell>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box component="span" aria-hidden sx={{ display: 'flex', color: g.reconciled ? 'success.main' : 'error.main' }}>{g.reconciled ? <FiCheckCircle /> : <FiAlertTriangle />}</Box>
            <Typography sx={{ fontWeight: g.reconciled ? 400 : 600 }}>{g.title}</Typography>
          </Box>
        </TableCell>
        <TableCell align="right" sx={tabular}>{money(g.members)}</TableCell>
        <TableCell align="right" sx={tabular}>{money(g.ledger)}</TableCell>
        <TableCell align="right" sx={{ ...tabular, fontWeight: g.reconciled ? 400 : 700, color: g.reconciled ? 'success.main' : 'error.main' }}>{money(g.difference)}</TableCell>
      </TableRow>
      <TableRow>
        <TableCell colSpan={5} sx={{ p: 0, borderBottom: open ? undefined : 'none' }}>
          <Collapse in={open} unmountOnExit>
            <Table size="small" aria-label={`Details of ${g.title}`}>
              <TableBody>
                {g.types.map((t) => (
                  <TableRow key={`t${t.slc}/${t.slt}`}>
                    <TableCell sx={sub}>Members&apos; accounts · type {t.slc}/{t.slt} {t.name}</TableCell>
                    <TableCell align="right" sx={{ ...sub, ...tabular, width: 160 }}>{money(t.total)}</TableCell>
                    <TableCell sx={{ ...sub, width: 160 }} />
                    <TableCell sx={{ ...sub, width: 160 }} />
                  </TableRow>
                ))}
                {g.accounts.map((a) => (
                  <TableRow key={`a${a.account}`}>
                    <TableCell sx={sub}>Control account · {a.account} {a.name}</TableCell>
                    <TableCell sx={{ ...sub, width: 160 }} />
                    <TableCell align="right" sx={{ ...sub, ...tabular, width: 160 }}>{money(a.balance)}</TableCell>
                    <TableCell sx={{ ...sub, width: 160 }} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Collapse>
        </TableCell>
      </TableRow>
    </Fragment>
  )
}

/**
 * SL reconciliation in its report window (Reports > Accounting > SL reconciliation, Run report): each group of member account types against its control accounts,
 * differences first, each group opening to its types and accounts. A run adds up the whole member ledger and takes minutes, so one from the last ten minutes is shown
 * again; Refresh adds it all up anew.
 */
export default function ReconWindow({ branch, asOf }: { branch: number; asOf: string }) {
  const [runs, setRuns] = useState(0)
  const run = useQuery({ queryKey: ['sl-reconciliation', branch, asOf, runs], queryFn: () => getSlReconciliation(branch, asOf, runs > 0), staleTime: Infinity, retry: false })
  const r = run.data
  const csv = () => {
    if (!r) return
    void saveDownload(`sl-reconciliation-${r.asOf}.csv`, '\uFEFF' + reconCsv(r), { type: 'text/csv;charset=utf-8' }).catch(notifyError)
    void logExport('REPORT', 'sl-reconciliation', r.groups.length)
  }
  return (
    <ReportWindowFrame title="SL reconciliation" ready={!!r} onRefresh={() => setRuns((n) => n + 1)} refreshing={run.isFetching}
      lines={[`As of ${asOf} · branch ${branch}`, r && `Run by ${r.ranBy} on ${r.ranAt.replace('T', ' ')}${r.kept ? ' (shown again from a run in the last ten minutes)' : ''}`]}
      actions={<>
        <FileButtons save={(kind) => downloadReport('sl-reconciliation', { branchCode: String(branch), asOf }, kind, `sl-reconciliation-${asOf}`)} />
        <Button size="small" startIcon={<FiDownload />} onClick={csv}>CSV</Button>
      </>}>
      {run.isLoading && (
        <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 3 }}>
          <CircularProgress size={18} />
          <Typography color="text.secondary">Adding up every member&apos;s ledger and the control accounts. This takes a few minutes; you can carry on in the main window.</Typography>
        </Box>
      )}
      <LoadingBlock q={{ ...run, isLoading: false }} what="the reconciliation" />
      {r && (
        <Box>
          {r.groups.length === 0 ? (
            <Typography color="text.secondary">No member account type of this branch posts to the chart, so there is nothing to reconcile.</Typography>
          ) : (
            <>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
                {r.unreconciled === 0
                  ? <Chip color="success" icon={<FiCheckCircle />} label={r.groups.length === 1 ? 'The group reconciles' : `All ${r.groups.length} groups reconcile`} />
                  : <Chip color="error" icon={<FiAlertTriangle />} label={`${r.unreconciled} of ${r.groups.length} group${r.groups.length === 1 ? '' : 's'} ${r.unreconciled === 1 ? 'does' : 'do'} not reconcile`} />}
                {r.unreconciled > 0 && <Typography sx={{ ...tabular }}>Differences add up to {money(r.totalDifference)}</Typography>}
              </Box>
              <Table size="small" aria-label="SL reconciliation">
                <TableHead>
                  <TableRow>
                    <TableCell />
                    <TableCell sx={{ fontWeight: 700 }}>Group</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700, width: 160 }}>Members (SL)</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700, width: 160 }}>Ledger (GL)</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700, width: 160 }}>Difference</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>{r.groups.map((g) => <GroupRows key={g.title + g.accounts.map((a) => a.account).join()} g={g} />)}</TableBody>
              </Table>
              <Typography variant="body2" sx={{ mt: 1.5 }} color="text.secondary">
                Liabilities and equity (savings, share capital, payables) are shown as positive credit balances. Difference = ledger less members.
              </Typography>
            </>
          )}
        </Box>
      )}
    </ReportWindowFrame>
  )
}

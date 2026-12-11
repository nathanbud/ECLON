import { Box, Button, List, ListItemButton, ListItemText, ListSubheader, Stack, TextField, Typography } from '@mui/material'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { listReports, logExport, runReport, type ReportColumn, type ReportInfo, type ReportResult } from './api'
import type { View } from './Dashboard'
import { appBackground, glass } from './glass'
import { useMe } from './session'
import ReceivablesAging from './reports/ReceivablesAging'
import SlReconciliation from './reports/SlReconciliation'
import PortfolioAtRisk from './reports/PortfolioAtRisk'
import { notifyError } from './ui/notices'
import { DataGrid } from './ui/DataGrid'
import type { GridColumn } from './ui/gridRules'
import { Loading } from './ui/Loading'
import { ScreenTitle } from './appleUi'

/** Reports with a screen of their own, listed above the others (the tab name is how the menu opens one). */
const AGING = 'aging'
const RECONCILIATION = 'sl-reconciliation'
const PAR = 'par'
const OWN = [AGING, PAR, RECONCILIATION]

type Row = (string | number | null)[]

/** A report's table in the app's data grid: sort, search, choose and resize columns, CSV of what is on screen, header and totals in view while it scrolls. */
function ResultTable({ r }: { r: ReportResult }) {
  const { columns: cols, rows, totals } = r.table
  const columns = useMemo<GridColumn<Row>[]>(() => cols.map((c: ReportColumn, j) => ({ key: c.key, label: c.label, type: c.type, value: (row: Row) => row[j] })), [cols])
  const footer = useMemo(() => (totals ? Object.fromEntries(cols.map((c, j) => [c.key, totals[j]])) : null), [cols, totals])
  return (
    <Box id="report-result">
      <DataGrid rows={rows} columns={columns} rowKey={(_, i) => String(i)} label={r.info.title} maxHeight={560} totals={footer} storageKey={`report:${r.info.id}`}
        exportName={r.info.id} exportTitle={[r.info.title, `Run by ${r.ranBy} on ${r.ranAt.replace('T', ' ').slice(0, 19)}`]} onExport={(_, n) => { void logExport('REPORT', r.info.id, n) }} emptyText="Nothing to show for these choices." />
      {r.table.note && <Typography sx={{ mt: 1.5 }} color="text.secondary">{r.table.note}</Typography>}
      <Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">Run by {r.ranBy} on {r.ranAt.replace('T', ' ')}</Typography>
    </Box>
  )
}

/**
 * Reports (guide phase 20): the membership, loan, accounting, inventory and POS reports a person's roles allow. Each report says what it asks for, the screen builds the form,
 * shows the table, and can print it or save it as a CSV file for a spreadsheet. Running a report is written to the audit log.
 */
export default function ReportsPage({ onOpen, initialTab }: { onOpen: (v: View) => void; initialTab?: string | null }) {
  const me = useMe()
  // the reports with a screen of their own read the books: accountants, administrators and auditors
  const accountant = me.admin || me.roles.some((r) => ['ACCOUNTANT', 'AUDITOR'].includes(r.replace('ROLE_', '')))
  const list = useQuery({ queryKey: ['reports'], queryFn: listReports })
  const [picked, setPicked] = useState<ReportInfo | null>(null)
  const [own, setOwn] = useState<string | null>(accountant && initialTab && OWN.includes(initialTab) ? initialTab : null)
  const [values, setValues] = useState<Record<string, string>>({})
  const run = useMutation({ mutationFn: () => runReport(picked!.id, values), onError: (e) => notifyError((e as Error).message) })
  const groups = [...new Set((list.data ?? []).map((r) => r.group))]

  const pick = (r: ReportInfo) => {
    setPicked(r)
    setOwn(null)
    setValues(Object.fromEntries(r.params.map((p) => [p.name, p.defaultValue])))
    run.reset()
  }
  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1350, mx: 'auto', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '300px 1fr' }, gap: 2, alignItems: 'start' }}>
        <Box sx={(t) => ({ p: 1, ...glass(t) })} className="no-print">
          {accountant && <Button fullWidth sx={{ justifyContent: 'flex-start', mb: 1 }} onClick={() => onOpen('accounting')}>Trial balance, statements, periods →</Button>}
          {list.isLoading && <Loading what="the reports" />}
          {list.data?.length === 0 && <Typography sx={{ p: 1 }} color="text.secondary">No reports are open to your roles.</Typography>}
          <List dense disablePadding>
            {accountant && (
              <Box>
                <ListSubheader disableSticky sx={{ background: 'transparent', lineHeight: '30px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', fontSize: 12 }}>Receivables</ListSubheader>
                <ListItemButton selected={own === AGING} onClick={() => { setOwn(AGING); setPicked(null) }}>
                  <ListItemText primary="Aging of receivables" secondary="PAR or maturity, grouped and filtered" slotProps={{ secondary: { sx: { fontSize: 12 } } }} />
                </ListItemButton>
                <ListItemButton selected={own === PAR} onClick={() => { setOwn(PAR); setPicked(null) }}>
                  <ListItemText primary="Portfolio at Risk" secondary="PAR, aging and allowance (CDA MC 2024-07)" slotProps={{ secondary: { sx: { fontSize: 12 } } }} />
                </ListItemButton>
                <ListSubheader disableSticky sx={{ background: 'transparent', lineHeight: '30px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', fontSize: 12 }}>Accounting</ListSubheader>
                <ListItemButton selected={own === RECONCILIATION} onClick={() => { setOwn(RECONCILIATION); setPicked(null) }}>
                  <ListItemText primary="SL reconciliation" secondary="Control accounts against the members' accounts" slotProps={{ secondary: { sx: { fontSize: 12 } } }} />
                </ListItemButton>
              </Box>
            )}
            {groups.map((g) => (
              <Box key={g}>
                <ListSubheader disableSticky sx={{ background: 'transparent', lineHeight: '30px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', fontSize: 12 }}>{g}</ListSubheader>
                {(list.data ?? []).filter((r) => r.group === g).map((r) => (
                  <ListItemButton key={r.id} selected={picked?.id === r.id} onClick={() => pick(r)}><ListItemText primary={r.title} /></ListItemButton>
                ))}
              </Box>
            ))}
          </List>
        </Box>
        <Box sx={(t) => ({ p: 2, minHeight: 300, ...glass(t) })}>
          {own === AGING && <ReceivablesAging />}
          {own === PAR && <PortfolioAtRisk />}
          {own === RECONCILIATION && <SlReconciliation />}
          {!picked && !own && <Typography color="text.secondary">Choose a report on the left.</Typography>}
          {picked && (
            <>
              <ScreenTitle title={picked.title} sx={{ mb: 1.5 }}>{picked.description}</ScreenTitle>
              <Stack direction="row" spacing={1.5} sx={{ mb: 1.5, flexWrap: 'wrap', rowGap: 1.5, alignItems: 'flex-start' }} className="no-print">
                {picked.params.map((p) => (
                  <TextField key={p.name} size="small" label={p.label} type={p.type === 'date' ? 'date' : 'text'} value={values[p.name] ?? ''} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })}
                    slotProps={p.type === 'date' ? { inputLabel: { shrink: true } } : undefined} sx={{ width: p.type === 'date' ? 170 : 220 }} />
                ))}
                <Button variant="contained" sx={{ mt: 0.25 }} disabled={run.isPending} onClick={() => { run.mutate() }}>Run</Button>
                {run.data && <Button sx={{ mt: 0.25 }} onClick={() => window.print()}>Print</Button>}
              </Stack>
              {run.isPending && <><Loading what="the report" /><Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">Loan reports read the whole loan ledger and can take 10 to 30 seconds.</Typography></>}
              {run.data && <ResultTable r={run.data} />}
            </>
          )}
        </Box>
      </Box>
    </Box>
  )
}

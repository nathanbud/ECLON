import { Box, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import { FiAlertTriangle, FiCheckCircle } from 'react-icons/fi'
import type { ParLoan, ParRatio, ParResult, PortfolioAtRisk as Result } from '../api/par'
import { logExport } from '../api/privacy'
import { AboutNote } from '../appleUi'
import { RADIUS } from '../theme'
import { DataGrid } from '../ui/DataGrid'
import { money, nameCase, tabular } from '../ui/format'
import type { GridColumn } from '../ui/gridRules'
import { bucketColor } from './ReceivablesAging'

/** The Portfolio at Risk report's parts, shown in its tabs and each in a window of its own (`ParWindow`). */

const pct = (n: number) => `${n.toFixed(2)}%`
const head = { fontWeight: 700 } as const
const num = { ...tabular, whiteSpace: 'nowrap' } as const

/** The loan lists (past-due, DOSRI over 60 days) in the app's data grid. */
const LOAN_COLUMNS: GridColumn<ParLoan>[] = [
  { key: 'name', label: 'Member', width: 250, value: (l) => nameCase(l.name),
    render: (l) => <>{nameCase(l.name)}{l.dosri && <Chip size="small" variant="outlined" color="warning" label={`DOSRI: ${l.dosri}`} sx={{ ml: 1 }} />}</> },
  { key: 'clientId', label: 'Member ID', type: 'text', width: 100, value: (l) => String(l.clientId) },
  { key: 'type', label: 'Loan type', width: 180, value: (l) => l.typeName },
  { key: 'ref', label: 'Reference', width: 100, value: (l) => String(l.refNo) },
  { key: 'outstanding', label: 'Outstanding', type: 'money', sum: true, value: (l) => l.outstanding },
  { key: 'pastDue', label: 'Past-due principal', type: 'money', sum: true, value: (l) => l.pastDuePrincipal },
  { key: 'days', label: 'Days late', type: 'number', value: (l) => l.daysPastDue },
  { key: 'since', label: 'Late since', type: 'date', value: (l) => l.pastDueSince },
  { key: 'bucket', label: 'Age', width: 100, value: (l) => (l.bucket === 'OVER-365' ? 'Over 365' : l.bucket) },
  { key: 'dosri', label: 'DOSRI', width: 140, hidden: true, value: (l) => l.dosri },
]

const TYPE_COLUMNS: GridColumn<ParResult['types'][number]>[] = [
  { key: 'name', label: 'Loan type', width: 220, value: (t) => t.name },
  { key: 'loans', label: 'Loans', type: 'number', sum: true, value: (t) => t.ratio.loans },
  { key: 'outstanding', label: 'Outstanding', type: 'money', sum: true, value: (t) => t.ratio.outstanding },
  { key: 'pastDueLoans', label: 'Past-due loans', type: 'number', sum: true, value: (t) => t.ratio.pastDueLoans },
  { key: 'par1', label: 'PAR', type: 'money', sum: true, value: (t) => t.ratio.par1 },
  { key: 'par1Ratio', label: 'PAR %', type: 'percent', value: (t) => t.ratio.par1Ratio },
  { key: 'par30', label: 'PAR 30', type: 'money', sum: true, value: (t) => t.ratio.par30 },
  { key: 'par30Ratio', label: 'PAR 30 %', type: 'percent', value: (t) => t.ratio.par30Ratio },
]

const loanKey = (l: ParLoan) => `${l.clientId}/${l.typeCode}/${l.refNo}`

function RatioCells({ r }: { r: ParRatio }) {
  return (
    <>
      <TableCell align="right" sx={num}>{r.loans.toLocaleString()}</TableCell>
      <TableCell align="right" sx={num}>{money(r.outstanding)}</TableCell>
      <TableCell align="right" sx={num}>{r.pastDueLoans.toLocaleString()}</TableCell>
      <TableCell align="right" sx={num}>{money(r.par1)}</TableCell>
      <TableCell align="right" sx={{ ...num, fontWeight: 600 }}>{pct(r.par1Ratio)}</TableCell>
      <TableCell align="right" sx={num}>{money(r.par30)}</TableCell>
      <TableCell align="right" sx={{ ...num, fontWeight: 600 }}>{pct(r.par30Ratio)}</TableCell>
    </>
  )
}

export function AgeView({ r }: { r: Result }) {
  const x = r.result
  return (
        <TableContainer>
          <Table size="small" aria-label="Portfolio by age">
            <TableHead>
              <TableRow>
                <TableCell sx={head}>Age</TableCell>
                <TableCell sx={head} align="right">Loans</TableCell>
                <TableCell sx={head} align="right">Outstanding</TableCell>
                <TableCell sx={head} align="right">Share</TableCell>
                <TableCell sx={head} align="right">Allowance rate</TableCell>
                <TableCell sx={head} align="right">Allowance needed</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {x.buckets.map((b, i) => (
                <TableRow key={b.bucket} hover>
                  <TableCell>
                    <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                      <Box aria-hidden sx={(t) => ({ width: 10, height: 10, borderRadius: `${RADIUS}px`, bgcolor: bucketColor(t, i), flexShrink: 0, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' })} />
                      {b.label}
                    </Stack>
                  </TableCell>
                  <TableCell align="right" sx={num}>{b.loans.toLocaleString()}</TableCell>
                  <TableCell align="right" sx={num}>{money(b.outstanding)}</TableCell>
                  <TableCell align="right" sx={num}>{pct(b.share)}</TableCell>
                  <TableCell align="right" sx={num}>{b.rate == null ? '' : `${b.rate}%`}</TableCell>
                  <TableCell align="right" sx={num}>{b.allowance == null ? '' : money(b.allowance)}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell sx={{ fontWeight: 700 }}>Total</TableCell>
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{x.total.loans.toLocaleString()}</TableCell>
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{money(x.total.outstanding)}</TableCell>
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{x.total.loans ? '100.00%' : ''}</TableCell>
                <TableCell />
                <TableCell align="right" sx={{ ...num, fontWeight: 700 }}>{money(x.allowanceRequired)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </TableContainer>
  )
}

export function TypesView({ r, maxHeight }: { r: Result; maxHeight?: number }) {
  const x = r.result
  return (
        <DataGrid rows={x.types} columns={TYPE_COLUMNS} rowKey={(t) => String(t.typeCode)} label="Portfolio at risk by loan type" maxHeight={maxHeight ?? 360} search={x.types.length > 8}
          storageKey="par:types" emptyText="No open loans on this date."
          exportName={`par-by-loan-type-${r.asOf}`} exportTitle={['Portfolio at risk by loan type', `As of ${r.asOf} · branch ${r.branchCode}`]} onExport={(_, n) => { void logExport('REPORT', 'portfolio-at-risk', n) }} />
  )
}

export function DosriView({ r }: { r: Result }) {
  const x = r.result
  return (
    <>
        <Table size="small" aria-label="DOSRI portfolio at risk">
          <TableHead>
            <TableRow>
              <TableCell sx={head}>DOSRI</TableCell>
              <TableCell sx={head} align="right">Loans</TableCell>
              <TableCell sx={head} align="right">Outstanding</TableCell>
              <TableCell sx={head} align="right">Past-due loans</TableCell>
              <TableCell sx={head} align="right">PAR</TableCell>
              <TableCell sx={head} align="right">PAR %</TableCell>
              <TableCell sx={head} align="right">PAR 30</TableCell>
              <TableCell sx={head} align="right">PAR 30 %</TableCell>
            </TableRow>
          </TableHead>
          <TableBody><TableRow><TableCell>All DOSRI loans</TableCell><RatioCells r={x.dosri.ratio} /></TableRow></TableBody>
        </Table>
        <Box sx={{ mt: 1.25, display: 'flex', alignItems: 'center', gap: 1 }}>
          {x.dosri.over60.length === 0
            ? <Chip color="success" icon={<FiCheckCircle />} label="No DOSRI loan is more than 60 days late" />
            : <Chip color="error" icon={<FiAlertTriangle />} label={`${x.dosri.over60.length} DOSRI loan${x.dosri.over60.length === 1 ? ' is' : 's are'} more than 60 days late`} />}
          <AboutNote label="About the 60 days">
            CDA MC 2024-07, Article IV section 1.4: when an officer&apos;s delinquency is greater than 60 days, the Board of Directors must suspend the officer&apos;s duties until it is remedied.
          </AboutNote>
        </Box>
        {x.dosri.over60.length > 0 && <Box sx={{ mt: 1 }}><DataGrid rows={x.dosri.over60} columns={LOAN_COLUMNS} rowKey={loanKey} label="DOSRI loans more than 60 days late" maxHeight={300} search={false} storageKey="par:loans"
          exportName={`dosri-over-60-days-${r.asOf}`} exportTitle={['DOSRI loans more than 60 days late', `As of ${r.asOf} · branch ${r.branchCode}`]} onExport={(_, n) => { void logExport('REPORT', 'portfolio-at-risk', n) }} /></Box>}
    </>
  )
}

export function PastDueView({ r, maxHeight }: { r: Result; maxHeight?: number }) {
  const x = r.result
  return x.pastDue.length === 0
    ? <Typography color="text.secondary">No loan has a missed payment on this date.</Typography>
    : <DataGrid rows={x.pastDue} columns={LOAN_COLUMNS} rowKey={loanKey} label="Past-due loans" maxHeight={maxHeight ?? 480} storageKey="par:loans"
        exportName={`past-due-loans-${r.asOf}`} exportTitle={['Past-due loans', `As of ${r.asOf} · branch ${r.branchCode}`]} onExport={(_, n) => { void logExport('REPORT', 'portfolio-at-risk', n) }} />
}

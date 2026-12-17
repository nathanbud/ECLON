import { Button, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { FiDownload } from 'react-icons/fi'
import { downloadReport, logExport, runReport, type ReportColumn, type ReportInfo, type ReportResult } from '../../api'
import { DataGrid } from '../../ui/DataGrid'
import { saveDownload } from '../../ui/download'
import { notifyError } from '../../ui/notices'
import type { GridColumn } from '../../ui/gridRules'
import { LoadingBlock } from '../../ui/Loading'
import FileButtons from './FileButtons'
import { reportCsv } from './reportCsv'
import ReportWindowFrame from './ReportWindowFrame'
import type { ReportWindowRequest } from './route'

type Row = (string | number | null)[]

/** The choices of a run as the form names them ("From: 2026-03-01 · To: 2026-03-31"), the blank ones left out; as the server writes them in its files. */
function choicesOf(info: ReportInfo, params: Record<string, string>): string {
  return info.params.filter((p) => params[p.name]?.trim()).map((p) => `${p.label.replace(' (optional)', '')}: ${params[p.name].trim()}`).join(' · ')
}

/** A report's table in the app's data grid: sort, search, choose and resize columns, header and totals in view while it scrolls (its files are the window's). */
function ResultTable({ r }: { r: ReportResult }) {
  const { columns: cols, rows, totals } = r.table
  const columns = useMemo<GridColumn<Row>[]>(() => cols.map((c: ReportColumn, j) => ({ key: c.key, label: c.label, type: c.type, value: (row: Row) => row[j] })), [cols])
  const footer = useMemo(() => (totals ? Object.fromEntries(cols.map((c, j) => [c.key, totals[j]])) : null), [cols, totals])
  return (
    <>
      <DataGrid rows={rows} columns={columns} rowKey={(_, i) => String(i)} label={r.info.title} maxHeight={560} totals={footer} storageKey={`report:${r.info.id}`}
        emptyText="Nothing to show for these choices." />
      {r.table.note && <Typography sx={{ mt: 1.5 }} color="text.secondary">{r.table.note}</Typography>}
    </>
  )
}

/** One of the framework's reports (Reports > any group) in its window: runs with the choices it was opened with, shows the table, saves it as Excel, PDF or CSV. */
export default function ServerReportWindow({ req }: { req: Extract<ReportWindowRequest, { kind: 'server' }> }) {
  const run = useQuery({ queryKey: ['report', req.id, req.params], queryFn: () => runReport(req.id, req.params), staleTime: Infinity, retry: false })
  const r = run.data
  const choices = r ? choicesOf(r.info, req.params) : ''
  const csv = () => {
    if (!r) return
    void saveDownload(`${req.id}.csv`, '\uFEFF' + reportCsv(r, choices), { type: 'text/csv;charset=utf-8' }).catch(notifyError)
    void logExport('REPORT', req.id, r.table.rows.length)
  }
  return (
    <ReportWindowFrame title={req.title} ready={!!r} onRefresh={() => { void run.refetch() }} refreshing={run.isFetching}
      lines={[choices, r && `${r.table.rows.length} ${r.table.rows.length === 1 ? 'row' : 'rows'} · run by ${r.ranBy} on ${r.ranAt.replace('T', ' ').slice(0, 19)}`]}
      actions={<>
        <FileButtons save={(kind) => downloadReport(req.id, req.params, kind)} />
        <Button size="small" startIcon={<FiDownload />} onClick={csv}>CSV</Button>
      </>}>
      <LoadingBlock q={run} what="the report" />
      {r && <ResultTable r={r} />}
    </ReportWindowFrame>
  )
}

import { Box, Button, IconButton, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography, alpha, type Theme } from '@mui/material'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { FiChevronDown, FiChevronRight, FiDownload, FiFileText, FiGrid, FiPrinter, FiRefreshCw } from 'react-icons/fi'
import { logExport } from '../api/privacy'
import { downloadListing, runListing, type ListingResult } from '../api/transactionListing'
import { appBackground, glass, printPlain } from '../glass'
import { Alert } from '../ui/Alert'
import { saveDownload } from '../ui/download'
import { money } from '../ui/format'
import { LoadingBlock } from '../ui/Loading'
import { notifyError } from '../ui/notices'
import { groupIndexes, visible } from './aging'
import { listingCsv, listingRows, readListingForm, toListingRequest, type ListingForm as Form, type ListingRow } from './listing'

/** Rows drawn at once; the rest wait for Show all. */
const ROW_LIMIT = 1500
const tabular = { fontVariantNumeric: 'tabular-nums' } as const
const dash = (n: number) => (n === 0 ? '–' : money(n))

/**
 * The transaction listing's result in a window of its own, opened by Run report (Reports > Transactions > Transaction listing) with the choices in its address.
 * It runs the report itself (audited like any run) and can be refreshed; it asks the main window for the sign-in and closes when the main window signs out.
 */
export default function ListingWindow() {
  const form = useMemo(() => readListingForm(window.location.hash), [])
  const run = useQuery({ queryKey: ['transaction-listing', form], queryFn: () => runListing(toListingRequest(form!)), enabled: !!form, staleTime: Infinity, retry: false })
  const [folded, setFolded] = useState<Set<number>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const rows = useMemo(() => (run.data && form ? listingRows(run.data.lines, form.groupBy, form.totalsOnly) : []), [run.data, form])
  useEffect(() => { document.title = form ? `${form.title} (${form.from} to ${form.to})` : 'Transaction listing' }, [form])

  return (
    <Box component="main" sx={(t) => ({ minHeight: '100%', p: 2, display: 'flex', flexDirection: 'column', gap: 1.5, background: appBackground(t), ...printPlain })}>
      {!form
        ? <Alert severity="error">This window was opened without the report&apos;s choices. Close it and press Run report again in Reports &gt; Transaction listing.</Alert>
        : (
          <>
            <Box className="no-print" sx={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button startIcon={<FiRefreshCw />} disabled={run.isFetching} onClick={() => { setFolded(new Set()); setShowAll(false); void run.refetch() }}>
                {run.isFetching && run.data ? 'Running…' : 'Refresh'}
              </Button>
            </Box>
            <Box sx={(t) => ({ flex: 1, minHeight: 0, overflow: 'auto', p: 1.5, ...glass(t), ...printPlain })}>
              <LoadingBlock q={run} what="the transaction listing" />
              {run.data && <Result r={run.data} rows={rows} form={form} folded={folded} setFolded={setFolded} showAll={showAll} onShowAll={() => setShowAll(true)} />}
            </Box>
          </>
        )}
    </Box>
  )
}

function Result({ r, rows, form, folded, setFolded, showAll, onShowAll }: {
  r: ListingResult; rows: ListingRow[]; form: Form; folded: Set<number>; setFolded: (s: Set<number>) => void; showAll: boolean; onShowAll: () => void
}) {
  const shown = useMemo(() => visible(rows, folded), [rows, folded])
  const drawn = showAll ? shown : shown.slice(0, ROW_LIMIT)
  const groups = groupIndexes(rows)
  const total = rows[rows.length - 1]
  const lines = !form.totalsOnly
  const explain = form.showExplanation && lines
  const cols = lines ? 9 + (explain ? 1 : 0) : 4
  const groupNames = form.groupLabels
  const note = `${r.from} to ${r.to}${groupNames.length ? ` · grouped by ${groupNames.join(' › ')}` : ''}${r.cut ? ` · only the first ${r.lines.length.toLocaleString()} lines; choose a shorter period or fewer types` : ''}`
  const toggle = (i: number) => {
    const next = new Set(folded)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setFolded(next)
  }
  // Excel and PDF come from the server, which reads the lines again for the same choices and groups them as here
  const file = useMutation({
    onError: notifyError, meta: { done: (name: unknown) => `Saved ${String(name)}` },
    mutationFn: (kind: 'xlsx' | 'pdf') => downloadListing(toListingRequest(form), { title: form.title, groupBy: form.groupBy, totalsOnly: form.totalsOnly, showExplanation: form.showExplanation }, kind),
  })
  const csv = () => {
    void saveDownload(`transaction-listing-${r.from}-${r.to}.csv`, '\uFEFF' + listingCsv(form.title, note, rows, explain), { type: 'text/csv;charset=utf-8' }).catch(notifyError)
    void logExport('REPORT', 'transaction-listing', r.lines.length)
  }

  return (
    <Box id="report-result">
      <Typography variant="h6" sx={{ textAlign: 'center' }}>{form.title}</Typography>
      <Typography sx={{ mb: 1.5, textAlign: 'center' }} color="text.secondary">{note}</Typography>
      {r.cut && <Alert severity="warning" sx={{ mb: 1.5 }}>Only the first {r.lines.length.toLocaleString()} lines were read, so the totals are short. Choose a shorter period or fewer types.</Alert>}

      <Stack className="no-print" direction="row" sx={{ gap: 1, mb: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        {groups.length > 0 && <Button size="small" onClick={() => setFolded(new Set())}>Open all groups</Button>}
        {groups.length > 0 && <Button size="small" onClick={() => setFolded(new Set(groupIndexes(rows, 0)))}>Close all groups</Button>}
        <Box sx={{ flex: 1 }} />
        <Button size="small" startIcon={<FiGrid />} disabled={file.isPending} onClick={() => file.mutate('xlsx')}>{file.isPending && file.variables === 'xlsx' ? 'Making Excel…' : 'Excel'}</Button>
        <Button size="small" startIcon={<FiFileText />} disabled={file.isPending} onClick={() => file.mutate('pdf')}>{file.isPending && file.variables === 'pdf' ? 'Making PDF…' : 'PDF'}</Button>
        <Button size="small" startIcon={<FiDownload />} onClick={csv}>CSV</Button>
        <Button size="small" startIcon={<FiPrinter />} onClick={() => window.print()}>Print</Button>
      </Stack>

      <TableContainer sx={{ maxHeight: '70vh', border: 1, borderColor: 'divider', borderRadius: 2, '@media print': { maxHeight: 'none', overflow: 'visible', border: 0 } }}>
        <Table size="small" stickyHeader aria-label={form.title}>
          <TableHead>
            <TableRow>
              {lines ? <>
                <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Type</TableCell>
                <TableCell align="right" sx={{ fontWeight: 700 }}>Ctrl no.</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>Member</TableCell>
                <TableCell sx={{ fontWeight: 700 }}>GL account</TableCell>
                {explain && <TableCell sx={{ fontWeight: 700 }}>Explanation</TableCell>}
              </> : <TableCell sx={{ fontWeight: 700, minWidth: 260 }}>{groupNames.join(' › ') || 'Lines'}</TableCell>}
              {!lines && <TableCell align="right" sx={{ fontWeight: 700 }}>Lines</TableCell>}
              <TableCell align="right" sx={{ fontWeight: 700 }}>Debit</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700 }}>Credit</TableCell>
              {lines && <>
                <TableCell sx={{ fontWeight: 700 }}>Tag</TableCell>
                <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>Encoded / approved / posted</TableCell>
              </>}
            </TableRow>
          </TableHead>
          <TableBody>
            {drawn.map((i) => <ListingTableRow key={i} row={rows[i]} index={i} open={!folded.has(i)} onToggle={toggle} lines={lines} explain={explain} cols={cols} />)}
            {total.count === 0 && <TableRow><TableCell colSpan={cols}><Typography color="text.secondary">No ledger line matches these choices.</Typography></TableCell></TableRow>}
            {!showAll && shown.length > ROW_LIMIT && (
              <TableRow className="no-print"><TableCell colSpan={cols}>
                <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
                  <Typography color="text.secondary">Showing {ROW_LIMIT.toLocaleString()} of {shown.length.toLocaleString()} rows. The totals count every line.</Typography>
                  <Button size="small" onClick={onShowAll}>Show all</Button>
                </Stack>
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="body2" sx={{ mt: 1.5, textAlign: 'center' }} color="text.secondary">Run by {r.ranBy} on {r.ranAt.replace('T', ' ')}</Typography>
    </Box>
  )
}

function ListingTableRow({ row, index, open, onToggle, lines, explain, cols }: {
  row: ListingRow; index: number; open: boolean; onToggle: (i: number) => void; lines: boolean; explain: boolean; cols: number
}) {
  const strong = row.kind !== 'line'
  const cellSx = (t: Theme) => ({
    ...tabular,
    fontWeight: strong ? 700 : 400,
    ...(row.kind === 'total' ? { borderTop: `2px solid ${t.palette.divider}`, bgcolor: alpha(t.palette.primary.main, 0.06) } : {}),
    ...(row.kind === 'group' && row.level === 0 ? { bgcolor: alpha(t.palette.text.primary, 0.035) } : {}),
  })
  const amounts = <>
    <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap' })}>{dash(row.debit)}</TableCell>
    <TableCell align="right" sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap' })}>{dash(row.credit)}</TableCell>
  </>
  const l = row.line
  if (l) {
    return (
      <TableRow hover>
        <TableCell sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap', pl: 1 + row.level * 2.5 })}>{l.date}</TableCell>
        <TableCell sx={cellSx}>{l.type}</TableCell>
        <TableCell align="right" sx={cellSx}>{l.ctl}</TableCell>
        <TableCell sx={cellSx}>{l.member}</TableCell>
        <TableCell sx={cellSx}>{l.account}</TableCell>
        {explain && <TableCell sx={cellSx}>{l.explanation}</TableCell>}
        {amounts}
        <TableCell sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap' })}>{l.tag}</TableCell>
        <TableCell sx={(t) => ({ ...cellSx(t), whiteSpace: 'nowrap' })}>{l.people}</TableCell>
      </TableRow>
    )
  }
  const name = (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
      {row.kind === 'group' && lines && (
        <IconButton size="small" className="no-print" onClick={() => onToggle(index)} aria-label={open ? `Close ${row.label}` : `Open ${row.label}`} aria-expanded={open} sx={{ ml: -0.5 }}>
          {open ? <FiChevronDown /> : <FiChevronRight />}
        </IconButton>
      )}
      <Typography sx={{ fontWeight: 700 }}>{row.label}</Typography>
      {lines && <Typography variant="body2" color="text.secondary">· {row.count.toLocaleString()} {row.count === 1 ? 'line' : 'lines'}</Typography>}
    </Stack>
  )
  return (
    <TableRow hover={row.kind !== 'total'}>
      <TableCell colSpan={lines ? cols - 4 : 1} sx={(t) => ({ ...cellSx(t), pl: 1 + row.level * 2.5 })}>{name}</TableCell>
      {!lines && <TableCell align="right" sx={cellSx}>{row.count.toLocaleString()}</TableCell>}
      {amounts}
      {lines && <TableCell colSpan={2} sx={cellSx} />}
    </TableRow>
  )
}

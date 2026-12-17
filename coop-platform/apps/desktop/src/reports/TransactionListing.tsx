import { Autocomplete, Box, Button, Chip, FormControlLabel, IconButton, LinearProgress, MenuItem, Stack, Switch, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Typography, alpha, type Theme } from '@mui/material'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { FiChevronDown, FiChevronRight, FiDownload, FiPrinter, FiX } from 'react-icons/fi'
import { Alert } from '../ui/Alert'
import { getListingOptions, runListing, type ListingCode, type ListingOptions, type ListingRequest, type ListingResult } from '../api/transactionListing'
import { logExport } from '../api/privacy'
import { LoadingBlock } from '../ui/Loading'
import { money } from '../ui/format'
import { notifyError } from '../ui/notices'
import { ScreenTitle } from '../appleUi'
import { saveDownload } from '../ui/download'
import { isListKey } from '../ui/listKey'
import { groupIndexes, visible } from './aging'
import { listingCsv, listingRows, type ListingRow } from './listing'

/** Rows drawn at once; the rest wait for Show all. */
const ROW_LIMIT = 1500
const MAX_GROUPS = 3
const tabular = { fontVariantNumeric: 'tabular-nums' } as const
const dash = (n: number) => (n === 0 ? '–' : money(n))

/**
 * Transaction listing (Reports > Transactions), the old system's TRANSACTION LISTING FILTER ({@code pics/transaction.png}) rebuilt: a period, report title, amount
 * filter, explanation, transaction types, GL accounts and posting tags, up to three nested groupings and Show totals only; then the ledger lines with a total per
 * group that can be folded. Saved as CSV or printed.
 */
export default function TransactionListing() {
  const options = useQuery({ queryKey: ['transaction-listing-options'], queryFn: getListingOptions, staleTime: 5 * 60_000 })
  if (!options.data) return <LoadingBlock q={options} what="the transaction listing choices" />
  return <ListingScreen options={options.data} />
}

interface Form extends ListingRequest {
  title: string
  showExplanation: boolean
  groupBy: string[]
  totalsOnly: boolean
}

function ListingScreen({ options }: { options: ListingOptions }) {
  const [form, setForm] = useState<Form>({
    from: options.from, to: options.to, types: [], accounts: [], tags: [1], amountOp: '<>', amount: 0, explanation: null, encodedBy: [], approvedBy: [], postedBy: [],
    title: 'Transactions listing', showExplanation: false, groupBy: ['type'], totalsOnly: false,
  })
  const [tab, setTab] = useState(0)
  const [folded, setFolded] = useState<Set<number>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const run = useMutation({ mutationFn: runListing, onSuccess: () => { setFolded(new Set()); setShowAll(false) } })
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }))
  // grouping and totals only change the view, not the run, so they apply at once to the result on screen
  const rows = useMemo(() => (run.data ? listingRows(run.data.lines, form.groupBy, form.totalsOnly) : []), [run.data, form.groupBy, form.totalsOnly])
  const go = () => {
    const { title: _t, showExplanation: _s, groupBy: _g, totalsOnly: _o, ...req } = form
    run.mutate(req)
  }

  return (
    <Box>
      <ScreenTitle title="Transaction listing">The ledger lines of a period, filtered and grouped the way you choose, with a total for each group.</ScreenTitle>
      <Box className="no-print" component="form" onSubmit={(e) => { e.preventDefault(); go() }}
        sx={(t) => ({ border: 1, borderColor: 'divider', borderRadius: 2, my: 2, bgcolor: alpha(t.palette.background.paper, 0.5) })}>
        <Stack direction="row" sx={{ alignItems: 'center', borderBottom: 1, borderColor: 'divider', px: 1, gap: 1, flexWrap: 'wrap' }}>
          <Tabs value={tab} onChange={(_, v: number) => setTab(v)} sx={{ flex: 1, minWidth: 0 }} variant="scrollable" scrollButtons={false}>
            <Tab label="General" />
            <Tab label={`Groupings${form.groupBy.length ? ` (${form.groupBy.length})` : ''}`} />
            <Tab label={`User${users(form) ? ` (${users(form)})` : ''}`} />
          </Tabs>
          <FormControlLabel control={<Switch checked={form.totalsOnly} onChange={(e) => set({ totalsOnly: e.target.checked })} />} label="Show totals only" sx={{ mr: 1 }} />
        </Stack>
        <Box sx={{ p: 2 }}>
          {tab === 0 && <GeneralTab form={form} set={set} options={options} />}
          {tab === 1 && <GroupingTab form={form} set={set} options={options} />}
          {tab === 2 && <UserTab form={form} set={set} options={options} />}
        </Box>
        <Stack direction="row" sx={{ gap: 1, px: 2, pb: 2, alignItems: 'center' }}>
          <Button type="submit" variant="contained" disabled={run.isPending}>Run report</Button>
        </Stack>
      </Box>

      {run.error && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => run.reset()}>{(run.error as Error).message}</Alert>}
      {run.isPending && <LinearProgress sx={{ mb: 2 }} />}
      {run.data && !run.isPending && (
        <Result r={run.data} rows={rows} form={form} options={options} folded={folded} setFolded={setFolded} showAll={showAll} onShowAll={() => setShowAll(true)} />
      )}
    </Box>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }} color="text.secondary">{label}</Typography>
      {children}
    </Box>
  )
}

/** A multiple choice of codes, "all" when empty; F2 opens the list, as in the account boxes. */
function Codes({ label, all, options, value, onChange, sep = ' ' }: {
  label: string; all: string; options: ListingCode[]; value: string[]; onChange: (v: string[]) => void; sep?: string
}) {
  const [open, setOpen] = useState(false)
  const chosen = options.filter((o) => value.includes(o.code))
  return (
    <Autocomplete multiple options={options} value={chosen} getOptionLabel={(o) => `${o.code}${sep}${o.name}`} isOptionEqualToValue={(a, b) => a.code === b.code}
      onChange={(_, v) => onChange(v.map((o) => o.code))} disableCloseOnSelect limitTags={4} open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}
      renderInput={(p) => <TextField {...p} label={label} placeholder={chosen.length ? '' : all}
        onKeyDown={(e) => { if (isListKey(e)) { e.preventDefault(); setOpen(true) } }} />} />
  )
}

const users = (f: Form) => f.encodedBy.length + f.approvedBy.length + f.postedBy.length

/** The old screen's User tab: who encoded, who approved and who posted, each any number of users ("42 >> Focasan, Tyerry P."); empty means anyone. */
function UserTab({ form, set, options }: { form: Form; set: (p: Partial<Form>) => void; options: ListingOptions }) {
  const rows: [string, 'encodedBy' | 'approvedBy' | 'postedBy'][] = [['Encoded by', 'encodedBy'], ['Approved by', 'approvedBy'], ['Posted by', 'postedBy']]
  return (
    <Stack sx={{ gap: 2, maxWidth: 860 }}>
      {rows.map(([label, key]) => (
        <Field key={key} label={label}>
          <Codes label="Users" all="Anyone · F2 for the list" sep=" >> " options={options.users} value={form[key].map(String)} onChange={(v) => set({ [key]: v.map(Number) })} />
        </Field>
      ))}
    </Stack>
  )
}

function GeneralTab({ form, set, options }: { form: Form; set: (p: Partial<Form>) => void; options: ListingOptions }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1.4fr)' }, gap: 2.5 }}>
      <Box sx={{ gridColumn: '1 / -1' }}>
        <Field label="Report title">
          <TextField label="Title" value={form.title} onChange={(e) => set({ title: e.target.value })} fullWidth />
        </Field>
      </Box>
      <Stack sx={{ gap: 2 }}>
        <Field label="Cut-off dates">
          <Stack direction="row" sx={{ gap: 1 }}>
            <TextField type="date" label="From" required value={form.from} onChange={(e) => e.target.value && set({ from: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} fullWidth />
            <TextField type="date" label="To" required value={form.to} onChange={(e) => e.target.value && set({ to: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} fullWidth />
          </Stack>
        </Field>
        <Field label="Amount filter">
          <Stack direction="row" sx={{ gap: 1 }}>
            <TextField select label="Amount" value={form.amountOp ?? ''} onChange={(e) => set({ amountOp: e.target.value || null })} sx={{ width: 130 }}>
              <MenuItem value="">Any</MenuItem>
              {options.operators.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
            </TextField>
            <TextField label="Compared with" disabled={!form.amountOp} value={form.amount ?? ''} fullWidth slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              onChange={(e) => { const v = e.target.value.replace(/,/g, '').trim(); set({ amount: v === '' || Number.isNaN(Number(v)) ? null : Number(v) }) }} />
          </Stack>
        </Field>
        <Field label="Explanation">
          <FormControlLabel control={<Switch checked={form.showExplanation} onChange={(e) => set({ showExplanation: e.target.checked })} />} label="Include explanation" />
          <TextField label="Explanation contains" value={form.explanation ?? ''} onChange={(e) => set({ explanation: e.target.value || null })} fullWidth sx={{ mt: 1 }} />
        </Field>
      </Stack>
      <Stack sx={{ gap: 2 }}>
        <Field label="Transaction type">
          <Codes label="Types" all="All types" options={options.types} value={form.types.map(String)} onChange={(v) => set({ types: v.map(Number) })} />
        </Field>
        <Field label="GL account code">
          <Codes label="Accounts" all="All accounts" options={options.accounts} value={form.accounts} onChange={(v) => set({ accounts: v })} />
        </Field>
        <Field label="Posting tag">
          <Autocomplete multiple options={options.tags} value={options.tags.filter((o) => form.tags.includes(Number(o.code)))} getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.code === b.code} onChange={(_, v) => set({ tags: v.map((o) => Number(o.code)) })} disableCloseOnSelect
            renderInput={(p) => <TextField {...p} label="Tags" placeholder={form.tags.length ? '' : 'All tags'} />} />
        </Field>
      </Stack>
    </Box>
  )
}

function GroupingTab({ form, set, options }: { form: Form; set: (p: Partial<Form>) => void; options: ListingOptions }) {
  const label = (k: string) => options.groupings.find((g) => g.key === k)?.label ?? k
  const full = form.groupBy.length >= MAX_GROUPS
  return (
    <Stack sx={{ gap: 2 }}>
      <Field label="Group by (in this order, up to three)">
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', minHeight: 32 }}>
          {form.groupBy.length === 0 && <Typography color="text.secondary">No grouping: one list of lines. Choose below.</Typography>}
          {form.groupBy.map((g, i) => (
            <Chip key={g} color="primary" label={`${i + 1} · ${label(g)}`} onDelete={() => set({ groupBy: form.groupBy.filter((x) => x !== g) })} deleteIcon={<FiX aria-label={`Remove ${label(g)}`} />} />
          ))}
        </Stack>
      </Field>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {options.groupings.filter((g) => !form.groupBy.includes(g.key)).map((g) => (
          <Chip key={g.key} label={g.label} variant="outlined" disabled={full} onClick={() => set({ groupBy: [...form.groupBy, g.key] })} />
        ))}
      </Box>
      {full && <Typography variant="body2" color="text.secondary">Three groupings chosen; remove one to choose another.</Typography>}
    </Stack>
  )
}

function Result({ r, rows, form, options, folded, setFolded, showAll, onShowAll }: {
  r: ListingResult; rows: ListingRow[]; form: Form; options: ListingOptions; folded: Set<number>; setFolded: (s: Set<number>) => void; showAll: boolean; onShowAll: () => void
}) {
  const shown = useMemo(() => visible(rows, folded), [rows, folded])
  const drawn = showAll ? shown : shown.slice(0, ROW_LIMIT)
  const groups = groupIndexes(rows)
  const total = rows[rows.length - 1]
  const lines = !form.totalsOnly
  const explain = form.showExplanation && lines
  const cols = lines ? 9 + (explain ? 1 : 0) : 4
  const groupNames = form.groupBy.map((g) => options.groupings.find((x) => x.key === g)?.label ?? g)
  const note = `${r.from} to ${r.to}${groupNames.length ? ` · grouped by ${groupNames.join(' › ')}` : ''}${r.cut ? ` · only the first ${r.lines.length.toLocaleString()} lines; choose a shorter period or fewer types` : ''}`
  const toggle = (i: number) => {
    const next = new Set(folded)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setFolded(next)
  }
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
      <Typography variant="body2" sx={{ mt: 1.5 }} color="text.secondary">Run by {r.ranBy} on {r.ranAt.replace('T', ' ')}</Typography>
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

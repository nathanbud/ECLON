import { Box, Button, Dialog, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { InfoTip } from './appleUi'
import { searchLoanApplications, type LoanSearch } from './api'
import { openLoanApplicationWindow, openLoanFindWindow } from './detachedWindow'
import { LOAN_COLUMNS } from './loanColumns'
import { LOAN_STATUSES } from './loanSearch'
import { DataGrid } from './ui/DataGrid'
import { LoadingBlock } from './ui/Loading'

/** The filter column: wide enough for From and To side by side. */
const FILTERS_WIDTH = 300


/** A day as yyyy-mm-dd in the computer's own time zone (toISOString would give the UTC day). */
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The filters as they start, and as Clear leaves them: this month so far, the first of the month to today. */
function monthToDate(now = new Date()): LoanSearch {
  return { status: '', number: '', name: '', from: day(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(now) }
}

/**
 * Find loan applications (Loan Module, Ctrl+F): by status, Control No. or Doc No., member name and date range (this month so far to start with), any of them
 * left empty. Search opens the results in a window of their own (LoanFoundWindow) and closes this; only where no window can be opened (a browser that
 * blocks pop-ups) are they shown here, beside the filters. The filters stay while the screen is open.
 */
export function LoanFindDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form, setForm] = useState<LoanSearch>(() => monthToDate())
  const [asked, setAsked] = useState<LoanSearch | null>(null)
  const found = useQuery({ queryKey: ['loan-applications-search', asked], queryFn: () => searchLoanApplications(asked!), enabled: asked != null, retry: false })
  const set = (k: keyof LoanSearch) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  // the window widens only when there are results to show beside the filters
  const wide = asked != null && !!found.data
  const wrongRange = !!form.from && !!form.to && form.from > form.to
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (wrongRange) return
    const s = { ...form, number: form.number.trim(), name: form.name.trim() }
    if (openLoanFindWindow(s)) { setAsked(null); onClose() } else setAsked(s)
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth={wide} maxWidth={wide ? 'lg' : false} aria-label="Find loan applications">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        Find loan applications
        <InfoTip label="How to search">Fill in any of the filters, or none, then press Search (Enter).</InfoTip>
      </DialogTitle>
      <DialogContent>
        {/* waiting and errors at the top, so the window keeps the filters' width */}
        <Box sx={{ maxWidth: wide ? 'none' : FILTERS_WIDTH }}><LoadingBlock q={found} what="the loan applications" /></Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: wide ? `${FILTERS_WIDTH}px minmax(0, 1fr)` : `${FILTERS_WIDTH}px` }, gap: 2.5, alignItems: 'start', pt: 1 }}>
          {/* the filters, one under the other */}
          <Box component="form" onSubmit={submit} aria-label="Filters" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <TextField select size="small" fullWidth label="Status" value={form.status} onChange={set('status')}>
              {LOAN_STATUSES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            <TextField size="small" fullWidth label="Control No. / Doc No." value={form.number} onChange={set('number')} autoFocus slotProps={{ htmlInput: { maxLength: 30 } }} />
            <TextField size="small" fullWidth label="Member name" value={form.name} onChange={set('name')} placeholder="e.g. Dela Cruz Juan" slotProps={{ htmlInput: { maxLength: 80 } }} />
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
              <TextField size="small" fullWidth type="date" label="From" value={form.from} onChange={set('from')} slotProps={{ inputLabel: { shrink: true } }} />
              <TextField size="small" fullWidth type="date" label="To" value={form.to} onChange={set('to')} slotProps={{ inputLabel: { shrink: true } }}
                error={wrongRange} helperText={wrongRange ? 'Before the From date' : undefined} />
            </Box>
            <Button type="submit" variant="contained" fullWidth disabled={wrongRange || found.isFetching}>Search</Button>
            <Box sx={{ display: 'flex', gap: 1, mt: -1 }}>
              <Button color="inherit" fullWidth onClick={() => { setForm(monthToDate()); setAsked(null) }}>Clear</Button>
              <Button variant="outlined" fullWidth onClick={onClose}>Close</Button>
            </Box>
          </Box>
          {wide && <Box sx={{ minWidth: 0 }}>
            {found.data && (
              <>
                {found.data.more && <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Showing the newest {found.data.items.length}. Narrow the filters to see the others.</Typography>}
                <DataGrid rows={found.data.items} columns={LOAN_COLUMNS} rowKey={(r) => String(r.id)} label="Loan applications found" maxHeight={460}
                  storageKey="loan-applications-found" exportName="Loan applications found"
                  onRowClick={(r) => { if (openLoanApplicationWindow({ applicationId: r.id })) onClose() }}
                  rowLabel={(r) => `Open loan application ${r.documentNo} of ${r.clientName ?? `member ${r.clientId}`}`}
                  emptyText="No loan application matches these filters." />
              </>
            )}
          </Box>}
        </Box>
      </DialogContent>
    </Dialog>
  )
}

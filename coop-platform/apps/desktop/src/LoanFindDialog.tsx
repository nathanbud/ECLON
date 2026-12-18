import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { InfoTip } from './appleUi'
import { searchLoanApplications, type LoanSearch } from './api'
import { openLoanApplicationWindow } from './detachedWindow'
import { LOAN_COLUMNS } from './loanColumns'
import { DataGrid } from './ui/DataGrid'
import { LoadingBlock } from './ui/Loading'

const STATUSES = [
  ['', 'Any status'],
  ['new', 'New (to verify)'],
  ['verified', 'Verified (to approve)'],
  ['approved', 'Approved, waiting for release'],
  ['released', 'Released'],
  ['disapproved', 'Disapproved'],
  ['cancelled', 'Cancelled'],
] as const

const EMPTY: LoanSearch = { status: '', number: '', name: '', from: '', to: '' }

/**
 * Find loan applications (Loan Module, Ctrl+F): by status, Control No. or Doc No., member name and date range, any of them left empty. Clicking a result opens the
 * application in its window. The last search stays while the screen is open.
 */
export function LoanFindDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form, setForm] = useState<LoanSearch>(EMPTY)
  const [asked, setAsked] = useState<LoanSearch | null>(null)
  const found = useQuery({ queryKey: ['loan-applications-search', asked], queryFn: () => searchLoanApplications(asked!), enabled: asked != null, retry: false })
  const set = (k: keyof LoanSearch) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const wrongRange = !!form.from && !!form.to && form.from > form.to
  const submit = (e: FormEvent) => { e.preventDefault(); if (!wrongRange) setAsked({ ...form, number: form.number.trim(), name: form.name.trim() }) }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="lg" aria-label="Find loan applications">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        Find loan applications
        <InfoTip label="How to search">Fill in any of the filters, or none, then press Search (Enter).</InfoTip>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '260px minmax(0, 1fr)' }, gap: 2.5, alignItems: 'start', pt: 1 }}>
          {/* the filters, one under the other */}
          <Box component="form" onSubmit={submit} aria-label="Filters" sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <TextField select size="small" fullWidth label="Status" value={form.status} onChange={set('status')}>
              {STATUSES.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            <TextField size="small" fullWidth label="Control No. / Doc No." value={form.number} onChange={set('number')} autoFocus slotProps={{ htmlInput: { maxLength: 30 } }} />
            <TextField size="small" fullWidth label="Member name" value={form.name} onChange={set('name')} placeholder="e.g. Dela Cruz Juan" slotProps={{ htmlInput: { maxLength: 80 } }} />
            <TextField size="small" fullWidth type="date" label="From" value={form.from} onChange={set('from')} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField size="small" fullWidth type="date" label="To" value={form.to} onChange={set('to')} slotProps={{ inputLabel: { shrink: true } }}
              error={wrongRange} helperText={wrongRange ? 'Before the From date' : undefined} />
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button type="submit" variant="contained" fullWidth disabled={wrongRange || found.isFetching}>Search</Button>
              <Button color="inherit" onClick={() => { setForm(EMPTY); setAsked(null) }}>Clear</Button>
            </Box>
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <LoadingBlock q={found} what="the loan applications" />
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
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  )
}

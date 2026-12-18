import { Box, Button, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FiExternalLink, FiRefreshCw, FiX } from 'react-icons/fi'
import { searchLoanApplications, type LoanApplicationItem } from './api'
import { openLoanApplicationWindow } from './detachedWindow'
import { appBackground, glass } from './glass'
import { LOAN_COLUMNS } from './loanColumns'
import { LoanGlTransactions } from './LoanGlTransactions'
import { describeSearch, searchFromQuery } from './loanSearch'
import { DataGrid } from './ui/DataGrid'
import { LoadingBlock } from './ui/Loading'

/** The window's inner height, kept current as it is resized, so the list fills the window. */
function useWindowHeight() {
  const [h, setH] = useState(() => window.innerHeight)
  useEffect(() => {
    const on = () => setH(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return h
}

/**
 * The results of one Find loan applications search (Loan Module, Ctrl+F) in a window of their own, for the filters it was opened with (in its address).
 * It runs the search itself, so Refresh brings it up to date. Clicking a row shows that loan's GL transactions under the list, with Open application to
 * work on it. It asks the main window for the sign-in.
 */
export default function LoanFoundWindow() {
  const [search] = useState(() => searchFromQuery(window.location.hash.split('?')[1] ?? ''))
  const found = useQuery({ queryKey: ['loan-applications-search', search], queryFn: () => searchLoanApplications(search), retry: false })
  const words = describeSearch(search)
  useEffect(() => { document.title = `Loan applications found: ${words}` }, [words])
  const height = useWindowHeight()
  const r = found.data
  const [picked, setPicked] = useState<LoanApplicationItem | null>(null)
  // with a loan picked, the list keeps the upper part and its GL transactions the rest
  const listHeight = picked ? Math.max(180, Math.round((height - 170) * 0.4)) : Math.max(240, height - 170)

  return (
    <Box component="main" sx={(t) => ({ minHeight: '100%', p: 2, display: 'flex', flexDirection: 'column', gap: 1.5, background: appBackground(t) })}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h5" component="h1" noWrap>Loan applications found</Typography>
          <Typography variant="body2" color="text.secondary">
            {words}{r ? ` · ${r.items.length}${r.more ? ', the newest; narrow the filters to see the others' : r.items.length === 1 ? ' application' : ' applications'}` : ''}
          </Typography>
        </Box>
        <Button startIcon={<FiRefreshCw />} disabled={found.isFetching} onClick={() => { void found.refetch() }}>{found.isFetching && r ? 'Searching…' : 'Refresh'}</Button>
      </Box>
      <Box sx={(t) => ({ flex: picked ? 'none' : 1, minHeight: 0, p: 1.5, ...glass(t) })}>
        <LoadingBlock q={found} what="the loan applications" />
        {r && (
          <DataGrid rows={r.items} columns={LOAN_COLUMNS} rowKey={(x) => String(x.id)} label="Loan applications found" maxHeight={listHeight}
            storageKey="loan-applications-found" exportName="Loan applications found"
            onRowClick={(x) => setPicked(x)}
            rowLabel={(x) => `Show the GL transactions of loan application ${x.documentNo} of ${x.clientName ?? `member ${x.clientId}`}`}
            emptyText="No loan application matches these filters." />
        )}
      </Box>
      {picked && (
        <Box component="section" aria-label="GL transactions" sx={(t) => ({ maxHeight: Math.max(220, height - listHeight - 190), overflow: 'auto', p: 1.5, ...glass(t) })}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
            <Typography variant="h6" component="h2" sx={{ flex: 1, minWidth: 0 }} noWrap>
              GL transactions · {picked.documentNo} · {picked.clientName ?? `Member ${picked.clientId}`} · {picked.typeName ?? `Type ${picked.typeCode}`}
            </Typography>
            <Button size="small" startIcon={<FiExternalLink />} onClick={() => { openLoanApplicationWindow({ applicationId: picked.id }) }}>Open application</Button>
            <Button size="small" color="inherit" startIcon={<FiX />} onClick={() => setPicked(null)}>Hide</Button>
          </Box>
          <LoanGlTransactions key={picked.id} applicationId={picked.id} />
        </Box>
      )}
    </Box>
  )
}

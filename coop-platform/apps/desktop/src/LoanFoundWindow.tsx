import { Box, Button, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FiRefreshCw } from 'react-icons/fi'
import { searchLoanApplications } from './api'
import { openLoanApplicationWindow } from './detachedWindow'
import { appBackground, glass } from './glass'
import { LOAN_COLUMNS } from './loanColumns'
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
 * It runs the search itself, so Refresh brings it up to date; clicking a row opens that application. It asks the main window for the sign-in.
 */
export default function LoanFoundWindow() {
  const [search] = useState(() => searchFromQuery(window.location.hash.split('?')[1] ?? ''))
  const found = useQuery({ queryKey: ['loan-applications-search', search], queryFn: () => searchLoanApplications(search), retry: false })
  const words = describeSearch(search)
  useEffect(() => { document.title = `Loan applications found: ${words}` }, [words])
  const height = useWindowHeight()
  const r = found.data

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
      <Box sx={(t) => ({ flex: 1, minHeight: 0, p: 1.5, ...glass(t) })}>
        <LoadingBlock q={found} what="the loan applications" />
        {r && (
          <DataGrid rows={r.items} columns={LOAN_COLUMNS} rowKey={(x) => String(x.id)} label="Loan applications found" maxHeight={Math.max(240, height - 170)}
            storageKey="loan-applications-found" exportName="Loan applications found"
            onRowClick={(x) => { openLoanApplicationWindow({ applicationId: x.id }) }}
            rowLabel={(x) => `Open loan application ${x.documentNo} of ${x.clientName ?? `member ${x.clientId}`}`}
            emptyText="No loan application matches these filters." />
        )}
      </Box>
    </Box>
  )
}

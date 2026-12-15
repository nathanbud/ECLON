import { Box, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { listAudit, type AuditRow } from '../api'
import { card } from '../theme'
import { Pager, Table, type Column } from '../ui/Table'

const COLUMNS: Column<AuditRow>[] = [
  { key: 'at', label: 'When', value: (r) => r.at.slice(0, 19).replace('T', ' ') },
  { key: 'u', label: 'Who', value: (r) => r.username },
  { key: 'a', label: 'What', value: (r) => r.action },
  { key: 'ref', label: 'About', value: (r) => r.entity_ref ?? r.entity },
  { key: 'old', label: 'Before', value: (r) => r.old_value ?? '' },
  { key: 'new', label: 'After', value: (r) => r.new_value ?? '' },
  { key: 'why', label: 'Reason', value: (r) => r.reason ?? '' },
  { key: 'ip', label: 'From', value: (r) => r.ip ?? '' },
]

/** Everything done in the CIC app, newest first. The log cannot be changed or emptied. */
export default function AuditPage() {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const rows = useQuery({ queryKey: ['audit', q, page], queryFn: () => listAudit(q, page) })
  return (
    <Box sx={{ maxWidth: 1300, mx: 'auto', display: 'grid', gap: 2 }}>
      <Typography variant="h4" component="h1">Audit log</Typography>
      <Box sx={{ ...card, p: 2 }}>
        <Box sx={{ display: 'flex', gap: 1, mb: 1.5, alignItems: 'center' }}>
          <TextField label="Search" value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} sx={{ width: 280 }} />
          <Box sx={{ flex: 1 }} />
          <Pager page={page} size={50} total={rows.data?.total ?? 0} onPage={setPage} />
        </Box>
        {rows.data && <Table rows={rows.data.items} columns={COLUMNS} rowKey={(r) => String(r.id)} label="Audit log" maxHeight={640} empty="Nothing recorded." />}
      </Box>
    </Box>
  )
}

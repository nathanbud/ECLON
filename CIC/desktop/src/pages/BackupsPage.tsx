import { Alert, Box, Button, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { FiDownload } from 'react-icons/fi'
import { downloadBackup, getBackups, type Backup } from '../api'
import { sizeText } from '../download'
import { useNotice } from '../notices'
import { card } from '../theme'
import { Table, type Column } from '../ui/Table'

/** The database backups made on the server (one a day), for an administrator to see and to download a copy to keep elsewhere. */
export default function BackupsPage() {
  const note = useNotice()
  const q = useQuery({ queryKey: ['backups'], queryFn: getBackups })
  const columns: Column<Backup>[] = [
    { key: 'at', label: 'Made on', value: (r) => r.at.slice(0, 16).replace('T', ' ') },
    { key: 'name', label: 'File', value: (r) => r.name },
    { key: 'size', label: 'Size', align: 'right', value: (r) => sizeText(r.size) },
    { key: 'get', label: '', align: 'right', value: (r) => <Button size="small" startIcon={<FiDownload />} aria-label={`Download ${r.name}`} onClick={() => downloadBackup(r.name).catch(note.error)}>Download</Button> },
  ]
  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', display: 'grid', gap: 2 }}>
      <Typography variant="h4" component="h1">Backups</Typography>
      {q.error && <Alert severity="error">{(q.error as Error).message}</Alert>}
      {q.data && !q.data.setUp && <Alert severity="info">Backups are made only when the app runs in Docker. This server has none.</Alert>}
      {q.data?.late && <Alert severity="error">{LATE}</Alert>}
      {q.data?.setUp && <>
        <Alert severity="warning">A backup holds every member&apos;s details and is not encrypted. These are on the same computer as the database, so keep a copy on another device, in a locked or encrypted place. Each download is recorded in the audit log.</Alert>
        <Box sx={{ ...card, p: 2 }}>
          <Table rows={q.data.items} columns={columns} rowKey={(r) => r.name} label="Backups" maxHeight={560} empty="No backup yet." />
        </Box>
      </>}
    </Box>
  )
}

export const LATE = 'There is no backup from the last 26 hours. On the server, check that Docker is running and read: docker compose logs backup'

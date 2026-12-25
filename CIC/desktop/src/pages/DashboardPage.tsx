import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { CIC_WORDS, getBackups, getCicKey, getLedger, getSettings, listBatches, listImports, type CicBatch } from '../api'
import { card } from '../theme'
import { Table, type Column } from '../ui/Table'
import { LATE } from './BackupsPage'
import { dayName, focusOf, monthName, monthsOf, type Month } from './months'

export type Go = (to: 'imports' | 'ledger' | 'batches' | 'settings', batchId?: number) => void

const NEXT: Record<Exclude<CicBatch['status'], 'SUBMITTED'>, string> = {
  DRAFT: 'Generate its records from the imported data.',
  GENERATED: 'Check its records.',
  VALIDATED: 'Read what the check found, then make the file final.',
  APPROVED: 'Download the encrypted file for the CIC, then finish with Generate File.',
}

/** Where the monthly submission stands: months that are over without a finished batch, the next step to take, what is missing in the settings, and every month's batch. */
export default function DashboardPage({ admin, go }: { admin: boolean; go: Go }) {
  const imports = useQuery({ queryKey: ['imports'], queryFn: listImports })
  const batches = useQuery({ queryKey: ['batches'], queryFn: listBatches })
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const key = useQuery({ queryKey: ['cic-key'], queryFn: getCicKey })
  const ledger = useQuery({ queryKey: ['ledger'], queryFn: getLedger })
  const backups = useQuery({ queryKey: ['backups'], queryFn: getBackups, enabled: admin })
  const all = [imports, batches, settings, key, ledger]
  const failed = all.find((q) => q.error)
  if (failed) return <Alert severity="error">{(failed.error as Error).message}</Alert>
  if (!imports.data || !batches.data || !settings.data || !key.data || !ledger.data) return null

  const months = monthsOf(new Date(), imports.data, batches.data)
  const late = months.filter((m) => m.ended && !m.done).reverse()
  const m = focusOf(months)
  const name = monthName(m.month)

  const missing = [
    !settings.data.providerCode && 'The provider code is not set, so no submission can be made.',
    !key.data.ready && 'The CIC public key is not set, so the file cannot be encrypted for the CIC.',
    key.data.expired && `The CIC public key expired on ${key.data.expires}.`,
    !settings.data.mappingConfirmed && 'The column mapping is not confirmed, so no file can be made final.',
  ].filter((x) => x !== false && x !== undefined)

  let text: string, action: string, onClick: () => void
  if (m.done) {
    text = 'The submission is finished. Nothing is due now.'; action = 'Open the submission'; onClick = () => go('batches', m.batch?.id)
  } else if (m.batch) {
    const b = m.batch
    text = `Submission ${b.ref} is at ${CIC_WORDS[b.status]}. ${NEXT[b.status as keyof typeof NEXT]}`; action = 'Open the submission'; onClick = () => go('batches', b.id)
  } else if (m.imp) {
    text = `The data is imported (${m.imp.ref}, cut-off ${m.imp.cut_off_date}). Make a submission with that cut-off.`; action = 'Go to Submissions'; onClick = () => go('batches')
  } else if (ledger.data.started) {
    text = `Enter the month's payments and new loans, then make a submission with the cut-off date ${m.end}, on that day or later.`; action = 'Go to Loan ledger'; onClick = () => go('ledger')
  } else {
    text = `Import the cooperative's borrowers and loans as at ${m.end}, on that day or later.`; action = 'Go to Data imports'; onClick = () => go('imports')
  }

  if (!m.done) text += ` The CIC ${m.overdue ? 'needed' : 'needs'} the file by ${dayName(m.due)}.`

  const columns: Column<Month>[] = [
    { key: 'm', label: 'Month', value: (r) => monthName(r.month) },
    { key: 's', label: 'Status', value: (r) => (r.done ? <Chip size="small" color="success" label="Finished" />
      : r.overdue ? <Chip size="small" color="error" label="Late" />
      : r.ended ? <Chip size="small" color="warning" label="Not finished" /> : <Chip size="small" variant="outlined" label="Month still running" />) },
    { key: 'd', label: 'Due at the CIC', value: (r) => r.due },
    { key: 'i', label: 'Month-end import', value: (r) => (r.imp ? `${r.imp.ref} (${r.imp.cut_off_date})` : 'None') },
    { key: 'b', label: 'Month-end submission', value: (r) => (r.batch ? `${r.batch.ref}: ${CIC_WORDS[r.batch.status]}` : 'None') },
    { key: 'e', label: 'With errors', align: 'right', value: (r) => r.batch?.errors.toLocaleString('en-PH') ?? '' },
    { key: 'c', label: 'Correction under way', value: (r) => (r.correction ? `${r.correction.ref}: ${CIC_WORDS[r.correction.status]}` : '') },
  ]

  return (
    <Box sx={{ maxWidth: 1180, mx: 'auto', display: 'grid', gap: 2 }}>
      <Typography variant="h4" component="h1">Dashboard</Typography>
      {late.length > 0 && <Alert severity={late.some((x) => x.overdue) ? 'error' : 'warning'}>
        No finished submission yet for {late.map((x) => `${monthName(x.month)} (${x.overdue ? 'was due' : 'due'} at the CIC by ${dayName(x.due)})`).join(', ')}.
      </Alert>}
      {backups.data?.late && <Alert severity="error">{LATE}</Alert>}
      <Box component="section" aria-labelledby="next-title" sx={{ ...card, p: 2 }}>
        <Typography id="next-title" variant="h5" component="h2" sx={{ mb: 0.5 }}>{m.done ? name : `Next step for ${name}`}</Typography>
        <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="body2" sx={{ flex: '1 1 320px' }}>{text}</Typography>
          <Button variant="contained" onClick={onClick}>{action}</Button>
        </Stack>
      </Box>
      {missing.length > 0 && (
        <Box component="section" aria-labelledby="missing-title" sx={{ ...card, p: 2 }}>
          <Typography id="missing-title" variant="subtitle2" component="h2" sx={{ mb: 0.5 }}>Missing in the settings</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, typography: 'body2' }}>{missing.map((x) => <li key={x}>{x}</li>)}</Box>
          {admin ? <Button size="small" sx={{ mt: 1 }} onClick={() => go('settings')}>Go to Settings</Button>
            : <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>An administrator changes these.</Typography>}
        </Box>
      )}
      <Box component="section" aria-labelledby="months-title" sx={{ ...card, p: 2 }}>
        <Typography id="months-title" variant="subtitle2" component="h2" sx={{ mb: 1 }}>Month by month</Typography>
        <Table rows={months} columns={columns} rowKey={(r) => r.month} label="Months" maxHeight={480} empty="None."
          onRowClick={(r) => { const b = r.correction ?? r.batch; if (b) go('batches', b.id); else go(r.imp ? 'batches' : ledger.data?.started ? 'ledger' : 'imports') }} />
      </Box>
    </Box>
  )
}

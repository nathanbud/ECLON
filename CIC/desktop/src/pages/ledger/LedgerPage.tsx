import { Alert, Box, Button, Stack, Tab, Tabs, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiDownload, FiUpload } from 'react-icons/fi'
import { downloadLedgerTemplate, getLedger, makeMonthImport, uploadPayments, uploadSchedules, type UploadOutcome } from '../../api'
import { useNotice } from '../../notices'
import { card } from '../../theme'
import { Figure } from '../../ui/Table'
import LedgerLoans from './LedgerLoans'
import LedgerMembers from './LedgerMembers'

function Outcome({ r }: { r: UploadOutcome | null }) {
  if (!r) return null
  return (
    <Alert severity={r.errorCount ? 'error' : 'success'} sx={{ mt: 1.5 }}>
      {r.message}
      {r.errors.length > 0 && <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, maxHeight: 220, overflow: 'auto' }}>{r.errors.map((e, i) => <li key={i}>{e}</li>)}</Box>}
    </Alert>
  )
}

/** A month's payments, and schedules, uploaded in one file each. */
function Uploads() {
  const qc = useQueryClient()
  const note = useNotice()
  const [payFile, setPayFile] = useState<File | null>(null)
  const [schedFile, setSchedFile] = useState<File | null>(null)
  const [reason, setReason] = useState('')
  const [payOut, setPayOut] = useState<UploadOutcome | null>(null)
  const [schedOut, setSchedOut] = useState<UploadOutcome | null>(null)
  const fresh = () => { void qc.invalidateQueries({ queryKey: ['ledger'] }); void qc.invalidateQueries({ queryKey: ['ledger-loans'] }); void qc.invalidateQueries({ queryKey: ['ledger-loan'] }) }
  const pays = useMutation({ mutationFn: () => uploadPayments(payFile!), onSuccess: (r) => { setPayOut(r); if (!r.errorCount) { setPayFile(null); fresh() } }, onError: note.error })
  const scheds = useMutation({ mutationFn: () => uploadSchedules(schedFile!, reason), onSuccess: (r) => { setSchedOut(r); if (!r.errorCount) { setSchedFile(null); setReason(''); fresh() } }, onError: note.error })
  const pick = (file: File | null, set: (f: File | null) => void, label: string, clear: () => void) => (
    <Button component="label" variant="outlined" startIcon={<FiUpload />}>
      {file ? file.name : label}
      <input hidden type="file" accept=".xlsx,.csv" aria-label={label} onChange={(e) => { set(e.target.files?.[0] ?? null); clear() }} />
    </Button>
  )
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box component="section" aria-labelledby="up-pay" sx={{ ...card, p: 2 }}>
        <Stack direction="row" sx={{ alignItems: 'center', mb: 1.5 }}>
          <Typography id="up-pay" variant="subtitle2" component="h2" sx={{ flex: 1 }}>A month&apos;s payments</Typography>
          <Button startIcon={<FiDownload />} onClick={() => downloadLedgerTemplate('payments').catch(note.error)}>Template (.xlsx)</Button>
        </Stack>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          {pick(payFile, setPayFile, 'Payments file…', () => setPayOut(null))}
          <Button variant="contained" disabled={!payFile || pays.isPending} onClick={() => pays.mutate()}>{pays.isPending ? 'Saving…' : 'Upload the payments'}</Button>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          One payment a row, as on the receipt: branch, loan_type, reference_no, paid_on, principal, interest, receipt_no. Taken whole or not at all.
        </Typography>
        <Outcome r={payOut} />
      </Box>
      <Box component="section" aria-labelledby="up-sched" sx={{ ...card, p: 2 }}>
        <Stack direction="row" sx={{ alignItems: 'center', mb: 1.5 }}>
          <Typography id="up-sched" variant="subtitle2" component="h2" sx={{ flex: 1 }}>Schedules</Typography>
          <Button startIcon={<FiDownload />} onClick={() => downloadLedgerTemplate('schedules').catch(note.error)}>Template (.xlsx)</Button>
        </Stack>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          {pick(schedFile, setSchedFile, 'Schedules file…', () => setSchedOut(null))}
          <TextField label="Reason, if it replaces schedules" value={reason} onChange={(e) => setReason(e.target.value)} sx={{ width: 300 }} />
          <Button variant="contained" disabled={!schedFile || scheds.isPending} onClick={() => scheds.mutate()}>{scheds.isPending ? 'Saving…' : 'Upload the schedules'}</Button>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          One instalment a row: branch, loan_type, reference_no, seq, due_on, principal, interest. Each loan in the file gets the file&apos;s whole schedule.
        </Typography>
        <Outcome r={schedOut} />
      </Box>
    </Box>
  )
}

/**
 * The loan ledger: started once from an import, then kept here month to month (members, loans, payments). At month-end "Make the month's import" turns it into the
 * import a batch of that cut-off is generated from, so nothing has to be uploaded whole again.
 */
export default function LedgerPage({ onImports }: { onImports: () => void }) {
  const qc = useQueryClient()
  const note = useNotice()
  const [part, setPart] = useState<'loans' | 'members' | 'uploads'>('loans')
  const [loanId, setLoanId] = useState<number | null>(null)
  const [cutOff, setCutOff] = useState('')
  const s = useQuery({ queryKey: ['ledger'], queryFn: getLedger })
  const make = useMutation({
    mutationFn: () => makeMonthImport(cutOff, ''),
    onSuccess: (r) => {
      note.done(`Import ${r.import?.ref} made from the ledger as at ${cutOff}: ${r.import?.borrowers} borrowers, ${r.import?.loans} loans. Start the batch of that cut-off under Batches.`)
      void qc.invalidateQueries({ queryKey: ['imports'] })
    },
  })

  if (s.error) return <Alert severity="error">{(s.error as Error).message}</Alert>
  if (!s.data) return null
  if (!s.data.started) {
    return (
      <Box sx={{ maxWidth: 760, mx: 'auto', ...card, p: 3 }}>
        <Typography variant="h5" component="h1" sx={{ mb: 1 }}>Loan ledger</Typography>
        <Typography variant="body2" sx={{ mb: 2 }}>
          The ledger keeps the members and loans here, so each month only the payments and new loans are entered. It starts once, from an import: an administrator opens
          the import under Data imports and chooses Start the loan ledger from this import.
        </Typography>
        <Button variant="contained" onClick={onImports}>Go to Data imports</Button>
      </Box>
    )
  }
  const d = s.data
  return (
    <Box sx={{ maxWidth: 1240, mx: 'auto', display: 'grid', gap: 2 }}>
      <Box sx={{ ...card, p: 2 }}>
        <Stack direction="row" spacing={3} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="h4" component="h1" sx={{ mr: 1 }}>Loan ledger</Typography>
          <Figure label="Members" value={d.members} />
          <Figure label="Loans" value={d.loans} />
          <Figure label="Without a schedule" value={d.withoutSchedule} tone={d.withoutSchedule ? 'warning' : undefined} />
          <Figure label="Started from" value={`${d.importRef}, ${d.startCutOff}`} />
          <Figure label="Closed through" value={d.closedThrough ?? 'None yet'} />
          <Box sx={{ flex: 1 }} />
          <TextField label="Cut-off" type="date" value={cutOff} onChange={(e) => { setCutOff(e.target.value); make.reset() }} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 160 }} />
          <Button variant="contained" disabled={!cutOff || make.isPending} onClick={() => make.mutate()}>{make.isPending ? 'Making…' : "Make the month's import"}</Button>
        </Stack>
        {make.error && <Alert severity="error" sx={{ mt: 1.5 }}>{(make.error as Error).message}</Alert>}
        {make.data?.warnings.length ? <Alert severity="warning" sx={{ mt: 1.5 }}>{make.data.warnings.join(' ')}</Alert> : null}
      </Box>
      <Tabs value={part} onChange={(_, v: typeof part) => setPart(v)} aria-label="Ledger parts">
        <Tab value="loans" label="Loans" /><Tab value="members" label="Members" /><Tab value="uploads" label="Uploads" />
      </Tabs>
      {part === 'loans' && <LedgerLoans openId={loanId} onOpen={setLoanId} />}
      {part === 'members' && <LedgerMembers onLoan={(id) => { setLoanId(id); setPart('loans') }} />}
      {part === 'uploads' && <Uploads />}
    </Box>
  )
}

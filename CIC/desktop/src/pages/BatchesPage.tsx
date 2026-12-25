import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Step, StepLabel, Stepper, Tab, Tabs, TextField, Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { FiArrowLeft, FiDownload, FiGrid, FiLock, FiPlus } from 'react-icons/fi'
import {
  approveBatch, correctionBatch, createBatch, downloadBatchExcel, downloadBatchFile, generateBatch, getBatch, getCicKey, getSettings, listBatches, listFindings, listRecords, listSubmissionTypes,
  removeBatch, submitBatch, validateBatch, CIC_WORDS, type CicBatch, type CicFinding, type CicKey, type CicRecord,
} from '../api'
import { useNotice } from '../notices'
import { card, MONO, RADIUS } from '../theme'
import { today } from './ledger/words'
import { STEPS } from './months'
import { ReasonDialog } from '../ui/ReasonDialog'
import { Figure, Pager, Table, type Column } from '../ui/Table'

const tone = (s: string) => (s === 'ERROR' ? 'error' : s === 'WARNING' ? 'warning' : 'success')
const n = (v: number) => v.toLocaleString('en-PH')
const word = (s: string) => CIC_WORDS[s] ?? s

const BATCH_COLUMNS: Column<CicBatch>[] = [
  { key: 'ref', label: 'Reference', value: (r) => r.ref },
  { key: 'cut', label: 'Cut-off', value: (r) => r.cut_off_date },
  { key: 'status', label: 'Step', value: (r) => word(r.status) },
  { key: 'records', label: 'Records', align: 'right', value: (r) => n(r.subjects + r.installment_contracts + r.other_contracts) },
  { key: 'errors', label: 'With errors', align: 'right', value: (r) => n(r.errors) },
  { key: 'by', label: 'Made by', value: (r) => r.created_by },
]
const FINDING_COLUMNS: Column<CicFinding>[] = [
  { key: 'sev', label: 'Kind', width: 90, value: (f) => <Chip size="small" color={tone(f.severity)} label={word(f.severity)} /> },
  { key: 'member', label: 'Member no.', value: (f) => (f.member_no != null ? <Box component="span" sx={MONO}>{f.branch}-{f.member_no}</Box> : '') },
  { key: 'name', label: 'Name', value: (f) => f.member_name ?? (f.record_type ? '' : 'Whole submission') },
  { key: 'rec', label: 'Record', value: (f) => (f.record_type ? <>{f.record_type} <Box component="span" sx={MONO}>{f.contract_no ?? f.subject_key}</Box></> : '') },
  { key: 'field', label: 'About', value: (f) => f.field },
  { key: 'msg', label: 'What is wrong', value: (f) => f.message },
]
const RECORD_COLUMNS: Column<CicRecord>[] = [
  { key: 'type', label: 'Type', value: (r) => r.record_type },
  { key: 'subject', label: 'Subject', value: (r) => <Box component="span" sx={MONO}>{r.subject_key}</Box> },
  { key: 'contract', label: 'Contract', value: (r) => <Box component="span" sx={MONO}>{r.contract_no ?? ''}</Box> },
  { key: 'status', label: 'Status', value: (r) => <Chip size="small" color={tone(r.status)} label={word(r.status)} /> },
  { key: 'in', label: 'In the file', value: (r) => (r.excluded ? 'Left out' : 'Yes') },
]

/** The header of a new batch, in a dialog. The provider code is not asked: the server takes it from Settings into the batch and its file. */
function NewBatchDialog({ provider, onClose, onMade }: { provider: string | null | undefined; onClose: () => void; onMade: (b: CicBatch) => void }) {
  const note = useNotice()
  const kinds = useQuery({ queryKey: ['submission-types'], queryFn: listSubmissionTypes, staleTime: Infinity })
  const [form, setForm] = useState({ submissionType: 'Standard', cutOffDate: today(), version: '1.0', remarks: '' })
  const make = useMutation({ mutationFn: () => createBatch(form), onSuccess: (b) => { note.done(`Submission ${b.ref} made. Generate its records next.`); onMade(b) }, onError: note.error })
  return (
    <Dialog open onClose={make.isPending ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="new-batch-title">
      <DialogTitle id="new-batch-title">New CIC submission</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, pt: 1 }}>
          <TextField select label="Submission type" value={form.submissionType} onChange={(e) => setForm({ ...form, submissionType: e.target.value })}>
            {(kinds.data ?? [form.submissionType]).map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
          </TextField>
          <TextField label="Cut-off date" type="date" value={form.cutOffDate} onChange={(e) => setForm({ ...form, cutOffDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }}
            helperText="The balances and payments up to this date are sent" />
          <TextField label="Version" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
          <TextField label="Remarks" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
        </Box>
        {provider === null && <Alert severity="warning" sx={{ mt: 1.5 }}>The provider code is not set, so no submission can be made. An administrator sets it in Settings.</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={make.isPending}>Cancel</Button>
        <Button variant="contained" disabled={make.isPending || !provider} onClick={() => make.mutate()}>Create submission</Button>
      </DialogActions>
    </Dialog>
  )
}

type Act = (f: () => Promise<CicBatch | string>, done?: string) => void

/** What to do next with the batch: one step at a time, the step's own fields and its one main action. */
function NextStep({ b, busy, act, keyInfo }: { b: CicBatch; busy: boolean; act: Act; keyInfo: CicKey | undefined }) {
  const [sample, setSample] = useState('')
  const [excludeErrors, setExcludeErrors] = useState(false)
  const [remark, setRemark] = useState('')
  const download = () => act(async () => `Saved ${await downloadBatchFile(b.id)}.`)
  const excel = <Button disabled={busy} onClick={() => act(async () => `Saved ${await downloadBatchExcel(b.id)}.`)} startIcon={<FiGrid />}>Excel (.xlsx)</Button>
  const noKey = !keyInfo?.ready ? 'No CIC key is set yet. An administrator adds it in Settings.'
    : keyInfo.expired ? `The CIC key expired on ${keyInfo.expires}. An administrator adds the CIC's current key in Settings.` : ''
  const sendFile = (main: boolean) => (<>
    <Button variant={main ? 'outlined' : 'text'} disabled={busy || !!noKey} title={noKey || undefined} startIcon={<FiLock />}
      onClick={() => act(async () => `Saved ${await downloadBatchFile(b.id, true)}, encrypted to the CIC's key.`)}>Download for the CIC (.gpg)</Button>
    <Button disabled={busy} onClick={download} startIcon={<FiDownload />}>Download .zip (not encrypted)</Button>
    {excel}
  </>)
  const row = { direction: 'row', spacing: 1, useFlexGap: true, sx: { flexWrap: 'wrap', alignItems: 'center' } } as const

  let title = ''
  let body: ReactNode = null
  switch (b.status) {
    case 'DRAFT':
    case 'GENERATED':
      title = b.status === 'DRAFT' ? 'Make the records from the import or the loan ledger' : 'Check the records'
      body = (
        <Stack {...row}>
          <TextField label="Sample (loans)" value={sample} onChange={(e) => setSample(e.target.value.replace(/\D/g, ''))} sx={{ width: 150 }} helperText="Empty: every loan" />
          <Button variant="contained" disabled={busy} onClick={() => act(() => generateBatch(b.id, Number(sample) || 0), 'Records made and checked.')}>{b.status === 'DRAFT' ? 'Generate records' : 'Generate again'}</Button>
          {b.status === 'GENERATED' && <Button disabled={busy} onClick={() => act(() => validateBatch(b.id), 'Checked.')}>Check</Button>}
        </Stack>
      )
      break
    case 'VALIDATED':
      title = 'Make the file final'
      body = (
        <Stack {...row}>
          <TextField label="Note (optional)" value={remark} onChange={(e) => setRemark(e.target.value)} sx={{ width: 240 }} />
          {b.errors > 0 && <FormControlLabel control={<Checkbox checked={excludeErrors} onChange={(e) => setExcludeErrors(e.target.checked)} />} label={`Leave out the ${n(b.errors)} records with errors`} />}
          <Button variant="contained" disabled={busy || !b.mappingConfirmed || (b.errors > 0 && !excludeErrors)} onClick={() => act(() => approveBatch(b.id, excludeErrors, remark), 'The file is final. Download it and send it to the CIC.')}>Make final</Button>
          <Button disabled={busy} onClick={download} startIcon={<FiDownload />}>Download preview</Button>
          {excel}
          <Button disabled={busy} onClick={() => act(() => generateBatch(b.id, Number(sample) || 0), 'Records made again.')}>Generate again</Button>
          <Button disabled={busy} onClick={() => act(() => validateBatch(b.id), 'Checked again.')}>Check again</Button>
        </Stack>
      )
      break
    case 'APPROVED':
      title = 'Download the encrypted file for the CIC, then finish with Generate File'
      body = (
        <Stack {...row}>
          {sendFile(true)}
          <Button variant="contained" disabled={busy} onClick={() => act(() => submitBatch(b.id), 'File generated. Its loans are kept in the loan history.')}>Generate File</Button>
        </Stack>
      )
      break
    case 'SUBMITTED':
      title = 'Done: the file is generated'
      body = (
        <Stack {...row}>
          {sendFile(true)}
          <Button disabled={busy} onClick={() => act(() => correctionBatch(b.id), 'Correction submission made.')}>Start a correction submission</Button>
        </Stack>
      )
      break
  }
  return (
    <Box component="section" aria-labelledby="next-step" sx={{ ...card, p: 1.5, mb: 2 }}>
      <Typography id="next-step" variant="subtitle2" component="h3" sx={{ mb: 1 }}>{title}</Typography>
      {body}
      {b.inFile && (b.status === 'APPROVED' || b.status === 'SUBMITTED') && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          For the transmittal in the CIC&apos;s CE portal: Subject (Individual) <b>{n(b.inFile.ID)}</b>, Subject (Business) <b>0</b>, Contract (Installment) <b>{n(b.inFile.CI)}</b>,
          Contract (Non-Installment) <b>{n(b.inFile.CN)}</b>, Contract (Credit Card) <b>0</b>.
        </Typography>
      )}
    </Box>
  )
}

/**
 * CIC submission (copied from the Coop Platform). One person with CIC access takes a batch through every step: make it, generate its records from the import of its cut-off
 * date, read what the check found, make the file final, download it encrypted for the CIC, and finish with Generate File. Every step is audited.
 */
export default function BatchesPage({ admin, onSettings, openId = null }: { admin: boolean; openId?: number | null; onSettings: () => void }) {
  const qc = useQueryClient()
  const note = useNotice()
  const batches = useQuery({ queryKey: ['batches'], queryFn: listBatches })
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const cicKey = useQuery({ queryKey: ['cic-key'], queryFn: getCicKey })
  const [selected, setSelected] = useState<number | null>(openId)
  const [making, setMaking] = useState(false)
  const [removing, setRemoving] = useState(false)
  /** the list of batches, or the open batch's work area */
  const [pane, setPane] = useState<'list' | 'batch'>(openId === null ? 'list' : 'batch')
  const [tab, setTab] = useState<'findings' | 'records' | 'log'>('findings')
  const [type, setType] = useState('')
  const [rstatus, setRstatus] = useState('')
  const [page, setPage] = useState(0)

  const id = selected ?? batches.data?.[0]?.id ?? null
  const batch = useQuery({ queryKey: ['batch', id], queryFn: () => getBatch(id as number), enabled: id !== null })
  const b = batch.data
  const records = useQuery({ queryKey: ['records', id, type, rstatus, page, b?.status], queryFn: () => listRecords(id as number, type, rstatus, page), enabled: id !== null && tab === 'records' })
  const findings = useQuery({ queryKey: ['findings', id, b?.status, b?.validated_at], queryFn: () => listFindings(id as number), enabled: id !== null && tab === 'findings' })

  const open = (nb: CicBatch) => { setSelected(nb.id); setPage(0); setPane('batch'); qc.setQueryData(['batch', nb.id], nb) }
  const run = useMutation({
    mutationFn: async ({ f }: { f: () => Promise<CicBatch | string>; done?: string }) => f(),
    onSuccess: (r, { done }) => {
      if (typeof r === 'string') note.done(r)
      else { open(r); if (done) note.done(done) }
      void qc.invalidateQueries({ queryKey: ['batches'] })
      void qc.invalidateQueries({ queryKey: ['imports'] })
      void qc.invalidateQueries({ queryKey: ['records'] })
      void qc.invalidateQueries({ queryKey: ['findings'] })
    },
    onError: note.error,
  })
  const remove = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => removeBatch(id, reason),
    onSuccess: (r, { id: gone }) => {
      note.done(`Draft ${r.removed} deleted.`)
      // out of the list at once, so the page does not ask for the deleted one again
      qc.setQueryData<CicBatch[]>(['batches'], (all) => all?.filter((x) => x.id !== gone))
      setRemoving(false); setPane('list'); setSelected(null)
      void qc.invalidateQueries({ queryKey: ['batches'] })
    },
    onError: (e, { id: kept }) => {
      note.error(e); setRemoving(false)
      // someone may have made its records in the meantime: show it as it is now
      void qc.invalidateQueries({ queryKey: ['batch', kept] })
      void qc.invalidateQueries({ queryKey: ['batches'] })
    },
  })
  const act: Act = (f, done) => run.mutate({ f, done })
  const stepAt = b ? STEPS.indexOf(b.status) : -1
  const log = useMemo(() => (b?.logs ? [...b.logs.MEMBERS, ...b.logs.LOANS, ...b.logs.FILES] : []), [b])
  const provider = settings.data ? settings.data.providerCode : undefined

  return (
    <Box sx={{ maxWidth: 1180, mx: 'auto' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h4" component="h1" sx={{ flex: 1 }}>Submissions</Typography>
        <Button variant="contained" startIcon={<FiPlus />} onClick={() => setMaking(true)}>New submission</Button>
      </Box>
      <Box component="section" aria-label="From the CIC" sx={{ ...card, px: 2, py: 1.25, mb: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary">Provider code</Typography>
        {settings.data && (provider ? <Typography variant="body2" sx={{ ...MONO, fontWeight: 600 }}>{provider}</Typography> : <Chip size="small" color="warning" variant="outlined" label="Not set" />)}
        <Typography variant="body2" color="text.secondary" sx={{ ml: 1 }}>CIC key</Typography>
        {cicKey.data && (cicKey.data.ready ? <Typography variant="body2" sx={{ ...MONO, overflowWrap: 'anywhere' }}>{cicKey.data.fingerprint}</Typography> : <Chip size="small" color="warning" variant="outlined" label="Not set" />)}
        {cicKey.data?.expired && <Chip size="small" color="error" variant="outlined" label="Expired" />}
        <Box sx={{ flex: 1 }} />
        {admin && <Button size="small" onClick={onSettings}>Settings</Button>}
      </Box>

      <Tabs value={pane === 'batch' && b ? 'batch' : 'list'} onChange={(_, v: typeof pane) => setPane(v)} aria-label="Submissions or the open submission" sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="list" label={`All submissions${batches.data ? ` (${batches.data.length})` : ''}`} />
        <Tab value="batch" disabled={!b} label={b ? `${b.ref} · ${word(b.status)}` : 'Open submission'} />
      </Tabs>

      {(pane === 'list' || !b) && (
        <Box component="section" aria-label="Submissions" sx={{ ...card, p: 2 }}>
          {batches.error && <Alert severity="error">{(batches.error as Error).message}</Alert>}
          {batches.data && <Table rows={batches.data} columns={BATCH_COLUMNS} rowKey={(r) => String(r.id)} label="Submissions" maxHeight={560} selected={id === null ? null : String(id)}
            onRowClick={(r) => { setSelected(r.id); setPage(0); setPane('batch') }} empty="No submissions yet. Import the cooperative's data first, then choose New submission." />}
        </Box>
      )}

      {pane === 'batch' && b && (
        <Box component="section" aria-labelledby="batch-title" sx={{ ...card, p: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
            <Button size="small" startIcon={<FiArrowLeft />} onClick={() => setPane('list')} sx={{ alignSelf: 'center', mr: 0.5 }}>All submissions</Button>
            <Typography id="batch-title" variant="h5" component="h2">{b.ref}</Typography>
            <Typography variant="body2" color="text.secondary">
              cut-off {b.cut_off_date} · provider {b.provider_code} · made by {b.created_by}{b.importRef ? ` · data ${b.importRef}` : ''}{b.approved_by ? ` · made final by ${b.approved_by}` : ''}
              {b.corrects_batch_id ? ' · correction submission' : ''}
            </Typography>
            <Box sx={{ flex: 1 }} />
            {b.status === 'DRAFT' && <Button color="error" disabled={run.isPending} onClick={() => setRemoving(true)}>Delete draft</Button>}
          </Box>
          <Stepper activeStep={b.status === 'SUBMITTED' ? STEPS.length : stepAt + 1} alternativeLabel aria-label="Steps" sx={{ mb: 2 }}>
            {STEPS.map((s) => <Step key={s} completed={STEPS.indexOf(s) <= stepAt}><StepLabel>{word(s)}</StepLabel></Step>)}
          </Stepper>
          {b.status !== 'DRAFT' && (
            <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', mb: 2 }}>
              <Figure label="Borrowers" value={n(b.subjects)} />
              <Figure label="Installment loans" value={n(b.installment_contracts)} />
              <Figure label="Lump-sum loans" value={n(b.other_contracts)} />
              <Figure label="With errors" value={n(b.errors)} tone={b.errors > 0 ? 'error' : undefined} />
              <Figure label="With warnings" value={n(b.warnings)} tone={b.warnings > 0 ? 'warning' : undefined} />
              {b.excluded > 0 && <Figure label="Left out of the file" value={n(b.excluded)} />}
            </Box>
          )}
          {!b.mappingConfirmed && b.status !== 'DRAFT' && (
            <Alert severity="warning" sx={{ mb: 1.5 }}>
              The column mapping {b.mappingVersion} has not been checked against a file the CIC accepted, so the file can be previewed but not made final ({b.unverified?.length ?? 0} points
              not yet confirmed; see Findings). An administrator marks it confirmed in Settings once the CIC has accepted a file.
            </Alert>
          )}
          <NextStep key={`${b.id}-${b.status}`} b={b} busy={run.isPending} act={act} keyInfo={cicKey.data} />

          <Tabs value={tab} onChange={(_, v: typeof tab) => setTab(v)} sx={{ mb: 1 }}>
            <Tab value="findings" label="Findings" /><Tab value="records" label="Records" /><Tab value="log" label="Status log" />
          </Tabs>
          {tab === 'findings' && findings.data && (
            <Table rows={findings.data} columns={FINDING_COLUMNS} rowKey={(_, i) => String(i)} label="Findings" empty={b.status === 'DRAFT' ? 'Generate the records first.' : 'Nothing found.'} />
          )}
          {tab === 'records' && (<>
            <Stack direction="row" spacing={1} useFlexGap sx={{ mb: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              <TextField select label="Type" value={type} onChange={(e) => { setType(e.target.value); setPage(0) }} sx={{ width: 170 }}>
                <MenuItem value="">All</MenuItem><MenuItem value="ID">Borrowers (ID)</MenuItem><MenuItem value="CI">Installment (CI)</MenuItem><MenuItem value="CN">Lump sum (CN)</MenuItem>
              </TextField>
              <TextField select label="Status" value={rstatus} onChange={(e) => { setRstatus(e.target.value); setPage(0) }} sx={{ width: 150 }}>
                <MenuItem value="">All</MenuItem><MenuItem value="ERROR">Errors</MenuItem><MenuItem value="WARNING">Warnings</MenuItem><MenuItem value="VALID">Valid</MenuItem>
              </TextField>
              <Box sx={{ flex: 1 }} />
              <Pager page={page} size={25} total={records.data?.total ?? 0} onPage={setPage} />
            </Stack>
            {records.data && <Table rows={records.data.items} columns={RECORD_COLUMNS} rowKey={(r) => String(r.id)} label="Records"
              empty={b.status === 'DRAFT' ? 'Generate the records first.' : 'No records of this kind.'} />}
          </>)}
          {tab === 'log' && (
            <Box role="log" aria-label="Status log" tabIndex={0}
              sx={{ bgcolor: 'action.hover', border: 1, borderColor: 'divider', ...MONO, p: 1.25, height: 240, overflow: 'auto', borderRadius: `${RADIUS}px`, whiteSpace: 'pre-wrap' }}>
              {log.length === 0 ? <Typography variant="body2" color="text.secondary">Nothing yet.</Typography>
                : log.map((l, i) => <Typography key={i} variant="body2" component="div" sx={{ fontFamily: 'inherit' }}>{l}</Typography>)}
            </Box>
          )}
        </Box>
      )}
      <ReasonDialog open={removing} title={`Delete draft ${b?.ref ?? ''}?`} confirm="Delete draft"
        intro="It has no records yet, so no member or loan data is lost. Its number is not used again. The audit log keeps that it was deleted, by whom and why."
        busy={remove.isPending} onCancel={() => setRemoving(false)} onConfirm={(reason) => b && remove.mutate({ id: b.id, reason })} />
      {making && <NewBatchDialog provider={provider} onClose={() => setMaking(false)} onMade={(nb) => { setMaking(false); open(nb); void qc.invalidateQueries({ queryKey: ['batches'] }) }} />}
    </Box>
  )
}

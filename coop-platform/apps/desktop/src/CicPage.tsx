import {
  Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Step, StepLabel, Stepper, Tab, Tabs, TextField, Typography,
} from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { FiDownload, FiKey, FiLock, FiPlus } from 'react-icons/fi'
import {
  approveCic, correctionCic, createCicBatch, downloadCicFile, generateCic, getCicBatch, listCicBatches, listCicFindings, listCicRecords, reconcileCic, resultCic, submitCic,
  getCicKey, getCicProvider, listCicSubmissionTypes, validateCic, type CicBatch, type CicFinding, type CicKey, type CicRecord, type CicStatus,
} from './api/cic'
import { appBackground, glass } from './glass'
import { labelOf, CIC_WORDS } from './ui/labels'
import { LoadingBlock } from './ui/Loading'
import { notify, notifyError } from './ui/notices'
import { Alert } from './ui/Alert'
import { DataGrid } from './ui/DataGrid'
import type { GridColumn } from './ui/gridRules'
import { Figure, FigureRow } from './ui/AccountCard'
import { RADIUS, SURFACE_RADIUS } from './theme'
import { Hinted, ScreenTitle } from './appleUi'
import { Explained } from './ui/Explained'
import { useMe } from './session'
import type { View } from './Dashboard'

const STEPS: CicStatus[] = ['DRAFT', 'GENERATED', 'VALIDATED', 'APPROVED', 'SUBMITTED', 'RESULT', 'RECONCILED']
const today = () => new Date().toISOString().slice(0, 10)
const tone = (s: string) => (s === 'ERROR' ? 'error' : s === 'WARNING' ? 'warning' : 'success')
const n = (v: number) => v.toLocaleString('en-PH')

const BATCH_COLUMNS: GridColumn<CicBatch>[] = [
  { key: 'ref', label: 'Reference', value: (r) => r.ref },
  { key: 'cut', label: 'Cut-off', type: 'date', value: (r) => r.cut_off_date },
  { key: 'status', label: 'Step', value: (r) => labelOf(r.status, CIC_WORDS) },
  { key: 'records', label: 'Records', type: 'number', value: (r) => r.subjects + r.installment_contracts + r.other_contracts },
  { key: 'errors', label: 'With errors', type: 'number', value: (r) => r.errors },
  { key: 'by', label: 'Made by', value: (r) => r.created_by },
  { key: 'ciref', label: 'CIC reference', value: (r) => r.submission_reference },
]
const FINDING_COLUMNS: GridColumn<CicFinding>[] = [
  { key: 'sev', label: 'Kind', value: (f) => labelOf(f.severity), render: (f) => <Chip size="small" color={tone(f.severity)} label={labelOf(f.severity)} /> },
  { key: 'rec', label: 'Record', value: (f) => (f.record_type ? `${f.record_type} ${f.contract_no ?? f.subject_key}` : 'Whole batch') },
  { key: 'field', label: 'About', value: (f) => f.field },
  { key: 'msg', label: 'What is wrong', value: (f) => f.message },
]
const RECORD_COLUMNS: GridColumn<CicRecord>[] = [
  { key: 'type', label: 'Type', value: (r) => r.record_type },
  { key: 'subject', label: 'Subject', value: (r) => r.subject_key },
  { key: 'contract', label: 'Contract', value: (r) => r.contract_no },
  { key: 'status', label: 'Status', value: (r) => labelOf(r.status), render: (r) => <Chip size="small" color={tone(r.status)} label={labelOf(r.status)} /> },
  { key: 'in', label: 'In the file', value: (r) => (r.excluded ? 'Left out' : 'Yes') },
]

/** The header of a new batch, in a dialog. */
function NewBatchDialog({ provider, onClose, onMade }: { provider: string | null | undefined; onClose: () => void; onMade: (b: CicBatch) => void }) {
  const kinds = useQuery({ queryKey: ['cic-submission-types'], queryFn: listCicSubmissionTypes, staleTime: Infinity })
  const [form, setForm] = useState({ submissionType: 'Standard', cutOffDate: today(), version: '1.0', remarks: '' })
  const make = useMutation({ mutationFn: () => createCicBatch(form), onSuccess: (b) => { notify(`Batch ${b.ref} made. Generate its records next.`); onMade(b) }, onError: notifyError })
  return (
    <Dialog open onClose={make.isPending ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="cic-new-title">
      <DialogTitle id="cic-new-title">New CIC batch</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, pt: 1 }}>
          <TextField select label="Submission type" value={form.submissionType} onChange={(e) => setForm({ ...form, submissionType: e.target.value })}>
            {(kinds.data ?? [form.submissionType]).map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
          </TextField>
          <TextField label="Cut-off date" type="date" value={form.cutOffDate} onChange={(e) => setForm({ ...form, cutOffDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
          <Hinted tip="Assigned by the CIC; an administrator sets it in Settings > Compliance and Audit > CIC settings">
            <TextField label="Provider code" value={provider ?? 'Not set'} fullWidth error={provider === null} slotProps={{ input: { readOnly: true } }} />
          </Hinted>
          <TextField label="Version" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
          <TextField label="Remarks" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} sx={{ gridColumn: { sm: 'span 2' } }} />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={make.isPending}>Cancel</Button>
        <Explained id="cic-new-why" why={provider === null ? 'The provider code is not set. An administrator sets it in Settings > Compliance and Audit > CIC settings.' : ''}>
          <Button variant="contained" disabled={make.isPending || !provider} onClick={() => make.mutate()} aria-describedby={provider === null ? 'cic-new-why' : undefined}>Create batch</Button>
        </Explained>
      </DialogActions>
    </Dialog>
  )
}

/** What to do next with the batch: one step at a time, the step's own fields and its one main action. */
function NextStep({ b, busy, act, keyInfo }: { b: CicBatch; busy: boolean; act: (f: () => Promise<CicBatch | string>, done?: string) => void; keyInfo: CicKey | undefined }) {
  const [sample, setSample] = useState('')
  const [excludeErrors, setExcludeErrors] = useState(false)
  const [note, setNote] = useState('')
  const [reference, setReference] = useState('')
  const [counts, setCounts] = useState({ accepted: '', rejected: '' })
  const sent = b.subjects + b.installment_contracts + b.other_contracts - b.excluded
  const download = () => act(async () => `Saved ${await downloadCicFile(b.id)}.`)
  const noKey = !keyInfo?.ready ? 'No CIC key is set yet. An administrator adds it with CIC key, at the top of this screen.'
    : keyInfo.expired ? `The CIC key expired on ${keyInfo.expires}. An administrator adds the CIC's current key with CIC key.` : ''
  // the file that is sent: the final zip encrypted to the CIC's key; the plain zip stays available for checking
  const sendFile = (main: boolean) => (<>
    <Explained id={`cic-gpg-${b.id}`} why={noKey}>
      <Button variant={main ? 'outlined' : 'text'} disabled={busy || !!noKey} onClick={() => act(async () => `Saved ${await downloadCicFile(b.id, true)}, encrypted to the CIC's key.`)}
        startIcon={<FiLock />} aria-describedby={noKey ? `cic-gpg-${b.id}` : undefined}>Download for the CIC (.gpg)</Button>
    </Explained>
    <Button disabled={busy} onClick={download} startIcon={<FiDownload />}>Download .zip (not encrypted)</Button>
  </>)
  const row = { direction: 'row', spacing: 1, useFlexGap: true, sx: { flexWrap: 'wrap', alignItems: 'center' } } as const

  let title = ''
  let body: ReactNode = null
  switch (b.status) {
    case 'DRAFT':
    case 'GENERATED':
    case 'VALIDATED':
      if (b.status === 'VALIDATED') {
        title = 'Make the file final'
        body = (
          <Stack {...row}>
            <TextField size="small" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} sx={{ width: 240 }} />
            {b.errors > 0 && <FormControlLabel control={<Checkbox checked={excludeErrors} onChange={(e) => setExcludeErrors(e.target.checked)} />} label={`Leave out the ${n(b.errors)} records with errors`} />}
            <Button variant="contained" disabled={busy || !b.mappingConfirmed || (b.errors > 0 && !excludeErrors)} onClick={() => act(() => approveCic(b.id, excludeErrors, note), 'The file is final. Download it and send it to the CIC.')}>Make final</Button>
            <Button disabled={busy} onClick={download} startIcon={<FiDownload />}>Download preview</Button>
            <Button disabled={busy} onClick={() => act(() => generateCic(b.id, Number(sample) || 0), 'Records made again from the books.')}>Generate again</Button>
            <Button disabled={busy} onClick={() => act(() => validateCic(b.id), 'Checked again.')}>Check again</Button>
          </Stack>
        )
      } else {
        title = b.status === 'DRAFT' ? 'Make the records from the books' : 'Check the records'
        body = (
          <Stack {...row}>
            <Hinted tip="A trial run builds only this many loans; leave it empty for every loan (about a minute)">
              <TextField size="small" label="Sample (loans)" value={sample} onChange={(e) => setSample(e.target.value.replace(/\D/g, ''))} sx={{ width: 150 }} />
            </Hinted>
            <Button variant="contained" disabled={busy} onClick={() => act(() => generateCic(b.id, Number(sample) || 0), 'Records made and checked.')}>{b.status === 'DRAFT' ? 'Generate records' : 'Generate again'}</Button>
            {b.status === 'GENERATED' && <Button disabled={busy} onClick={() => act(() => validateCic(b.id), 'Checked.')}>Check</Button>}
          </Stack>
        )
      }
      break
    case 'APPROVED':
      title = 'Download the encrypted file, send it to the CIC, then record its reference'
      body = (
        <Stack {...row}>
          {sendFile(true)}
          <TextField size="small" label="CIC reference or receipt" value={reference} onChange={(e) => setReference(e.target.value)} sx={{ width: 240 }} />
          <Button variant="contained" disabled={busy || !reference.trim()} onClick={() => act(() => submitCic(b.id, reference), 'Recorded as sent to the CIC.')}>Record as submitted</Button>
        </Stack>
      )
      break
    case 'SUBMITTED':
      title = 'Record the CIC’s reply'
      body = (
        <Stack {...row}>
          <TextField size="small" label="Accepted" value={counts.accepted} onChange={(e) => setCounts({ ...counts, accepted: e.target.value.replace(/\D/g, '') })} sx={{ width: 120 }} />
          <TextField size="small" label="Rejected" value={counts.rejected} onChange={(e) => setCounts({ ...counts, rejected: e.target.value.replace(/\D/g, '') })} sx={{ width: 120 }} />
          <Typography variant="body2" color="text.secondary">of {n(sent)} sent</Typography>
          <Button variant="contained" disabled={busy || !counts.accepted || !counts.rejected} onClick={() => act(() => resultCic(b.id, Number(counts.accepted), Number(counts.rejected), note), 'The CIC’s reply is recorded.')}>Record the reply</Button>
          {sendFile(false)}
        </Stack>
      )
      break
    case 'RESULT':
      title = 'Match the reply with what was sent'
      body = (
        <Stack {...row}>
          <Button variant="contained" disabled={busy} onClick={() => act(() => reconcileCic(b.id), 'The reply matches what was sent.')}>Reconcile</Button>
          <Button disabled={busy} onClick={() => act(() => correctionCic(b.id), 'Correction batch made.')}>Start a correction batch</Button>
          {sendFile(false)}
        </Stack>
      )
      break
    case 'RECONCILED':
      title = 'Done: the CIC’s reply matches what was sent'
      body = (
        <Stack {...row}>
          {sendFile(true)}
          <Button disabled={busy} onClick={() => act(() => correctionCic(b.id), 'Correction batch made.')}>Start a correction batch</Button>
        </Stack>
      )
      break
  }
  return (
    <Box component="section" aria-labelledby="cic-next" sx={(t) => ({ border: 1, borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px`, p: 1.5, mb: 2, bgcolor: t.palette.background.paper })}>
      <Typography id="cic-next" variant="subtitle2" component="h3" sx={{ mb: 1 }}>{title}</Typography>
      {body}
    </Box>
  )
}

/**
 * Credit Information Corporation submission (guide phase 11). One person with CIC access takes a batch through every step: make it, generate its records from the books as
 * at the cut-off date, read what the check found, make the file final, download it and send it, record the CIC's reference and reply, and reconcile. Every step is in the
 * audit log. The file sent is encrypted to the CIC's public key (CIC key); the Excel copy and the transmittal letter are not built.
 */
export default function CicPage({ onOpen }: { onOpen?: (v: View) => void } = {}) {
  const me = useMe()
  const qc = useQueryClient()
  const batches = useQuery({ queryKey: ['cic-batches'], queryFn: listCicBatches })
  const [selected, setSelected] = useState<number | null>(null)
  const [making, setMaking] = useState(false)
  const cicKey = useQuery({ queryKey: ['cic-key'], queryFn: getCicKey })
  const provider = useQuery({ queryKey: ['cic-provider'], queryFn: getCicProvider })
  const [tab, setTab] = useState<'findings' | 'records' | 'log'>('findings')
  const [type, setType] = useState('')
  const [rstatus, setRstatus] = useState('')
  const [page, setPage] = useState(0)

  const id = selected ?? batches.data?.[0]?.id ?? null
  const batch = useQuery({ queryKey: ['cic-batch', id], queryFn: () => getCicBatch(id as number), enabled: id !== null })
  const b = batch.data
  const records = useQuery({ queryKey: ['cic-records', id, type, rstatus, page, b?.status], queryFn: () => listCicRecords(id as number, type, rstatus, page), enabled: id !== null && tab === 'records' })
  const findings = useQuery({ queryKey: ['cic-findings', id, b?.status], queryFn: () => listCicFindings(id as number), enabled: id !== null && tab === 'findings' })

  const open = (nb: CicBatch) => { setSelected(nb.id); setPage(0); qc.setQueryData(['cic-batch', nb.id], nb) }
  const run = useMutation({
    mutationFn: async ({ f }: { f: () => Promise<CicBatch | string>; done?: string }) => f(),
    onSuccess: (r, { done }) => {
      if (typeof r === 'string') notify(r)
      else { open(r); if (done) notify(done) }
      void qc.invalidateQueries({ queryKey: ['cic-batches'] })
      void qc.invalidateQueries({ queryKey: ['cic-records'] })
      void qc.invalidateQueries({ queryKey: ['cic-findings'] })
    },
    onError: notifyError,
  })
  const act = (f: () => Promise<CicBatch | string>, done?: string) => run.mutate({ f, done })
  const stepAt = b ? STEPS.indexOf(b.status) : -1
  const log = useMemo(() => (b ? [...b.logs.MEMBERS, ...b.logs.LOANS, ...b.logs.FILES] : []), [b])

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: { xs: 2, md: 3 }, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1180, mx: 'auto' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
          <ScreenTitle title="CIC submission" sx={{ flex: 1 }}>
            The credit information file for the Credit Information Corporation. Make a batch, generate its records from the books as at the cut-off date, read what the
            check found, make the file final, send it, and record the CIC’s reference and reply. One person with CIC access may do every step; each is kept in the audit log.
            The file sent is the zip encrypted to the CIC’s public key (.gpg), as Kleopatra made it. The provider code and the key come from the CIC; an administrator sets
            them in Settings &gt; Compliance and Audit &gt; CIC settings. The Excel copy and the
            transmittal letter are not built: the CIC has not given their layouts.
          </ScreenTitle>
          <Button variant="contained" startIcon={<FiPlus />} onClick={() => setMaking(true)}>New batch</Button>
        </Box>
        <Box component="section" aria-label="From the CIC" sx={(t) => ({ ...glass(t), px: 2, py: 1.25, mb: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' })}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Typography variant="body2" color="text.secondary">Provider code</Typography>
            {provider.data && (provider.data.providerCode
              ? <Typography variant="body2" sx={{ fontWeight: 600, fontFamily: 'Consolas, "Courier New", monospace' }}>{provider.data.providerCode}</Typography>
              : <Chip size="small" color="warning" variant="outlined" label="Not set" />)}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
            <Box component="span" aria-hidden sx={{ display: 'grid', color: 'text.secondary' }}><FiKey /></Box>
            <Typography variant="body2" color="text.secondary">CIC key</Typography>
            {cicKey.data && (cicKey.data.ready
              ? <Typography variant="body2" sx={{ fontFamily: 'Consolas, "Courier New", monospace', overflowWrap: 'anywhere' }}>{cicKey.data.fingerprint}</Typography>
              : <Chip size="small" color="warning" variant="outlined" label="Not set" />)}
            {cicKey.data?.expired && <Chip size="small" color="error" variant="outlined" label="Expired" />}
          </Box>
          <Box sx={{ flex: 1 }} />
          {me.admin && onOpen && <Button size="small" onClick={() => onOpen('cicsettings')}>CIC settings</Button>}
        </Box>

        <Box component="section" aria-label="Batches" sx={(t) => ({ p: 2, mb: 2, ...glass(t) })}>
          <LoadingBlock q={batches} what="the batches" />
          {batches.data && (
            <DataGrid rows={batches.data} columns={BATCH_COLUMNS} rowKey={(r) => String(r.id)} label="Batches" maxHeight={240} search={batches.data.length > 8}
              onRowClick={(r) => { setSelected(r.id); setPage(0) }} rowLabel={(r) => `Open batch ${r.ref}${r.id === id ? ' (open)' : ''}`} storageKey="cic-batches"
              emptyText="No batches yet. Choose New batch to make the first." />
          )}
        </Box>

        {b && (
          <Box component="section" aria-labelledby="cic-batch" sx={(t) => ({ p: 2, ...glass(t) })}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
              <Typography id="cic-batch" variant="h5" component="h2">{b.ref}</Typography>
              <Typography variant="body2" color="text.secondary">
                cut-off {b.cut_off_date} · provider {b.provider_code} · made by {b.created_by}{b.approved_by ? ` · made final by ${b.approved_by}` : ''}
                {b.corrects_batch_id ? ' · correction batch' : ''}
              </Typography>
            </Box>
            <Stepper activeStep={b.status === 'RECONCILED' ? STEPS.length : stepAt + 1} alternativeLabel aria-label="Steps" sx={{ mb: 2 }}>
              {STEPS.map((s) => <Step key={s} completed={STEPS.indexOf(s) <= stepAt}><StepLabel>{labelOf(s, CIC_WORDS)}</StepLabel></Step>)}
            </Stepper>
            {b.status !== 'DRAFT' && (
              <FigureRow end={b.submission_reference ? <Typography variant="body2" color="text.secondary">CIC reference {b.submission_reference}</Typography> : undefined}>
                <Figure label="Borrowers" value={n(b.subjects)} />
                <Figure label="Installment loans" value={n(b.installment_contracts)} />
                <Figure label="Lump-sum loans" value={n(b.other_contracts)} />
                <Figure label="With errors" value={n(b.errors)} tone={b.errors > 0 ? 'error' : undefined} />
                <Figure label="With warnings" value={n(b.warnings)} tone={b.warnings > 0 ? 'warning' : undefined} />
                {b.excluded > 0 && <Figure label="Left out of the file" value={n(b.excluded)} />}
              </FigureRow>
            )}
            {!b.mappingConfirmed && b.status !== 'DRAFT' && (
              <Alert severity="warning" sx={{ mb: 1.5 }}>
                The column mapping {b.mappingVersion} has not been checked against a file the CIC accepted, so the file can be previewed but not made final ({b.unverified.length} columns
                not yet mapped; see Findings). An administrator turns it on in Settings &gt; System &gt; Policies once the CIC has accepted a file.
              </Alert>
            )}
            <NextStep key={`${b.id}-${b.status}`} b={b} busy={run.isPending} act={act} keyInfo={cicKey.data} />

            <Tabs value={tab} onChange={(_, v: typeof tab) => setTab(v)} sx={{ mb: 1 }}>
              <Tab value="findings" label="Findings" /><Tab value="records" label="Records" /><Tab value="log" label="Status log" />
            </Tabs>
            {tab === 'findings' && (<>
              <LoadingBlock q={findings} what="the findings" />
              {findings.data && <DataGrid rows={findings.data} columns={FINDING_COLUMNS} rowKey={(_, i) => String(i)} label="Findings" maxHeight={360} storageKey="cic-findings"
                emptyText={b.status === 'DRAFT' ? 'Generate the records first.' : 'Nothing found.'} />}
            </>)}
            {tab === 'records' && (<>
              <Stack direction="row" spacing={1} useFlexGap sx={{ mb: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                <TextField select size="small" label="Type" value={type} onChange={(e) => { setType(e.target.value); setPage(0) }} sx={{ width: 160 }}>
                  <MenuItem value="">All</MenuItem><MenuItem value="ID">Borrowers (ID)</MenuItem><MenuItem value="CI">Installment (CI)</MenuItem><MenuItem value="CN">Lump sum (CN)</MenuItem>
                </TextField>
                <TextField select size="small" label="Status" value={rstatus} onChange={(e) => { setRstatus(e.target.value); setPage(0) }} sx={{ width: 150 }}>
                  <MenuItem value="">All</MenuItem><MenuItem value="ERROR">Errors</MenuItem><MenuItem value="WARNING">Warnings</MenuItem><MenuItem value="VALID">Valid</MenuItem>
                </TextField>
                <Box sx={{ flex: 1 }} />
                <Typography variant="body2" color="text.secondary">
                  {records.data && records.data.total > 0 ? `${n(page * 25 + 1)}–${n(Math.min((page + 1) * 25, records.data.total))} of ${n(records.data.total)}` : '0 records'}
                </Typography>
                <Button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button disabled={(page + 1) * 25 >= (records.data?.total ?? 0)} onClick={() => setPage(page + 1)}>Next</Button>
              </Stack>
              <LoadingBlock q={records} what="the records" />
              {records.data && <DataGrid rows={records.data.items} columns={RECORD_COLUMNS} rowKey={(r) => String(r.id)} label="Records" maxHeight={360} search={false}
                emptyText={b.status === 'DRAFT' ? 'Generate the records first.' : 'No records of this kind.'} />}
            </>)}
            {tab === 'log' && (
              <Box role="log" aria-label="Status log" tabIndex={0}
                sx={{ bgcolor: 'action.hover', border: 1, borderColor: 'divider', fontFamily: 'Consolas, "Courier New", monospace', p: 1.25, height: 240, overflow: 'auto', borderRadius: `${RADIUS}px`, whiteSpace: 'pre-wrap' }}>
                {log.length === 0 ? <Typography variant="body2" color="text.secondary">Nothing yet.</Typography>
                  : log.map((l, i) => <Typography key={i} variant="body2" component="div" sx={{ fontFamily: 'inherit' }}>{l}</Typography>)}
              </Box>
            )}
          </Box>
        )}
      </Box>
      {making && <NewBatchDialog provider={provider.data ? provider.data.providerCode : undefined} onClose={() => setMaking(false)} onMade={(nb) => { setMaking(false); open(nb); void qc.invalidateQueries({ queryKey: ['cic-batches'] }) }} />}
    </Box>
  )
}

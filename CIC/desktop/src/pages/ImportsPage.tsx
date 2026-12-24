import { Alert, Box, Button, Chip, Stack, Tab, Tabs, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiDownload, FiUpload } from 'react-icons/fi'
import { downloadTemplate, getLedger, startLedger, listImportRows, listImports, removeImport, uploadImport, type DataImport, type ImportOutcome } from '../api'
import { useNotice } from '../notices'
import { card } from '../theme'
import { ReasonDialog } from '../ui/ReasonDialog'
import { Pager, Table, type Column } from '../ui/Table'

const n = (v: number) => v.toLocaleString('en-PH')

const COLUMNS: Column<DataImport>[] = [
  { key: 'ref', label: 'Import', value: (r) => r.ref },
  { key: 'cut', label: 'Cut-off', value: (r) => r.cut_off_date },
  { key: 'b', label: 'Borrowers', align: 'right', value: (r) => n(r.borrowers) },
  { key: 'open', label: 'Open loans', align: 'right', value: (r) => n(r.open_loans) },
  { key: 'paid', label: 'Paid off', align: 'right', value: (r) => n(r.paid_off) },
  { key: 'file', label: 'File', value: (r) => r.file_name },
  { key: 'by', label: 'Imported by', value: (r) => `${r.imported_by}, ${r.imported_at.slice(0, 16).replace('T', ' ')}` },
  { key: 'used', label: 'Batches', align: 'right', value: (r) => r.batches },
]

const BORROWER_COLUMNS: Column<Record<string, unknown>>[] = ['branch', 'member_no', 'last_name', 'first_name', 'birth_date', 'tin', 'mobile', 'city']
  .map((k) => ({ key: k, label: k.replace(/_/g, ' '), value: (r: Record<string, unknown>) => String(r[k] ?? '') }))
const LOAN_COLUMNS: Column<Record<string, unknown>>[] = ['branch', 'member_no', 'loan_type', 'reference_no', 'cic_contract_type', 'amount', 'balance', 'released_on', 'paid_off_on', 'days_past_due']
  .map((k) => ({ key: k, label: k.replace(/_/g, ' '), value: (r: Record<string, unknown>) => String(r[k] ?? '') }))

/** What one import holds, a page at a time. */
function Rows({ imp }: { imp: DataImport }) {
  const [what, setWhat] = useState<'borrowers' | 'loans'>('borrowers')
  const [page, setPage] = useState(0)
  const q = useQuery({ queryKey: ['import-rows', imp.id, what, page], queryFn: () => listImportRows(imp.id, what, page) })
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
        <Tabs value={what} onChange={(_, v: typeof what) => { setWhat(v); setPage(0) }} sx={{ flex: 1 }}>
          <Tab value="borrowers" label="Borrowers" /><Tab value="loans" label="Loans" />
        </Tabs>
        <Pager page={page} size={25} total={q.data?.total ?? 0} onPage={setPage} />
      </Stack>
      {q.data && <Table rows={q.data.items} columns={what === 'borrowers' ? BORROWER_COLUMNS : LOAN_COLUMNS} rowKey={(_, i) => String(i)} label={what} empty="None." />}
    </Box>
  )
}

/**
 * The cooperative's data, as at a cut-off date: borrowers and loans exported from its own system into the template (one workbook) or two CSV files. An import is taken
 * whole or not at all; the rows that are wrong are listed. A batch is generated from the newest import of its cut-off date.
 */
export default function ImportsPage({ admin }: { admin: boolean }) {
  const qc = useQueryClient()
  const note = useNotice()
  const list = useQuery({ queryKey: ['imports'], queryFn: listImports })
  const [cutOff, setCutOff] = useState('')
  const [remark, setRemark] = useState('')
  const [files, setFiles] = useState<{ workbook?: File; borrowers?: File; loans?: File }>({})
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [removing, setRemoving] = useState<DataImport | null>(null)
  const ready = !!cutOff && (!!files.workbook || (!!files.borrowers && !!files.loans))

  const upload = useMutation({
    mutationFn: () => uploadImport(cutOff, files, remark),
    onSuccess: (r) => {
      setOutcome(r)
      if (r.imported && r.import) {
        note.done(`Import ${r.import.ref} taken: ${n(r.import.borrowers)} borrowers and ${n(r.import.loans)} loans as at ${r.import.cut_off_date}.`)
        setFiles({}); setRemark(''); setOpenId(r.import.id)
        void qc.invalidateQueries({ queryKey: ['imports'] })
      }
    },
    onError: note.error,
  })
  const remove = useMutation({
    mutationFn: (reason: string) => removeImport(removing!.id, reason),
    onSuccess: (r) => { note.done(`Import ${r.removed} removed.`); setRemoving(null); setOpenId(null); void qc.invalidateQueries({ queryKey: ['imports'] }) },
  })
  const opened = list.data?.find((i) => i.id === openId) ?? null
  const ledger = useQuery({ queryKey: ['ledger'], queryFn: getLedger, enabled: admin })
  const [starting, setStarting] = useState(false)
  const start = useMutation({
    mutationFn: () => startLedger(opened!.id),
    onSuccess: (r) => { note.done(`The loan ledger started from ${r.importRef}: ${r.members} members, ${r.loans} loans with a balance.`); setStarting(false); void qc.invalidateQueries({ queryKey: ['ledger'] }) },
  })

  const pick = (k: keyof typeof files, accept: string, label: string) => (
    <Button component="label" variant="outlined" startIcon={<FiUpload />}>
      {files[k] ? files[k]!.name : label}
      <input hidden type="file" accept={accept} aria-label={label} onChange={(e) => {
        const f = e.target.files?.[0]
        setOutcome(null)
        setFiles(k === 'workbook' ? { workbook: f } : { ...files, workbook: undefined, [k]: f })
      }} />
    </Button>
  )

  return (
    <Box sx={{ maxWidth: 1180, mx: 'auto', display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h4" component="h1" sx={{ flex: 1 }}>Data imports</Typography>
        <Button startIcon={<FiDownload />} onClick={() => downloadTemplate().catch(note.error)}>Import template (.xlsx)</Button>
      </Box>

      <Box component="section" aria-labelledby="new-import" sx={{ ...card, p: 2 }}>
        <Typography id="new-import" variant="subtitle2" component="h2" sx={{ mb: 1.5 }}>Import borrowers and loans</Typography>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField label="Cut-off date" type="date" value={cutOff} onChange={(e) => setCutOff(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
          {pick('workbook', '.xlsx', 'Excel workbook…')}
          <Typography variant="body2" color="text.secondary">or</Typography>
          {pick('borrowers', '.csv', 'Borrowers CSV…')}
          {pick('loans', '.csv', 'Loans CSV…')}
          <TextField label="Note (optional)" value={remark} onChange={(e) => setRemark(e.target.value)} sx={{ width: 220 }} />
          <Button variant="contained" disabled={!ready || upload.isPending} onClick={() => upload.mutate()}>{upload.isPending ? 'Importing…' : 'Import'}</Button>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Balances and schedule figures as at the cut-off date, from the cooperative&apos;s own system. The template&apos;s Columns sheet says what each column holds.
        </Typography>
        {outcome && !outcome.imported && (
          <Alert severity="error" sx={{ mt: 1.5 }}>
            {outcome.message}
            <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, maxHeight: 220, overflow: 'auto' }}>{outcome.errors.map((e, i) => <li key={i}>{e}</li>)}</Box>
            {outcome.errorCount > outcome.errors.length && <Typography variant="body2">…and {n(outcome.errorCount - outcome.errors.length)} more.</Typography>}
          </Alert>
        )}
        {outcome?.warnings.length ? <Alert severity="warning" sx={{ mt: 1.5 }}>{outcome.warnings.join(' ')}</Alert> : null}
      </Box>

      <Box component="section" aria-label="Imports" sx={{ ...card, p: 2 }}>
        {list.error && <Alert severity="error">{(list.error as Error).message}</Alert>}
        {list.data && <Table rows={list.data} columns={COLUMNS} rowKey={(r) => String(r.id)} label="Imports" maxHeight={260} selected={openId === null ? null : String(openId)}
          onRowClick={(r) => setOpenId(r.id)} empty="Nothing imported yet." />}
      </Box>

      {opened && (
        <Box component="section" aria-labelledby="import-title" sx={{ ...card, p: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1, flexWrap: 'wrap' }}>
            <Typography id="import-title" variant="h5" component="h2">{opened.ref}</Typography>
            <Typography variant="body2" color="text.secondary">cut-off {opened.cut_off_date} · {opened.file_name}</Typography>
            {opened.batches > 0 && <Chip size="small" label={`Used by ${opened.batches} batch${opened.batches === 1 ? '' : 'es'}`} />}
            <Box sx={{ flex: 1 }} />
            {admin && ledger.data && !ledger.data.started && <Button variant="outlined" onClick={() => setStarting(true)}>Start the loan ledger from this import</Button>}
            {admin && opened.batches === 0 && ledger.data?.importRef !== opened.ref && <Button color="error" onClick={() => setRemoving(opened)}>Remove import</Button>}
          </Box>
          {opened.note && <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{opened.note}</Typography>}
          <Rows key={opened.id} imp={opened} />
        </Box>
      )}
      <ReasonDialog open={starting} optional title={`Start the loan ledger from ${opened?.ref ?? ''}?`} confirm="Start the ledger"
        intro={`Its ${opened?.borrowers ?? 0} borrowers become the ledger's members and its ${opened?.open_loans ?? 0} loans with a balance its loans, as at ${opened?.cut_off_date ?? ''}. From then on, payments and new loans are entered under Loan ledger and each month's import is made from it. The ledger starts once.`}
        busy={start.isPending} error={start.error ? (start.error as Error).message : null} onCancel={() => setStarting(false)} onConfirm={() => start.mutate()} />
      <ReasonDialog open={!!removing} title={`Remove import ${removing?.ref ?? ''}?`} confirm="Remove"
        intro="Its borrowers and loans are deleted from this app. No batch was made from it. The audit log keeps that it was removed, by whom and why."
        busy={remove.isPending} error={remove.error ? (remove.error as Error).message : null} onCancel={() => setRemoving(null)} onConfirm={(r) => remove.mutate(r)} />
    </Box>
  )
}

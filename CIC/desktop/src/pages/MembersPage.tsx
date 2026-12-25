import { Alert, Box, Chip, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { CIC_WORDS, getMember, listImports, listMembers, type LoanSent, type MemberBatch, type MemberLoan, type MemberRow, type MemberShow } from '../api'
import { card, MONO } from '../theme'
import { Pager, Table, type Column } from '../ui/Table'

const money = (v: number | null | undefined) => (v == null ? '' : Number(v).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const MODE: Record<number, string> = { 1: 'Daily', 2: 'Weekly', 3: 'Semi-monthly', 4: 'Monthly', 5: 'Quarterly', 6: 'Semi-annual', 7: 'Annual', 9: 'Lump sum' }
const GENDER: Record<string, string> = { 1: 'Male', 2: 'Female' }
const CIVIL: Record<string, string> = { 1: 'Married', 2: 'Single', 3: 'Widowed', 4: 'Separated', 5: 'Divorced' }
const IDS: [string, string][] = [['tin', 'TIN'], ['sss', 'SSS'], ['gsis', 'GSIS'], ['philhealth', 'PhilHealth'], ['pagibig', 'Pag-IBIG']]
/** The numbers the CIC check takes as identification (Pag-IBIG is not one of them). */
const CIC_IDS = ['tin', 'sss', 'philhealth', 'gsis']
const tone = (s: string | null | undefined) => (s === 'ERROR' ? 'error' : s === 'WARNING' ? 'warning' : 'success') as 'error' | 'warning' | 'success'

const fullName = (r: { last_name?: unknown; first_name?: unknown; middle_name?: unknown; suffix?: unknown }) =>
  [[r.last_name, r.first_name].filter(Boolean).join(', '), r.middle_name, r.suffix].filter(Boolean).join(' ')

const loanState = (l: MemberLoan) =>
  l.status === 13 ? 'Written off' : l.status === 14 ? 'In litigation' : l.paid_off_on ? `Paid off ${l.paid_off_on}` : (l.days_past_due ?? 0) > 0 ? `${l.days_past_due} days past due` : 'Current'

const MEMBER_COLUMNS: Column<MemberRow>[] = [
  { key: 'no', label: 'Member no.', value: (r) => <Box component="span" sx={MONO}>{r.branch}-{r.member_no}</Box> },
  { key: 'name', label: 'Name', value: (r) => fullName(r) },
  { key: 'loans', label: 'Open / all loans', align: 'right', value: (r) => `${r.open_loans} / ${r.loans}` },
  { key: 'bal', label: 'Balance', align: 'right', value: (r) => money(r.balance) },
  { key: 'dpd', label: 'Days past due', align: 'right', value: (r) => (r.days_past_due > 0 ? <Box component="span" sx={{ color: 'error.main' }}>{r.days_past_due}</Box> : '') },
]

const LOAN_COLUMNS: Column<MemberLoan>[] = [
  { key: 'contract', label: 'CIC contract no.', value: (l) => <Box component="span" sx={MONO}>{l.contract_no}</Box> },
  { key: 'type', label: 'Loan', value: (l) => `${l.loan_type_name ?? `Type ${l.loan_type}`} · ref ${l.reference_no}` },
  { key: 'rel', label: 'Released', value: (l) => l.released_on },
  { key: 'mat', label: 'Matures', value: (l) => l.matures_on ?? '' },
  { key: 'mode', label: 'Pays', value: (l) => MODE[l.payment_mode] ?? l.payment_mode },
  { key: 'amt', label: 'Amount', align: 'right', value: (l) => money(l.amount) },
  { key: 'bal', label: 'Principal balance', align: 'right', value: (l) => money(l.balance) },
  { key: 'pd', label: 'Principal past due', align: 'right', value: (l) => ((l.past_due_principal ?? 0) > 0 ? money(l.past_due_principal) : '') },
  { key: 'uc', label: 'Unpaid interest and fees', align: 'right', value: (l) => ((l.unpaid_charges ?? 0) > 0 ? money(l.unpaid_charges) : '') },
  { key: 'state', label: 'Standing', value: (l) => loanState(l) },
  { key: 'sent', label: 'Last sent to the CIC', value: (l) => (l.last_sent
    ? <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
        <span>{l.last_sent.ref}</span>
        <Chip size="small" variant="outlined" color={l.last_sent.excluded ? 'default' : tone(l.last_sent.status)} label={l.last_sent.excluded ? 'Left out' : CIC_WORDS[l.last_sent.status]} />
      </Stack>
    : <Typography variant="body2" color="text.secondary">Not yet</Typography>) },
]

const HISTORY_COLUMNS: Column<LoanSent>[] = [
  { key: 'cut', label: 'Cut-off', value: (h) => h.cut_off_date },
  { key: 'ref', label: 'Submission', value: (h) => h.ref },
  { key: 'bal', label: 'Principal balance', align: 'right', value: (h) => money(h.balance) },
  { key: 'pd', label: 'Principal past due', align: 'right', value: (h) => ((h.past_due_principal ?? 0) > 0 ? money(h.past_due_principal) : '') },
  { key: 'uc', label: 'Unpaid interest and fees', align: 'right', value: (h) => ((h.unpaid_charges ?? 0) > 0 ? money(h.unpaid_charges) : '') },
  { key: 'dpd', label: 'Days past due', align: 'right', value: (h) => ((h.days_past_due ?? 0) > 0 ? h.days_past_due : '') },
  { key: 'st', label: 'Sent as', value: (h) => (h.standing === 'CLOSED' ? `Closed${h.paid_off_on ? `, paid off ${h.paid_off_on}` : ''}`
    : h.status === 13 ? 'Open, written off' : h.status === 14 ? 'Open, in litigation' : 'Open') },
]

const BATCH_COLUMNS: Column<MemberBatch>[] = [
  { key: 'ref', label: 'Submission', value: (b) => b.ref },
  { key: 'cut', label: 'Cut-off', value: (b) => b.cut_off_date },
  { key: 'st', label: 'Submission status', value: (b) => CIC_WORDS[b.status] ?? b.status },
  { key: 'subj', label: 'Member record', value: (b) => (b.subject_status ? <Chip size="small" variant="outlined" color={tone(b.subject_status)} label={CIC_WORDS[b.subject_status]} /> : '') },
  { key: 'c', label: 'Loan records', align: 'right', value: (b) => b.contracts },
  { key: 'x', label: 'Left out', value: (b) => (b.excluded ? 'Yes' : '') },
]

/** The details the CIC receives about the member, with a note when no ID number is on file. */
function Detail({ importId, branch, memberNo }: { importId: number | null; branch: number; memberNo: number }) {
  const q = useQuery({ queryKey: ['member', importId, branch, memberNo], queryFn: () => getMember(importId, branch, memberNo) })
  const [loanKey, setLoanKey] = useState<string | null>(null)
  if (q.error) return <Alert severity="error">{(q.error as Error).message}</Alert>
  if (!q.data) return <Typography variant="body2" color="text.secondary">Loading…</Typography>
  const m = q.data.member
  const chosen = q.data.loans.find((l) => l.contract_no === loanKey) ?? q.data.missing.find((l) => l.contract_no === loanKey) ?? null
  const text = (k: string) => (m[k] == null || m[k] === '' ? null : String(m[k]))
  const ids = IDS.filter(([k]) => text(k))
  const address = [text('street'), text('barangay'), text('city'), text('province')].filter(Boolean).join(', ')
  const facts: [string, string | null][] = [
    ['CIC subject no.', q.data.subject_key], ['Birth date', text('birth_date')], ['Gender', GENDER[text('gender') ?? ''] ?? null], ['Civil status', CIVIL[text('civil_status') ?? ''] ?? null],
    ['Mobile', text('mobile')], ['Address', address || null], ['Employer', text('employer')],
    ['Spouse', [text('spouse_first_name'), text('spouse_middle_name'), text('spouse_last_name')].filter(Boolean).join(' ') || null],
  ]
  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box>
        <Typography variant="h5" component="h2">{fullName(m)}</Typography>
        <Typography variant="body2" color="text.secondary">Member {m.branch}-{m.member_no} · as at {q.data.import.cut_off_date} ({q.data.import.ref})</Typography>
      </Box>
      <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '140px 1fr' }, columnGap: 2, rowGap: 0.5 }}>
        {facts.map(([k, v]) => (
          <Box key={k} sx={{ display: 'contents' }}>
            <Typography component="dt" variant="body2" color="text.secondary">{k}</Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0, ...(k === 'CIC subject no.' ? MONO : {}) }}>{v ?? '—'}</Typography>
          </Box>
        ))}
        <Typography component="dt" variant="body2" color="text.secondary">ID numbers</Typography>
        <Box component="dd" sx={{ m: 0 }}>
          {ids.length > 0 && <Typography variant="body2">{ids.map(([k, label]) => `${label} ${text(k)}`).join(' · ')}</Typography>}
          {!CIC_IDS.some((k) => text(k)) && (
            <Typography variant="body2" color="error.main">
              No TIN, SSS, PhilHealth or GSIS number, so the check marks this member as an error. Add one in the cooperative&apos;s system before the next import.
            </Typography>
          )}
        </Box>
      </Box>
      <Box>
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>Loans ({q.data.loans.length})</Typography>
        {q.data.missing.length > 0 && (
          <Alert severity="warning" sx={{ mb: 1 }}>
            The CIC still has {q.data.missing.length === 1 ? 'this loan' : 'these loans'} open, but {q.data.missing.length === 1 ? 'it is' : 'they are'} not in this import,
            so the next submission neither updates nor closes {q.data.missing.length === 1 ? 'it' : 'them'}:{' '}
            {q.data.missing.map((l, i) => (
              <Box component="button" type="button" key={l.contract_no} onClick={() => setLoanKey(l.contract_no)}
                sx={{ font: 'inherit', color: 'inherit', textDecoration: 'underline', background: 'none', border: 0, p: 0, cursor: 'pointer' }}>
                {l.loan_type_name ?? `Type ${l.loan_type}`} ref {l.reference_no} (last sent {l.cut_off_date}){i < q.data.missing.length - 1 ? ', ' : ''}
              </Box>
            ))}. Add {q.data.missing.length === 1 ? 'it' : 'them'} to the cooperative&apos;s export, paid off with the date or with the balance.
          </Alert>
        )}
        <Table rows={q.data.loans} columns={LOAN_COLUMNS} rowKey={(l) => l.contract_no} label="Loans" empty="No loans in this import." maxHeight={320}
          selected={loanKey} onRowClick={(l) => setLoanKey(l.contract_no === loanKey ? null : l.contract_no)} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>Choose a loan to see what the CIC was told about it, submission by submission.</Typography>
      </Box>
      {chosen && (
        <Box>
          <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
            Sent to the CIC: {chosen.loan_type_name ?? `Type ${chosen.loan_type}`} ref {chosen.reference_no} <Box component="span" sx={{ ...MONO, color: 'text.secondary' }}>{chosen.contract_no}</Box>
          </Typography>
          <Table rows={chosen.history} columns={HISTORY_COLUMNS} rowKey={(h) => `${h.ref}-${h.cut_off_date}`} label="Loan history" maxHeight={240}
            empty="Not in any submission that reached Generate File yet. The history starts there." />
        </Box>
      )}
      <Box>
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>Submissions that carried this member</Typography>
        <Table rows={q.data.batches} columns={BATCH_COLUMNS} rowKey={(b) => String(b.id)} label="Submissions" empty="None yet." maxHeight={220} />
      </Box>
    </Box>
  )
}

/**
 * Members and their loans as the CIC receives them, read only, from one import (the newest by default). Nothing is changed here: a wrong detail is corrected in the
 * cooperative's own system and comes back with the next import.
 */
export default function MembersPage() {
  const imports = useQuery({ queryKey: ['imports'], queryFn: listImports })
  const [importId, setImportId] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [term, setTerm] = useState('')
  const [show, setShow] = useState<MemberShow>('all')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<{ branch: number; member_no: number } | null>(null)

  useEffect(() => { const t = window.setTimeout(() => { setTerm(typed.trim()); setPage(0) }, 300); return () => window.clearTimeout(t) }, [typed])
  const q = useQuery({ queryKey: ['members', importId, term, show, page], queryFn: () => listMembers(importId, term, show, page), placeholderData: keepPreviousData })
  const imp = q.data?.import ?? null
  const openKey = open ? `${open.branch}-${open.member_no}` : null

  return (
    <Box sx={{ maxWidth: 1400, mx: 'auto', display: 'grid', gap: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <Typography variant="h4" component="h1" sx={{ flex: 1 }}>Members</Typography>
        <TextField select label="As at" value={importId ?? imp?.id ?? ''} sx={{ width: 260 }} disabled={!imports.data?.length}
          onChange={(e) => { setImportId(Number(e.target.value)); setPage(0); setOpen(null) }}>
          {(imports.data ?? []).map((i) => <MenuItem key={i.id} value={i.id}>{i.cut_off_date} · {i.ref}</MenuItem>)}
        </TextField>
      </Box>
      {q.error && <Alert severity="error">{(q.error as Error).message}</Alert>}
      {q.data && !imp && <Alert severity="info">Nothing imported yet. Import the cooperative&apos;s borrowers and loans under Data imports; its members show here.</Alert>}
      {imp && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: open ? 'minmax(420px, 5fr) 7fr' : '1fr' }, alignItems: 'start' }}>
          <Box component="section" aria-label="Member list" sx={{ ...card, p: 2, display: 'grid', gap: 1.5 }}>
            <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <TextField label="Find a name or member no." value={typed} onChange={(e) => setTyped(e.target.value)} sx={{ flex: 1, minWidth: 200 }} />
              <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v: MemberShow | null) => { if (v) { setShow(v); setPage(0) } }} aria-label="Which members">
                <ToggleButton value="all">All</ToggleButton>
                <ToggleButton value="open">With open loans</ToggleButton>
                <ToggleButton value="pastdue">Past due</ToggleButton>
              </ToggleButtonGroup>
            </Stack>
            <Table rows={q.data?.items ?? []} columns={open ? MEMBER_COLUMNS.filter((c) => c.key !== 'dpd') : MEMBER_COLUMNS} rowKey={(r) => `${r.branch}-${r.member_no}`}
              label="Members" selected={openKey} onRowClick={(r) => setOpen({ branch: r.branch, member_no: r.member_no })} maxHeight={560}
              empty={term || show !== 'all' ? 'No member matches.' : 'This import has no members.'} />
            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}><Pager page={page} size={50} total={q.data?.total ?? 0} onPage={setPage} /></Box>
          </Box>
          {open && (
            <Box component="section" aria-label="Member" sx={{ ...card, p: 2, minWidth: 0 }}>
              <Detail key={`${imp.id}-${openKey}`} importId={imp.id} branch={open.branch} memberNo={open.member_no} />
            </Box>
          )}
        </Box>
      )}
    </Box>
  )
}

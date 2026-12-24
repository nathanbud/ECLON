import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FiPlus } from 'react-icons/fi'
import { addLedgerMember, changeLedgerMember, getLedgerMember, listLedgerMembers, MEMBER_FIELDS, type LedgerMember, type LedgerMemberRow, type MemberField } from '../../api'
import { useNotice } from '../../notices'
import { card, MONO } from '../../theme'
import { Pager, Table, type Column } from '../../ui/Table'
import { fullName, money } from './words'

const LABEL: Record<MemberField, string> = {
  last_name: 'Last name', first_name: 'First name', middle_name: 'Middle name', suffix: 'Suffix', gender: 'Gender', civil_status: 'Civil status', birth_date: 'Birth date',
  tin: 'TIN', sss: 'SSS', gsis: 'GSIS', philhealth: 'PhilHealth', pagibig: 'Pag-IBIG', mobile: 'Mobile', street: 'Street', barangay: 'Barangay', city: 'City / town',
  province: 'Province', prov_street: 'Provincial street', prov_barangay: 'Provincial barangay', prov_city: 'Provincial city', prov_province: 'Provincial province',
  employer: 'Employer', spouse_first_name: "Spouse's first name", spouse_last_name: "Spouse's last name", spouse_middle_name: "Spouse's middle name", beneficiaries: 'Beneficiaries',
}
const GROUPS: [string, MemberField[]][] = [
  ['Name', ['last_name', 'first_name', 'middle_name', 'suffix', 'gender', 'civil_status', 'birth_date']],
  ['Identification and contact', ['tin', 'sss', 'gsis', 'philhealth', 'pagibig', 'mobile', 'employer']],
  ['Address', ['street', 'barangay', 'city', 'province']],
  ['Provincial address', ['prov_street', 'prov_barangay', 'prov_city', 'prov_province']],
  ['Spouse and beneficiaries', ['spouse_last_name', 'spouse_first_name', 'spouse_middle_name', 'beneficiaries']],
]
const GENDER = [['', '—'], ['1', 'Male'], ['2', 'Female']]
const CIVIL = [['', '—'], ['2', 'Single'], ['1', 'Married'], ['3', 'Widowed'], ['4', 'Separated'], ['5', 'Divorced']]

const COLUMNS: Column<LedgerMemberRow>[] = [
  { key: 'no', label: 'Member no.', value: (r) => <Box component="span" sx={MONO}>{r.branch}-{r.member_no}</Box> },
  { key: 'name', label: 'Name', value: (r) => fullName(r) },
  { key: 'birth', label: 'Birth date', value: (r) => r.birth_date ?? '' },
  { key: 'tin', label: 'TIN', value: (r) => r.tin ?? '' },
  { key: 'loans', label: 'Loans', align: 'right', value: (r) => r.loans },
]

/** Adds a member or changes one's details; a change asks its reason. */
function MemberForm({ open, member, onClose, onSaved }: { open: boolean; member: LedgerMember | null; onClose: () => void; onSaved: (m: LedgerMember) => void }) {
  const [branch, setBranch] = useState('1')
  const [no, setNo] = useState('')
  const [v, setV] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  useEffect(() => {
    if (!open) return
    setReason('')
    setV(Object.fromEntries(MEMBER_FIELDS.map((k) => [k, member?.[k] == null ? '' : String(member[k])])))
    setBranch(member ? String(member.branch) : '1'); setNo(member ? String(member.member_no) : '')
  }, [open, member])
  const save = useMutation({
    mutationFn: () => (member ? changeLedgerMember(member.branch, member.member_no, v, reason.trim()) : addLedgerMember(Number(branch), Number(no), v)),
    onSuccess: onSaved,
  })
  const field = (k: MemberField) => {
    const common = { key: k, label: LABEL[k], value: v[k] ?? '', onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) }
    if (k === 'gender' || k === 'civil_status') {
      return <TextField {...common} select>{(k === 'gender' ? GENDER : CIVIL).map(([c, w]) => <MenuItem key={c} value={c}>{w}</MenuItem>)}</TextField>
    }
    if (k === 'birth_date') return <TextField {...common} type="date" slotProps={{ inputLabel: { shrink: true } }} />
    return <TextField {...common} required={k === 'last_name' || k === 'first_name'} />
  }
  const ready = !!v.last_name?.trim() && !!v.first_name?.trim() && (member ? !!reason.trim() : !!branch && !!no)
  return (
    <Dialog open={open} onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="md" aria-labelledby="member-form-title">
      <DialogTitle id="member-form-title">{member ? `Change ${member.branch}-${member.member_no}` : 'Add a member'}</DialogTitle>
      <DialogContent>
        {!member && (
          <Stack direction="row" spacing={1.5} sx={{ mt: 1, mb: 2 }}>
            <TextField label="Branch" value={branch} onChange={(e) => setBranch(e.target.value.replace(/\D/g, ''))} sx={{ width: 110 }} required />
            <TextField label="Member no. (as in your system)" value={no} onChange={(e) => setNo(e.target.value.replace(/\D/g, ''))} sx={{ width: 260 }} required />
          </Stack>
        )}
        {GROUPS.map(([title, keys]) => (
          <Box key={title} sx={{ mb: 2, mt: member ? 1 : 0 }}>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>{title}</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 1.5 }}>{keys.map(field)}</Box>
          </Box>
        ))}
        {member && <TextField label="Reason for the change (kept in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth multiline minRows={2} required />}
        {save.error && <Alert severity="error" sx={{ mt: 1.5 }}>{(save.error as Error).message}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button variant="contained" disabled={!ready || save.isPending} onClick={() => save.mutate()}>{member ? 'Save the change' : 'Add the member'}</Button>
      </DialogActions>
    </Dialog>
  )
}

/** The members kept in the ledger: their details are what the next month's file carries. */
export default function LedgerMembers({ onLoan }: { onLoan: (id: number) => void }) {
  const qc = useQueryClient()
  const note = useNotice()
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<{ branch: number; member_no: number } | null>(null)
  const [form, setForm] = useState<'add' | 'edit' | null>(null)
  const list = useQuery({ queryKey: ['ledger-members', q, page], queryFn: () => listLedgerMembers(q, page), placeholderData: keepPreviousData })
  const detail = useQuery({ queryKey: ['ledger-member', open?.branch, open?.member_no], queryFn: () => getLedgerMember(open!.branch, open!.member_no), enabled: !!open })
  const m = detail.data

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box component="section" aria-label="Ledger members" sx={{ ...card, p: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ mb: 1.5, alignItems: 'center' }}>
          <TextField label="Find a member (name or number)" value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} sx={{ width: 320 }} />
          <Box sx={{ flex: 1 }} />
          <Pager page={page} size={50} total={list.data?.total ?? 0} onPage={setPage} />
          <Button variant="contained" startIcon={<FiPlus />} onClick={() => setForm('add')}>Add a member</Button>
        </Stack>
        {list.error && <Alert severity="error">{(list.error as Error).message}</Alert>}
        {list.data && <Table rows={list.data.items} columns={COLUMNS} rowKey={(r) => `${r.branch}-${r.member_no}`} label="Members" maxHeight={300}
          selected={open ? `${open.branch}-${open.member_no}` : null} onRowClick={(r) => setOpen({ branch: r.branch, member_no: r.member_no })} empty="No member found." />}
      </Box>

      {m && (
        <Box component="section" aria-labelledby="ledger-member-title" sx={{ ...card, p: 2 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', mb: 1.5 }}>
            <Typography id="ledger-member-title" variant="h5" component="h2">{fullName(m)}</Typography>
            <Typography variant="body2" color="text.secondary" sx={MONO}>{m.branch}-{m.member_no}</Typography>
            <Box sx={{ flex: 1 }} />
            {m.changed_by && <Typography variant="body2" color="text.secondary">Last changed by {m.changed_by}, {String(m.changed_at).slice(0, 16).replace('T', ' ')}</Typography>}
            <Button variant="outlined" onClick={() => setForm('edit')}>Change details</Button>
          </Stack>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 1, mb: 2 }}>
            {MEMBER_FIELDS.filter((k) => m[k] != null && m[k] !== '' && !['last_name', 'first_name', 'middle_name', 'suffix'].includes(k)).map((k) => (
              <Box key={k}>
                <Typography variant="body2" color="text.secondary">{LABEL[k]}</Typography>
                <Typography variant="body2">{k === 'gender' ? GENDER.find((g) => g[0] === String(m[k]))?.[1] : k === 'civil_status' ? CIVIL.find((g) => g[0] === String(m[k]))?.[1] : String(m[k])}</Typography>
              </Box>
            ))}
          </Box>
          <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>Loans</Typography>
          <Table rows={m.loans} rowKey={(l) => String(l.id)} label="Member's loans" onRowClick={(l) => onLoan(l.id)} empty="No loan in the ledger." maxHeight={240} columns={[
            { key: 'c', label: 'CIC contract no.', value: (l) => <Box component="span" sx={MONO}>{l.contract_no}</Box> },
            { key: 't', label: 'Loan', value: (l) => `${l.loan_type_name ?? `Type ${l.loan_type}`} · ref ${l.reference_no}` },
            { key: 'r', label: 'Released', value: (l) => l.released_on },
            { key: 'a', label: 'Amount', align: 'right', value: (l) => money(l.amount) },
            { key: 'b', label: 'Balance', align: 'right', value: (l) => money(l.balance) },
          ]} />
        </Box>
      )}

      <MemberForm open={!!form} member={form === 'edit' ? m ?? null : null} onClose={() => setForm(null)} onSaved={(saved) => {
        note.done(form === 'edit' ? `Member ${saved.branch}-${saved.member_no} changed.` : `Member ${saved.branch}-${saved.member_no} added.`)
        setForm(null); setOpen({ branch: saved.branch, member_no: saved.member_no })
        void qc.invalidateQueries({ queryKey: ['ledger-members'] }); void qc.invalidateQueries({ queryKey: ['ledger-member'] }); void qc.invalidateQueries({ queryKey: ['ledger'] })
      }} />
    </Box>
  )
}

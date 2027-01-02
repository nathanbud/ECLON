import { Box, Button, Chip, IconButton, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { FiPlus, FiTrash2 } from 'react-icons/fi'
import { approveChargeSheet, closeChargeSheet, createChargeSheet, getChargeSheet, getChargeSheets, searchPostingAccounts, type ChargeSheet, type ChargeType } from './api'
import { Hinted, PageTitle, ReasonDialog } from './appleUi'
import { displayName } from './clients'
import { DatabaseChangeNotice } from './DatabaseChangeNotice'
import { appBackground, glass } from './glass'
import { useLeaveGuard } from './leaveGuard'
import MemberSearchBox from './MemberSearchBox'
import MoneyField from './MoneyField'
import { fmtDate } from './profile/format'
import { useMe } from './session'
import { AccountPicker } from './ui/AccountPicker'
import { Alert } from './ui/Alert'
import { ConfirmButton } from './ui/dialogs'
import { money, tabular } from './ui/format'
import { LoadingBlock, LoadingRow } from './ui/Loading'
import { notifyError } from './ui/notices'

const STATE: Record<ChargeSheet['status'], { label: string; color: 'default' | 'success' | 'warning' | 'error' }> = {
  PENDING: { label: 'Waiting for approval', color: 'warning' },
  POSTED: { label: 'Posted', color: 'success' },
  REJECTED: { label: 'Rejected', color: 'error' },
  WITHDRAWN: { label: 'Withdrawn', color: 'default' },
}

/**
 * Accounting > Member charges: what members took on credit (the canteen), entered as one total per member for a day or a week. One person enters the sheet;
 * another accountant or administrator approves it, which posts it. The server checks the rights and the lines again each time.
 */
export default function ChargesPage() {
  const me = useMe()
  const q = useQuery({ queryKey: ['charge-sheets'], queryFn: getChargeSheets, refetchInterval: 30_000, retry: false })
  const [entering, setEntering] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const role = (r: string) => me.roles.some((x) => x.replace('ROLE_', '') === r)
  const mayApprove = me.admin || role('ACCOUNTANT')
  const mayEnter = mayApprove || role('BOOKKEEPER')
  const sheets = q.data?.sheets ?? []
  const types = q.data?.types ?? []

  return (
    <Box component="main" sx={(t) => ({ background: appBackground(t), minHeight: 'calc(100dvh - 44px)', p: 3 })}>
      <PageTitle title="Member charges">
        What members took on credit, such as meals at the canteen: one total per member for a day or a week. One person enters the sheet and another accountant or
        administrator approves it. Approving adds the amounts to what each member owes and posts the total to the ledger. Members pay at the teller window. A wrong
        charge already posted is corrected with a debit/credit memo.
      </PageTitle>
      {q.data && !q.data.setUp && <DatabaseChangeNotice>Member charges are not set up in this database yet.</DatabaseChangeNotice>}
      {q.data?.setUp && !types.some((t) => t.ready) && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {types.length === 0
            ? 'There is nothing to charge to yet. An administrator adds an account type, such as Canteen, in Settings > Products > Account types under accounts receivable, and links its current balance to a chart account.'
            : 'The account types have no chart account yet. An administrator links the current balance of each in Settings > Products > Account types.'}
        </Alert>
      )}
      {entering
        ? <Entry types={types} branch={me.branchCode ?? 1} onDone={(id) => { setEntering(false); if (id) setOpen(id) }} />
        : (
          <Box sx={(t) => ({ ...glass(t), p: 2 })}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
              <Typography variant="subtitle2" component="h2" sx={{ flex: 1 }}>Charge sheets</Typography>
              {mayEnter && <Button variant="contained" startIcon={<FiPlus />} disabled={!types.some((t) => t.ready)} onClick={() => setEntering(true)}>New charges</Button>}
            </Box>
            <Table size="small" aria-label="Charge sheets">
              <TableHead>
                <TableRow><TableCell>Date</TableCell><TableCell>For</TableCell><TableCell align="right">Members</TableCell><TableCell align="right">Total</TableCell><TableCell>Entered by</TableCell><TableCell>Status</TableCell></TableRow>
              </TableHead>
              <TableBody>
                <LoadingRow q={q} what="the charge sheets" />
                {q.data?.setUp && sheets.length === 0 && <TableRow><TableCell colSpan={6}><Typography color="text.secondary">No charges entered yet.</Typography></TableCell></TableRow>}
                {sheets.map((s) => {
                  const toggle = () => setOpen(open === s.id ? null : s.id)
                  return (
                    <Fragment key={s.id}>
                      <TableRow hover tabIndex={0} selected={open === s.id} aria-label={`Open ${s.reference}, ${s.description}`} sx={{ cursor: 'pointer' }} onClick={toggle}
                        onKeyDown={(e) => { if (e.key === 'Enter') toggle() }}>
                        <TableCell>{fmtDate(s.date)}</TableCell>
                        <TableCell>
                          <Typography sx={{ fontWeight: 500 }}>{s.description}</Typography>
                          <Typography variant="body2" color="text.secondary">{s.type ?? `Type ${s.typeCode}`} · {s.reference}</Typography>
                        </TableCell>
                        <TableCell align="right" sx={tabular}>{s.members}</TableCell>
                        <TableCell align="right" sx={tabular}>{money(s.total)}</TableCell>
                        <TableCell>{s.createdBy}</TableCell>
                        <TableCell><Chip size="small" variant="outlined" color={STATE[s.status].color} label={STATE[s.status].label} /></TableCell>
                      </TableRow>
                      {open === s.id && <TableRow><TableCell colSpan={6}><SheetView sheet={s} mayApprove={mayApprove} me={me.username} /></TableCell></TableRow>}
                    </Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </Box>
        )}
    </Box>
  )
}

/** One sheet under its row: the members, what each owes now, and the next step for the person looking. */
function SheetView({ sheet: s, mayApprove, me }: { sheet: ChargeSheet; mayApprove: boolean; me: string }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['charge-sheets', s.id, s.status], queryFn: () => getChargeSheet(s.id) })
  const [asking, setAsking] = useState<'reject' | 'withdraw' | null>(null)
  const refresh = () => { for (const k of ['charge-sheets', 'inbox', 'member-receivables']) void qc.invalidateQueries({ queryKey: [k] }) }
  const approve = useMutation({ mutationFn: () => approveChargeSheet(s.id), onSuccess: refresh, onError: (e) => { notifyError(e); refresh() }, meta: { done: `Posted: ${money(s.total)} charged to ${s.members} member${s.members === 1 ? '' : 's'}.` } })
  const close = useMutation({
    mutationFn: (v: { how: 'reject' | 'withdraw'; why: string }) => closeChargeSheet(s.id, v.how, v.why), onSuccess: () => { setAsking(null); refresh() }, onError: notifyError,
    meta: { done: (_: unknown, v: unknown) => ((v as { how: string }).how === 'reject' ? 'Rejected. Nothing was posted.' : 'Withdrawn. Nothing was posted.') },
  })
  const mine = s.createdBy.toLowerCase() === me.toLowerCase()
  const busy = approve.isPending || close.isPending
  const lines = q.data?.lines ?? []
  const again = lines.filter((l) => l.alsoOn).length
  return (
    <Box sx={{ py: 1, display: 'grid', gap: 1 }}>
      <Typography variant="body2" color="text.secondary">
        Credited to {s.creditAccount}{s.creditTitle ? ` ${s.creditTitle}` : ''}
        {s.decidedBy ? ` · ${STATE[s.status].label} by ${s.decidedBy}, ${fmtDate(s.decidedAt!)}` : ''}{s.documentNo ? ` as debit/credit memo ${s.documentNo}` : ''}{s.decisionNote ? `: ${s.decisionNote}` : ''}
      </Typography>
      <LoadingBlock q={q} what="the members on this sheet" />
      {s.status === 'PENDING' && again > 0 && (
        <Alert severity="warning">{again} of these members {again === 1 ? 'is' : 'are'} also on another sheet for the same day. Check that the charges were not entered twice.</Alert>
      )}
      {q.data && (
        <Table size="small" aria-label={`Members on ${s.reference}`}>
          <TableHead><TableRow><TableCell>Member</TableCell><TableCell align="right">Charge</TableCell><TableCell align="right">Owes now</TableCell><TableCell>Note</TableCell></TableRow></TableHead>
          <TableBody>
            {lines.map((l) => (
              <TableRow key={l.lineNo}>
                <TableCell>{l.name ?? 'Member'} <Typography variant="body2" component="span" color="text.secondary">{l.clientId}</Typography></TableCell>
                <TableCell align="right" sx={tabular}>{money(l.amount)}</TableCell>
                <TableCell align="right" sx={tabular}>{money(l.owed)}</TableCell>
                <TableCell>
                  {l.note} {l.overLimit && <Chip size="small" variant="outlined" color="warning" label="Over the credit limit" />}
                  {s.status === 'PENDING' && l.alsoOn && <Chip size="small" variant="outlined" color="warning" label={`Also on ${l.alsoOn}`} />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {s.status === 'PENDING' && (
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
          {mine && <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>Another accountant or an administrator approves it.</Typography>}
          {mine && <Button color="inherit" disabled={busy} onClick={() => setAsking('withdraw')}>Withdraw…</Button>}
          {!mine && mayApprove && <Button color="inherit" disabled={busy} onClick={() => setAsking('reject')}>Reject…</Button>}
          {!mine && mayApprove && (
            <ConfirmButton variant="contained" disabled={busy || !q.data} title="Post these charges?" confirmLabel="Post"
              message={`${money(s.total)} is added to what ${s.members} member${s.members === 1 ? ' owes' : 's owe'}, dated ${fmtDate(s.date)}, and credited to ${s.creditTitle ?? s.creditAccount}. It cannot be edited afterwards.`}
              onConfirm={() => approve.mutate()}>Approve and post…</ConfirmButton>
          )}
        </Box>
      )}
      <ReasonDialog open={asking != null} title={asking === 'reject' ? 'Reject these charges' : 'Withdraw these charges'} confirm={asking === 'reject' ? 'Reject' : 'Withdraw'} danger={asking === 'reject'}
        busy={close.isPending} error={null} intro="Nothing is posted. The sheet is kept with your reason; the charges can be entered again on a new one."
        onCancel={() => setAsking(null)} onConfirm={(why) => asking && close.mutate({ how: asking, why })} />
    </Box>
  )
}

interface Draft { clientId: number; name: string; amount: string; note: string }
const today = () => new Date().toLocaleDateString('en-CA')

/** A new sheet, in the page rather than a pop-up, so a click elsewhere does not lose what was typed. Picking a member adds a row and puts the cursor in its amount. */
function Entry({ types, branch, onDone }: { types: ChargeType[]; branch: number; onDone: (id?: number) => void }) {
  const qc = useQueryClient()
  const ready = types.filter((t) => t.ready)
  const [type, setType] = useState(ready[0])
  const [date, setDate] = useState(today())
  const [description, setDescription] = useState('')
  const [credit, setCredit] = useState({ code: ready[0]?.creditAccount ?? '', description: ready[0]?.creditTitle ?? '' })
  const [lines, setLines] = useState<Draft[]>([])
  useLeaveGuard(lines.length > 0 || description ? 'The charges you are entering are not saved.' : null)
  const save = useMutation({
    mutationFn: () => createChargeSheet({ typeCode: type.typeCode, date, description: description.trim(), creditAccount: credit.code, lines: lines.map((l) => ({ clientId: l.clientId, amount: Number(l.amount), note: l.note.trim() || null })) }),
    onSuccess: (d) => { void qc.invalidateQueries({ queryKey: ['charge-sheets'] }); onDone(d.sheet.id) }, onError: notifyError,
    meta: { done: 'Saved. Another accountant or an administrator approves it, which posts it.' },
  })
  const set = (i: number, p: Partial<Draft>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const focusAmount = (clientId: number) => setTimeout(() => document.getElementById(`charge-${clientId}`)?.focus(), 0)
  const add = (clientId: number, name: string) => {
    // picked again: the cursor goes to the row already there, since a member has one total
    setLines((ls) => (ls.some((l) => l.clientId === clientId) ? ls : [...ls, { clientId, name, amount: '', note: '' }]))
    focusAmount(clientId)
  }
  const total = lines.reduce((n, l) => n + (Number(l.amount) || 0), 0)
  const missing = [description.trim().length < 3 && 'what the charges are for', !date && 'the date', !credit.code && 'the account to credit', lines.length === 0 && 'at least one member',
    lines.some((l) => !(Number(l.amount) > 0)) && 'an amount for every member'].filter(Boolean)
  return (
    <Box component="section" aria-label="New charges" sx={(t) => ({ ...glass(t), p: 2, display: 'grid', gap: 2 })}>
      <Typography variant="subtitle2" component="h2">New charges</Typography>
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField select size="small" label="Charge to" value={type.typeCode} sx={{ minWidth: 180 }}
          onChange={(e) => { const t = ready.find((x) => x.typeCode === Number(e.target.value))!; setType(t); setCredit({ code: t.creditAccount ?? '', description: t.creditTitle ?? '' }) }}>
          {ready.map((t) => <MenuItem key={t.typeCode} value={t.typeCode}>{t.name ?? `Type ${t.typeCode}`}</MenuItem>)}
        </TextField>
        <TextField size="small" type="date" label="Date" value={date} onChange={(e) => setDate(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
        <TextField size="small" label="What for" placeholder="e.g. Canteen, 4 to 8 January" value={description} onChange={(e) => setDescription(e.target.value)} sx={{ flex: 1, minWidth: 220 }} slotProps={{ htmlInput: { maxLength: 200 } }} />
        <Hinted tip="The income account the charges go to, such as canteen sales. The next sheet starts with the same one.">
          <AccountPicker code={credit.code} desc={credit.description} label="Credit to" placeholder="Credit to" width={260} showName search={(s) => searchPostingAccounts(branch, s)} recentKey="charges"
            onPick={(a) => setCredit(a ?? { code: '', description: '' })} />
        </Hinted>
      </Box>
      <MemberSearchBox onPick={(id, m) => add(id.clientId, displayName(m))} width="min(480px, 100%)" />
      {lines.length > 0 && (
        <Table size="small" aria-label="Members charged">
          <TableHead><TableRow><TableCell>Member</TableCell><TableCell align="right" sx={{ width: 180 }}>Amount</TableCell><TableCell>Note (optional)</TableCell><TableCell sx={{ width: 48 }} /></TableRow></TableHead>
          <TableBody>
            {lines.map((l, i) => (
              <TableRow key={l.clientId}>
                <TableCell>{l.name} <Typography variant="body2" component="span" color="text.secondary">{l.clientId}</Typography></TableCell>
                <TableCell><MoneyField id={`charge-${l.clientId}`} size="small" hiddenLabel fullWidth value={l.amount} onValueChange={(v) => set(i, { amount: v })} slotProps={{ htmlInput: { 'aria-label': `Amount of ${l.name}` } }} /></TableCell>
                <TableCell><TextField size="small" hiddenLabel fullWidth value={l.note} onChange={(e) => set(i, { note: e.target.value })} slotProps={{ htmlInput: { 'aria-label': `Note of ${l.name}`, maxLength: 100 } }} /></TableCell>
                <TableCell><IconButton size="small" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><FiTrash2 /></IconButton></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="subtitle2" component="p" sx={tabular}>{lines.length} member{lines.length === 1 ? '' : 's'} · {money(total)}</Typography>
          {missing.length > 0 && <Typography variant="body2" color="text.secondary">Still needed: {missing.join(', ')}</Typography>}
        </Box>
        <Button color="inherit" disabled={save.isPending} onClick={() => onDone()}>Cancel</Button>
        <Button variant="contained" disabled={missing.length > 0 || save.isPending} onClick={() => save.mutate()}>Save for approval</Button>
      </Box>
    </Box>
  )
}

import { Box, Button, Chip, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { FiActivity, FiCheck, FiPlus, FiSave, FiSend, FiTrash2, FiX } from 'react-icons/fi'
import {
  cancelGlSlAdjustment, createGlSlAdjustment, getGlSlAdjustment, getGlSlMemberAccounts, glSlAdjustmentStep, listGlSlAdjustments, previewGlSlAdjustment,
  searchPostingAccounts, type GlSlAdjustment, type GlSlAdjustmentRequest, type GlSlCategory, type GlSlFigure, type GlSlLine,
} from './api'
import { ReasonDialog } from './appleUi'
import { Panel, ReadOnly, ToolButton, Toolbar, Totals } from './BackOfficeParts'
import DocumentsPanel from './DocumentsPanel'
import { EntryStepStatus } from './EntryStepStatus'
import { useLeaveGuard } from './leaveGuard'
import MoneyField from './MoneyField'
import { useMe } from './session'
import { Alert } from './ui/Alert'
import { AccountPicker } from './ui/AccountPicker'
import { ConfirmButton } from './ui/dialogs'
import { money } from './ui/format'
import { LoadingRow } from './ui/Loading'
import { notifyError } from './ui/notices'

const CATEGORIES: { value: GlSlCategory; label: string; note: string }[] = [
  { value: 'SL_GL_DIFFERENCE', label: 'Clear a difference between a control account and its members', note: 'Found on Reports > SL reconciliation or at End Day' },
  { value: 'PRIOR_POSTING', label: 'Correct an earlier posting in both ledgers', note: 'An old entry that reached one ledger and not the other' },
  { value: 'OPENING_BALANCE', label: 'Correct an opening balance', note: 'A starting balance brought in wrongly' },
  { value: 'OTHER', label: 'Other approved correction', note: 'Say exactly what in the reason' },
]

/** A line as the person types it. */
interface Draft { kind: 'MEMBER' | 'LEDGER'; client: string; accountKey: string; account: string; accountName: string; debit: string; credit: string; note: string }
const blank = (kind: Draft['kind'] = 'LEDGER'): Draft => ({ kind, client: '', accountKey: '', account: '', accountName: '', debit: '', credit: '', note: '' })

/** A member number and that member's loans, savings, time deposits and share capital, to choose one. */
function MemberAccount({ branchCode, n, d, onChange }: { branchCode: number; n: number; d: Draft; onChange: (d: Draft) => void }) {
  const id = Number(d.client) || 0
  const q = useQuery({ queryKey: ['glsl-member-accounts', branchCode, id], queryFn: () => getGlSlMemberAccounts(branchCode, id), enabled: id > 0, retry: false })
  const list = q.data?.accounts ?? []
  const keyOf = (a: { slc: number; typeCode: number; refNo: number }) => `${a.slc}/${a.typeCode}/${a.refNo}`
  return (
    <Stack direction="row" spacing={1}>
      <TextField size="small" label={`Line ${n}: member number`} value={d.client} inputMode="numeric" sx={{ width: 150 }}
        onChange={(e) => onChange({ ...d, client: e.target.value.replace(/\D/g, ''), accountKey: '' })}
        error={!!q.error} helperText={q.error ? (q.error as Error).message : q.data?.clientName ?? ' '} />
      <TextField select size="small" label={`Line ${n}: member account`} value={list.some((a) => keyOf(a) === d.accountKey) ? d.accountKey : ''} disabled={list.length === 0}
        sx={{ minWidth: 260 }} onChange={(e) => onChange({ ...d, accountKey: e.target.value })}
        helperText={id > 0 && q.isSuccess && list.length === 0 ? 'No loans, savings, time deposits or share capital.' : ' '}>
        {list.map((a) => <MenuItem key={keyOf(a)} value={keyOf(a)}>{a.kind}: {a.type} #{a.refNo} · {money(a.balance)}</MenuItem>)}
      </TextField>
    </Stack>
  )
}

function Figures({ figures }: { figures: GlSlFigure[] }) {
  return (
    <Table size="small" aria-label="Reconciliation">
      <TableHead>
        <TableRow><TableCell>Control accounts</TableCell><TableCell align="right">Difference now</TableCell><TableCell align="right">After</TableCell><TableCell /></TableRow>
      </TableHead>
      <TableBody>
        {figures.map((f) => (
          <TableRow key={f.title}>
            <TableCell>{f.title}</TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(Math.abs(f.before))}</TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(Math.abs(f.after))}</TableCell>
            <TableCell><Chip size="small" color={f.widens ? 'error' : 'success'} label={f.widens ? 'Wider' : Math.abs(f.after) === 0 ? 'Reconciled' : 'Narrower'} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function Lines({ lines }: { lines: GlSlLine[] }) {
  return (
    <Table size="small" aria-label="Ledger lines">
      <TableHead>
        <TableRow>
          <TableCell>Account</TableCell><TableCell>Member account</TableCell><TableCell>Note</TableCell>
          <TableCell align="right">Debit</TableCell><TableCell align="right">Credit</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {lines.map((l) => (
          <TableRow key={l.lineNo}>
            <TableCell>
              {l.account ?? '—'}
              {l.accountTitle ? <Typography variant="body2" component="span" color="text.secondary" sx={{ ml: 1 }}>{l.accountTitle}</Typography> : null}
              {l.kind === 'LEDGER' && l.control && <Chip size="small" color="warning" variant="outlined" label="Control account" sx={{ ml: 1 }} />}
            </TableCell>
            <TableCell>{l.clientId ? `${l.clientId} ${l.clientName ?? ''} · ${l.accountType ?? 'Account'} #${l.refNo}` : 'Ledger only'}</TableCell>
            <TableCell>{l.note ?? ''}</TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.debit ? money(l.debit) : ''}</TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.credit ? money(l.credit) : ''}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function NewAdjustment({ branchCode, onSaved }: { branchCode: number; onSaved: (id: number) => void }) {
  const [category, setCategory] = useState<GlSlCategory>('SL_GL_DIFFERENCE')
  const [authority, setAuthority] = useState('')
  const [reason, setReason] = useState('')
  const [lines, setLines] = useState<Draft[]>([blank('LEDGER'), blank('LEDGER')])
  const [figures, setFigures] = useState<GlSlFigure[] | null>(null)
  const dirty = !!(authority || reason || lines.some((l) => l.debit || l.credit || l.account || l.client))
  useLeaveGuard(dirty ? 'The GL/SL adjustment has not been saved.' : null)
  const set = (i: number, d: Draft) => { setLines(lines.map((x, j) => (j === i ? d : x))); setFigures(null) }

  const req: GlSlAdjustmentRequest = {
    branchCode, category, authority, reason,
    lines: lines.map((l) => {
      const [slc, typeCode, refNo] = l.kind === 'MEMBER' && l.accountKey ? l.accountKey.split('/').map(Number) : [null, null, null]
      return { kind: l.kind, clientId: l.kind === 'MEMBER' ? Number(l.client) || null : null, slc, typeCode, refNo, account: l.kind === 'LEDGER' ? l.account || null : null,
        debit: Number(l.debit) || null, credit: Number(l.credit) || null, note: l.note || null }
    }),
  }
  const [debounced, setDebounced] = useState(req)
  const reqText = JSON.stringify(req)
  useEffect(() => { const t = setTimeout(() => setDebounced(req), 300); return () => clearTimeout(t) }, [reqText]) // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useQuery({ queryKey: ['glsl-preview', debounced], queryFn: () => previewGlSlAdjustment(debounced, false), retry: false, placeholderData: keepPreviousData })
  const ready = !!preview.data?.ready && JSON.stringify(debounced) === reqText
  const reconcile = useMutation({ mutationFn: () => previewGlSlAdjustment(req, true), onSuccess: (p) => setFigures(p.reconciliation), onError: notifyError })
  const save = useMutation({ meta: { done: 'GL/SL adjustment saved as a draft. Attach its supporting document, then send it for review.' },
    mutationFn: () => createGlSlAdjustment(req), onSuccess: (a) => onSaved(a.id), onError: notifyError })
  const debit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0), credit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0)

  return (
    <Panel>
      <Box component="form" id="glsl-adjustment-entry" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate() }}
        sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 3, rowGap: 1.5, maxWidth: 940 }}>
        <TextField select size="small" label="Why it is needed" value={category} onChange={(e) => setCategory(e.target.value as GlSlCategory)}
          helperText={CATEGORIES.find((c) => c.value === category)?.note}>
          {CATEGORIES.map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
        </TextField>
        <TextField size="small" label="Authority" value={authority} onChange={(e) => setAuthority(e.target.value)} placeholder="e.g. BR 2026-14"
          helperText="The board resolution or the approval’s reference" slotProps={{ htmlInput: { maxLength: 120 } }} />
        <TextField multiline minRows={2} size="small" label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} sx={{ gridColumn: '1 / -1' }}
          placeholder="e.g. Journal 2336 of 19 April 2024 posted the savings side twice; the members’ savings are right" slotProps={{ htmlInput: { maxLength: 500 } }} />
      </Box>

      <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: 'block', mt: 2 }}>Lines</Typography>
      <Table size="small" aria-label="Adjustment lines">
        <TableHead>
          <TableRow><TableCell>On</TableCell><TableCell>Account</TableCell><TableCell>Debit</TableCell><TableCell>Credit</TableCell><TableCell>Note</TableCell><TableCell /></TableRow>
        </TableHead>
        <TableBody>
          {lines.map((l, i) => (
            <TableRow key={i}>
              <TableCell>
                <TextField select size="small" label={`Line ${i + 1}: on`} value={l.kind} onChange={(e) => set(i, blank(e.target.value as Draft['kind']))} sx={{ minWidth: 150 }}>
                  <MenuItem value="LEDGER">Ledger account</MenuItem>
                  <MenuItem value="MEMBER">Member’s account</MenuItem>
                </TextField>
              </TableCell>
              <TableCell>
                {l.kind === 'LEDGER'
                  ? <AccountPicker code={l.account} desc={l.accountName} label={`Line ${i + 1}: ledger account`} width={320} showName placeholder="Select account number or name"
                      search={(q) => searchPostingAccounts(branchCode, q)} recentKey="coop.glslRecentAccounts"
                      onPick={(a) => set(i, { ...l, account: a?.code ?? '', accountName: a?.description ?? '' })} />
                  : <MemberAccount branchCode={branchCode} n={i + 1} d={l} onChange={(d) => set(i, d)} />}
              </TableCell>
              <TableCell><MoneyField size="small" label={`Line ${i + 1}: debit`} value={l.debit} onValueChange={(v) => set(i, { ...l, debit: v, credit: v ? '' : l.credit })} sx={{ width: 140 }} /></TableCell>
              <TableCell><MoneyField size="small" label={`Line ${i + 1}: credit`} value={l.credit} onValueChange={(v) => set(i, { ...l, credit: v, debit: v ? '' : l.debit })} sx={{ width: 140 }} /></TableCell>
              <TableCell><TextField size="small" label={`Line ${i + 1}: note`} value={l.note} onChange={(e) => set(i, { ...l, note: e.target.value })} slotProps={{ htmlInput: { maxLength: 120 } }} /></TableCell>
              <TableCell>
                <IconButton aria-label={`Remove line ${i + 1}`} disabled={lines.length <= 2} onClick={() => { setLines(lines.filter((_, j) => j !== i)); setFigures(null) }}><FiTrash2 /></IconButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Button startIcon={<FiPlus />} onClick={() => setLines([...lines, blank('LEDGER')])} sx={{ mt: 1 }}>Add line</Button>
      <Totals debit={debit} credit={credit} />

      {preview.data && preview.data.problems.length > 0 && dirty && (
        <Alert severity="warning" sx={{ mt: 1 }}>{preview.data.problems.map((p) => <div key={p}>{p}</div>)}</Alert>
      )}
      {ready && preview.data && <Box sx={{ mt: 2 }}><Typography variant="overline" color="text.secondary">What it will post</Typography><Lines lines={preview.data.lines} /></Box>}
      {figures && <Box sx={{ mt: 2 }}><Typography variant="overline" color="text.secondary">Reconciliation</Typography><Figures figures={figures} /></Box>}
      <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: 'flex-end' }}>
        <Button startIcon={<FiActivity />} disabled={!ready || reconcile.isPending} onClick={() => reconcile.mutate()}>
          {reconcile.isPending ? 'Reconciling…' : 'Check reconciliation'}
        </Button>
        <Button type="submit" form="glsl-adjustment-entry" variant="contained" startIcon={<FiSave />} disabled={!ready || save.isPending}>Save GL/SL adjustment</Button>
      </Stack>
    </Panel>
  )
}

function AdjustmentView({ id, onClose }: { id: number; onClose: () => void }) {
  const me = useMe()
  const qc = useQueryClient()
  const detail = useQuery({ queryKey: ['glsl-adjustment', id], queryFn: () => getGlSlAdjustment(id) })
  const [cancelling, setCancelling] = useState(false)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['glsl-adjustment', id] }); void qc.invalidateQueries({ queryKey: ['glsl-adjustments'] }) }
  const step = useMutation({ mutationFn: (s: 'submit' | 'approve' | 'post') => glSlAdjustmentStep(id, s), onSuccess: refresh, onError: notifyError,
    meta: { done: (_: unknown, s: unknown) => (s === 'submit' ? 'Sent for review. An administrator approves it.' : s === 'approve' ? 'Approved. A third person posts it.' : 'Posted to the general ledger and the members’ accounts.') } })
  const cancel = useMutation({ mutationFn: (reason: string) => cancelGlSlAdjustment(id, reason), onSuccess: () => { setCancelling(false); refresh() }, meta: { done: 'GL/SL adjustment cancelled.' } })
  const d = detail.data
  if (detail.error) return <Alert severity="error">{(detail.error as Error).message}</Alert>
  if (!d) return <Typography color="text.secondary">Opening the GL/SL adjustment…</Typography>
  const a = d.summary
  const user = me.username.toLowerCase()
  const mine = a.createdBy.toLowerCase() === user
  return (
    <Box>
      <Toolbar>
        <ToolButton icon={<FiX />} label="Close" hint="Back to a new GL/SL adjustment" onClick={onClose} />
      </Toolbar>
      <Stack direction="row" spacing={3} sx={{ my: 2, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <ReadOnly label="Control No." value={a.reference} />
        <EntryStepStatus status={a.status} />
        <Chip size="small" variant="outlined" label={a.categoryWords} />
        <ReadOnly label="Authority" value={a.authority} />
        <ReadOnly label="Made by" value={a.createdBy} />
        {a.approvedBy && <ReadOnly label="Approved by" value={a.approvedBy} />}
        {a.postedBy && <ReadOnly label="Posted by" value={a.postedBy} />}
        {a.documentNo && <ReadOnly label="Journal" value={a.documentNo} />}
      </Stack>
      <Typography variant="body2" sx={{ mb: 1 }}>{a.reason}</Typography>
      {d.cancelReason && <Alert severity="info" sx={{ mb: 1 }}>Cancelled: {d.cancelReason}</Alert>}
      <Lines lines={d.lines} />
      {d.reconciliation && <Alert severity="success" sx={{ mt: 1 }}>Reconciled when posted: {d.reconciliation}</Alert>}
      {d.problems.length > 0 && <Alert severity="warning" sx={{ mt: 1 }}>{d.problems.map((p) => <div key={p}>{p}</div>)}</Alert>}
      <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {a.status === 'DRAFT' && (mine || me.admin) && <Button startIcon={<FiSend />} variant="contained" disabled={step.isPending} onClick={() => step.mutate('submit')}>Send for review</Button>}
        {a.status === 'FOR_REVIEW' && !mine && me.admin && <Button startIcon={<FiCheck />} variant="contained" disabled={step.isPending} onClick={() => step.mutate('approve')}>Approve</Button>}
        {a.status === 'APPROVED' && !mine && a.approvedBy?.toLowerCase() !== user && (
          <ConfirmButton variant="contained" title="Post the GL/SL adjustment?" confirmLabel="Post" disabled={step.isPending} onConfirm={() => step.mutate('post')}
            message={<>It writes <b>{money(a.total)}</b> to the general ledger and the members’ accounts on its lines, dated today’s business date, after reconciling the control accounts again. A posted adjustment cannot be edited.</>}>Post</ConfirmButton>
        )}
        {['DRAFT', 'FOR_REVIEW', 'APPROVED'].includes(a.status) && (mine || me.admin) && <Button startIcon={<FiX />} onClick={() => setCancelling(true)}>Cancel…</Button>}
      </Stack>
      <ReasonDialog open={cancelling} title="Cancel the GL/SL adjustment?" intro="Nothing was posted, so nothing changes in the ledgers." confirm="Cancel it" danger busy={cancel.isPending}
        error={cancel.error ? (cancel.error as Error).message : null} onCancel={() => { setCancelling(false); cancel.reset() }} onConfirm={(r) => cancel.mutate(r)} />
      <Panel>
        <Typography variant="subtitle2" component="p" sx={{ mb: 1 }}>Supporting documents</Typography>
        <DocumentsPanel entityType="GLSL_ADJUSTMENT" entityId={a.reference} />
      </Panel>
    </Box>
  )
}

/**
 * GL/SL adjustments (Back Office > GL/SL Adjustment): the controlled exception for a correction that must move a control account by itself, which the
 * General Journal, the memo and the loan adjustment refuse. Its own fields (why, the authority, the reason) and lines on members' accounts or chart accounts.
 * A supporting document, an administrator's approval and a third person to post; refused if it would widen a control account's difference from its members.
 */
export default function GlSlAdjustmentsTab({ branchCode }: { branchCode: number }) {
  const [openId, setOpenId] = useState<number | null>(null)
  const [formKey, setFormKey] = useState(0)
  const list = useQuery({ queryKey: ['glsl-adjustments', branchCode], queryFn: () => listGlSlAdjustments(branchCode), enabled: branchCode > 0 })
  const rows: GlSlAdjustment[] = list.data ?? []
  return (
    <Box>
      {openId === null
        ? <NewAdjustment key={formKey} branchCode={branchCode} onSaved={(id) => { setFormKey((k) => k + 1); void list.refetch(); setOpenId(id) }} />
        : <AdjustmentView id={openId} onClose={() => setOpenId(null)} />}
      <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: 'block', mt: 3 }}>Recent GL/SL adjustments</Typography>
      <Table size="small" aria-label="GL/SL adjustments">
        <TableHead>
          <TableRow>
            <TableCell>Control No.</TableCell><TableCell>Why</TableCell><TableCell>Authority</TableCell><TableCell align="right">Amount</TableCell>
            <TableCell>Status</TableCell><TableCell>Made by</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          <LoadingRow q={list} what="the GL/SL adjustments" />
          {list.isSuccess && rows.length === 0 && <TableRow><TableCell colSpan={6}><Typography variant="body2" color="text.secondary">No GL/SL adjustments yet.</Typography></TableCell></TableRow>}
          {rows.map((a) => (
            <TableRow key={a.id} hover tabIndex={0} selected={a.id === openId} aria-label={`Open ${a.reference}`} sx={{ cursor: 'pointer' }}
              onClick={() => setOpenId(a.id)} onKeyDown={(k) => { if (k.key === 'Enter') { k.preventDefault(); setOpenId(a.id) } }}>
              <TableCell>{a.reference}</TableCell>
              <TableCell>{a.categoryWords}</TableCell>
              <TableCell>{a.authority}</TableCell>
              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(a.total)}</TableCell>
              <TableCell><EntryStepStatus status={a.status} /></TableCell>
              <TableCell>{a.createdBy}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  )
}

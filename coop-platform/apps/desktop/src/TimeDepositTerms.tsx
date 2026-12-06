import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiPlus } from 'react-icons/fi'
import { getTdTerms, saveTdTerm, type TdTerm, type TdTermRates } from './api'
import { Hinted, listTable, ReasonDialog, SectionLabel, Surface } from './appleUi'
import { DatabaseChangeNotice } from './DatabaseChangeNotice'
import { Alert } from './ui/Alert'
import { LoadingRow } from './ui/Loading'
import { notifyError } from './ui/notices'
import { tabular } from './ui/format'

/** A term in words beside its days: 365 days is "1 year", 180 "6 months". */
export function termWords(days: number) {
  if (days % 365 === 0) return `${days / 365} year${days === 365 ? '' : 's'}`
  if (days % 30 === 0 && days < 365) return `${days / 30} month${days === 30 ? '' : 's'}`
  return null
}
const pct = (n: number) => `${n}%`
const range = (min: number, max: number) => (min === max ? 'that rate only' : `${pct(min)} to ${pct(max)}`)
const KIND_WORDS = { LOCK_IN: 'Lock In', SHORT_TERM: 'Short Term' } as const

type Editing = { mode: 'add'; from?: TdTermRates } | { mode: 'change'; term: TdTerm }

/**
 * The terms a time deposit type offers and the rate for each (Settings > Products, a time deposit type). Once a type has terms here, the teller window offers only
 * those, at the standard rate; a rate outside the allowed range needs a supervisor. A type with none still offers what its certificates used in the last year,
 * listed here as a starting point. A term is switched off, never deleted.
 */
export function TimeDepositTermsCard({ typeCode, typeName, editable, onSaved }: { typeCode: number; typeName: string; editable: boolean; onSaved: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['td-terms', typeCode], queryFn: () => getTdTerms(typeCode) })
  const [editing, setEditing] = useState<Editing | null>(null)
  const [switching, setSwitching] = useState<TdTerm | null>(null)
  const saved = (msg: string) => { void qc.invalidateQueries({ queryKey: ['td-terms', typeCode] }); onSaved(msg) }
  const toggle = useMutation({
    mutationFn: ({ t, reason }: { t: TdTerm; reason: string }) => saveTdTerm(typeCode, t.termDays, { standard: t.standard, min: t.min, max: t.max, disabled: !t.disabled, reason }),
    onSuccess: (_, { t }) => { setSwitching(null); saved(`The ${t.termDays}-day term of ${typeName} was switched ${t.disabled ? 'on' : 'off'}.`) },
  })
  const d = q.data
  const own = d?.own ?? []
  const canEdit = editable && d?.ready !== false

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1 }}>
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
          <SectionLabel>Terms and rates</SectionLabel>
          {d && (d.kind ? <Chip size="small" label={KIND_WORDS[d.kind]} sx={{ mb: 0.5 }} /> : <Chip size="small" color="warning" variant="outlined" label="Not named Lock In or Short Term" sx={{ mb: 0.5 }} />)}
        </Box>
        {canEdit && <Button size="small" startIcon={<FiPlus />} onClick={() => setEditing({ mode: 'add' })} sx={{ mb: 0.5 }}>Add a term</Button>}
      </Box>
      {d && !d.kind && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          Interest on this type is not worked out until it is named a Lock In or a Short Term type in Settings &gt; System &gt; Policies.
        </Alert>
      )}
      {d && !d.ready && <Box sx={{ mb: 1 }}><DatabaseChangeNotice>This database is not set up for time deposit terms yet.</DatabaseChangeNotice></Box>}
      <Surface label="Terms and rates">
        <Table size="small" aria-label="Terms and rates" sx={(t) => listTable(t)}>
          <TableHead><TableRow><TableCell>Term</TableCell><TableCell align="right">Standard rate</TableCell><TableCell>Allowed without a supervisor</TableCell><TableCell>Changed by</TableCell><TableCell sx={{ width: 170 }} /></TableRow></TableHead>
          <TableBody>
            <LoadingRow q={q} what="the terms" />
            {own.map((t) => (
              <TableRow key={t.termDays} hover>
                <TableCell>
                  <Box component="span" sx={tabular}>{t.termDays} days</Box>
                  {termWords(t.termDays) && <Typography variant="body2" component="span" color="text.secondary"> · {termWords(t.termDays)}</Typography>}
                  {t.disabled && <Chip size="small" label="Off" sx={{ ml: 1 }} />}
                </TableCell>
                <TableCell align="right" sx={tabular}>{pct(t.standard)}</TableCell>
                <TableCell sx={tabular}>{range(t.min, t.max)}</TableCell>
                <TableCell>{t.updatedBy}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {canEdit && <Button size="small" onClick={() => setEditing({ mode: 'change', term: t })}>Change</Button>}
                  {canEdit && <Button size="small" color={t.disabled ? 'primary' : 'error'} onClick={() => { toggle.reset(); setSwitching(t) }}>{t.disabled ? 'Switch on' : 'Switch off'}</Button>}
                </TableCell>
              </TableRow>
            ))}
            {d && own.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} sx={{ py: 2, color: 'text.secondary' }}>
                  {d.used.length > 0
                    ? 'No terms set up. Until there are, the teller window offers what this type’s certificates used in the last year:'
                    : 'No terms set up, and no certificate of this type in the last year, so nothing can be placed in it yet. Add the terms it offers.'}
                </TableCell>
              </TableRow>
            )}
            {d && own.length === 0 && d.used.map((u) => (
              <TableRow key={`used-${u.termDays}`}>
                <TableCell sx={{ color: 'text.secondary' }}>
                  <Box component="span" sx={tabular}>{u.termDays} days</Box>{termWords(u.termDays) && ` · ${termWords(u.termDays)}`} <Chip size="small" variant="outlined" label="Used" sx={{ ml: 0.5 }} />
                </TableCell>
                <TableCell align="right" sx={[tabular, { color: 'text.secondary' }]}>{pct(u.usual)}</TableCell>
                <TableCell sx={[tabular, { color: 'text.secondary' }]}>{range(u.min, u.max)}</TableCell>
                <TableCell />
                <TableCell align="right">{canEdit && <Button size="small" onClick={() => setEditing({ mode: 'add', from: u })}>Set up this term</Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Surface>
      {editing && d && (
        <TermDialog typeCode={typeCode} typeName={typeName} editing={editing} maxRate={d.maxRate} taken={own.map((t) => t.termDays)} onClose={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); saved(msg) }} />
      )}
      <ReasonDialog open={switching != null} title={switching?.disabled ? `Switch on the ${switching?.termDays}-day term` : `Switch off the ${switching?.termDays}-day term`}
        intro={switching?.disabled ? 'The teller window will offer it again.' : 'The teller window will stop offering it. Certificates already placed for it are not changed.'}
        confirm={switching?.disabled ? 'Switch on' : 'Switch off'} danger={!switching?.disabled} busy={toggle.isPending} error={toggle.error ? (toggle.error as Error).message : null}
        onCancel={() => setSwitching(null)} onConfirm={(reason) => switching && toggle.mutate({ t: switching, reason })} />
    </Box>
  )
}

const num = (s: string) => (s.trim() === '' ? NaN : Number(s))
const decimal = (s: string) => s.replace(/[^\d.]/g, '')

/** Adding a term (its days and rates; no reason, as adding changes nothing) or changing one's rates (with a reason, kept in the audit log). */
function TermDialog({ typeCode, typeName, editing, maxRate, taken, onClose, onSaved }: {
  typeCode: number; typeName: string; editing: Editing; maxRate: number; taken: number[]; onClose: () => void; onSaved: (msg: string) => void
}) {
  const start = editing.mode === 'change' ? editing.term : editing.from ? { termDays: editing.from.termDays, standard: editing.from.usual, min: editing.from.min, max: editing.from.max } : null
  const [days, setDays] = useState(start ? String(start.termDays) : '')
  const [standard, setStandard] = useState(start ? String(start.standard) : '')
  const [min, setMin] = useState(start ? String(start.min) : '')
  const [max, setMax] = useState(start ? String(start.max) : '')
  const [reason, setReason] = useState('')
  const changing = editing.mode === 'change'
  const n = { days: Number(days), standard: num(standard), min: num(min), max: num(max) }
  const problems = [
    !changing && days !== '' && taken.includes(n.days) && 'This type already has that term; change it in the list instead.',
    !changing && days !== '' && (n.days < 1 || n.days > 3660) && 'The term must be from 1 to 3660 days.',
    [n.standard, n.min, n.max].every((x) => !Number.isNaN(x)) && (n.min > n.standard || n.standard > n.max) && 'The standard rate must be from the lowest to the highest rate.',
    !Number.isNaN(n.max) && n.max > maxRate && `The highest rate cannot be above ${maxRate}% a year, the cooperative's limit (Settings > System > Policies).`,
  ].filter(Boolean) as string[]
  const filled = days !== '' && [n.standard, n.min, n.max].every((x) => !Number.isNaN(x) && x > 0) && (!changing || reason.trim() !== '')
  const save = useMutation({
    onError: notifyError,
    mutationFn: () => saveTdTerm(typeCode, n.days, { standard: n.standard, min: n.min, max: n.max, disabled: changing ? editing.term.disabled : false, reason: changing ? reason.trim() : '' }),
    onSuccess: () => onSaved(changing ? `The ${n.days}-day term of ${typeName} was changed.` : `${typeName} now offers a ${n.days}-day term at ${n.standard}%.`),
  })
  const ready = filled && problems.length === 0 && !save.isPending
  const words = termWords(n.days)

  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="td-term-title">
      <Box component="form" onSubmit={(e: React.FormEvent) => { e.preventDefault(); if (ready) save.mutate() }}>
        <DialogTitle id="td-term-title">{changing ? `Change the ${editing.term.termDays}-day term` : `Add a term to ${typeName}`}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.75}>
            <Hinted tip="How long the money is placed, in days. 365 is a year; the certificate matures this many days after it is placed.">
              <TextField required fullWidth autoFocus={!changing} label="Term (days)" value={days} disabled={changing} onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 4))}
                helperText={words ?? undefined} slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
            </Hinted>
            <Hinted tip="The rate the teller window fills in for this term, in percent a year.">
              <TextField required fullWidth autoFocus={changing} label="Standard rate (% a year)" value={standard} onChange={(e) => { const v = decimal(e.target.value); setStandard(v); if (!changing && min === '' && max === '') { setMin(v); setMax(v) } }}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
            </Hinted>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.75 }}>
              <Hinted tip="A cashier may give a rate from the lowest to the highest without asking; outside it a supervisor has to allow it.">
                <TextField required fullWidth label="Lowest rate" value={min} onChange={(e) => setMin(decimal(e.target.value))} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
              </Hinted>
              <TextField required fullWidth label="Highest rate" value={max} onChange={(e) => setMax(decimal(e.target.value))} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
            </Box>
            {changing && <TextField required fullWidth multiline minRows={2} label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />}
            {problems.map((p) => <Typography key={p} variant="body2" color="error">{p}</Typography>)}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!ready}>{changing ? 'Save' : 'Add term'}</Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}

import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { recordLoanSecurity, type LoanSecurity, type LoanSecurityKind } from './api'
import { InfoTip, SectionLabel, Surface } from './appleUi'
import { money } from './FoTransactionForm'
import { notifyError } from './ui/notices'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const WORDS: Record<LoanSecurityKind, { title: string; provider: string; reference: string; on: string }> = {
  LIEN: { title: 'Mortgage inscription', provider: 'Registry', reference: 'Entry number', on: 'Inscribed on' },
  INSURANCE: { title: 'Insurance or Loan Protection Plan', provider: 'Insurer or plan', reference: 'Policy or certificate number', on: 'Cover starts' },
}

/** Whether a record's insurance is in force today and covers the loan. */
const coverProblem = (r: LoanSecurity, amount: number) => {
  const t = today()
  if (r.doneOn > t || (r.validUntil ?? '') < t) return 'not in force today'
  if ((r.amount ?? 0) < amount) return `covers less than ${money(amount)}`
  return null
}

/**
 * The mortgage inscription and the insurance a loan needs before its money is released (CDA MC 2024-07), on the Approval and Loan Release steps.
 * The inscription is asked for only when the loan is secured by real estate or a chattel. The newest record of each kind counts.
 */
export default function LoanSecuritiesCard({ applicationId, amount, records, lienNeeded, available, canRecord, onSaved }: {
  applicationId: number; amount: number; records: LoanSecurity[]; lienNeeded: boolean; available: boolean; canRecord: boolean; onSaved: () => void
}) {
  const [open, setOpen] = useState<LoanSecurityKind | null>(null)
  const [provider, setProvider] = useState('')
  const [reference, setReference] = useState('')
  const [doneOn, setDoneOn] = useState(today())
  const [until, setUntil] = useState('')
  const [covered, setCovered] = useState('')
  const [note, setNote] = useState('')
  const start = (k: LoanSecurityKind) => {
    setOpen(k); setProvider(''); setReference(''); setDoneOn(today()); setUntil(''); setCovered(k === 'INSURANCE' ? amount.toFixed(2) : ''); setNote('')
  }
  const save = useMutation({
    mutationFn: () => recordLoanSecurity(applicationId, {
      kind: open!, provider: provider.trim(), reference: reference.trim(), doneOn, note: note.trim() || null,
      validUntil: open === 'INSURANCE' ? until : null, amount: open === 'INSURANCE' ? Number(covered) : null,
    }),
    meta: { done: 'Recorded.' },
    onSuccess: () => { setOpen(null); onSaved() },
    onError: (e) => { notifyError(e) },
  })
  const ins = open === 'INSURANCE'
  const ready = provider.trim().length >= 2 && reference.trim() !== '' && doneOn !== '' && (!ins || (until !== '' && until >= doneOn && Number(covered) > 0))
  const kinds: LoanSecurityKind[] = lienNeeded ? ['LIEN', 'INSURANCE'] : ['INSURANCE']
  const w = open ? WORDS[open] : null

  return (
    <Box sx={{ mt: 2 }}>
      <SectionLabel>
        Lien and insurance{' '}
        <InfoTip label="About lien and insurance">
          No loan on real estate or a chattel is released before its mortgage is inscribed, and every loan is covered by insurance or a Loan Protection Plan (CDA MC 2024-07). The release voucher in Front Office waits for these records.
        </InfoTip>
      </SectionLabel>
      <Surface label="Lien and insurance">
        {!available && <Typography sx={{ p: 1.5 }} color="text.secondary">This database is not set up for these records yet.</Typography>}
        {available && kinds.map((kind, i) => {
          const latest = records.find((r) => r.kind === kind)
          const problem = latest && kind === 'INSURANCE' ? coverProblem(latest, amount) : null
          return (
            <Box key={kind} sx={(t) => ({ display: 'flex', gap: 1.5, alignItems: 'flex-start', p: 1.5, borderTop: i ? `1px solid ${t.palette.divider}` : 'none' })}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" component="p">{WORDS[kind].title}</Typography>
                {latest ? (
                  <>
                    <Typography variant="body2">
                      {latest.provider} · {latest.reference} · {kind === 'LIEN' ? `inscribed ${latest.doneOn}` : `${latest.doneOn} to ${latest.validUntil}, covers ${money(latest.amount ?? 0)}`}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">recorded by {latest.recordedBy}{latest.note ? ` · ${latest.note}` : ''}</Typography>
                    {problem && <Chip size="small" color="warning" variant="outlined" label={problem} sx={{ mt: 0.5 }} />}
                  </>
                ) : <Chip size="small" color="warning" variant="outlined" label="Not recorded" sx={{ mt: 0.5 }} />}
              </Box>
              {canRecord && <Button onClick={() => start(kind)} aria-label={`Record the ${WORDS[kind].title.toLowerCase()}`}>{latest ? 'Record again' : 'Record'}</Button>}
            </Box>
          )
        })}
      </Surface>
      <Dialog open={open != null} onClose={save.isPending ? undefined : () => setOpen(null)} maxWidth="sm" fullWidth aria-labelledby="loan-security-title">
        <DialogTitle id="loan-security-title">{w?.title}</DialogTitle>
        {w && (
          <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
            <TextField required label={w.provider} value={provider} onChange={(e) => setProvider(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }}
              placeholder={ins ? 'e.g. CLIMBS Life' : 'e.g. Registry of Deeds, Benguet'} />
            <Box sx={{ display: 'flex', gap: 2 }}>
              <TextField required fullWidth label={w.reference} value={reference} onChange={(e) => setReference(e.target.value)} slotProps={{ htmlInput: { maxLength: 60 } }} />
              <TextField required type="date" label={w.on} value={doneOn} onChange={(e) => setDoneOn(e.target.value)}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: ins ? {} : { max: today() } }} />
            </Box>
            {ins && (
              <Box sx={{ display: 'flex', gap: 2 }}>
                <TextField required type="date" label="Cover ends" value={until} onChange={(e) => setUntil(e.target.value)} error={until !== '' && until < doneOn}
                  helperText={until !== '' && until < doneOn ? 'On or after the day it starts' : undefined} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: doneOn } }} />
                <TextField required fullWidth label="Amount covered" value={covered} onChange={(e) => setCovered(e.target.value.replace(/[^0-9.]/g, ''))}
                  error={covered !== '' && Number(covered) < amount} helperText={covered !== '' && Number(covered) < amount ? `Less than the ${money(amount)} loan: the release waits for full cover` : undefined}
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
              </Box>
            )}
            <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={ins ? '' : 'e.g. TCT T-998, the property inscribed'} slotProps={{ htmlInput: { maxLength: 500 } }} />
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setOpen(null)} disabled={save.isPending}>Cancel</Button>
          <Button variant="contained" disabled={!ready || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

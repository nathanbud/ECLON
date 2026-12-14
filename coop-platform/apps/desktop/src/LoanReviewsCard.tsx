import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { recordLoanReview, type LoanReview, type LoanReviewKind } from './api'
import { InfoTip, SectionLabel, Surface } from './appleUi'
import { money } from './FoTransactionForm'
import { notifyError } from './ui/notices'

const KINDS: { kind: LoanReviewKind; title: string; findings: string }[] = [
  { kind: 'CREDIT_INVESTIGATION', title: 'Credit investigation', findings: 'What the investigation found' },
  { kind: 'COUNSELLING', title: 'Counselling', findings: 'What was discussed with the borrower' },
]
const RECOMMENDATIONS = [
  { id: 'APPROVE', name: 'Approve' },
  { id: 'APPROVE_LOWER', name: 'Approve a lower amount' },
  { id: 'DECLINE', name: 'Decline' },
]
const recommendationText = (r: LoanReview) =>
  r.recommendation === 'APPROVE_LOWER' ? `recommends ${money(r.recommendedAmount ?? 0)}` : r.recommendation === 'DECLINE' ? 'recommends declining' : 'recommends approval'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * The credit investigation and the borrower's counselling of a loan application (CDA MC 2024-07), on the Verification and Approval steps. The newest
 * record of each kind is shown; a new one is kept beside the earlier ones. Approve waits for both while the cooperative requires them.
 */
export default function LoanReviewsCard({ applicationId, amount, reviews, available, canRecord, onSaved }: {
  applicationId: number; amount: number; reviews: LoanReview[]; available: boolean; canRecord: boolean; onSaved: () => void
}) {
  const [open, setOpen] = useState<LoanReviewKind | null>(null)
  const [doneOn, setDoneOn] = useState(today())
  const [doneBy, setDoneBy] = useState('')
  const [recommendation, setRecommendation] = useState('')
  const [lower, setLower] = useState('')
  const [findings, setFindings] = useState('')
  const start = (k: LoanReviewKind) => { setOpen(k); setDoneOn(today()); setDoneBy(''); setRecommendation(''); setLower(''); setFindings('') }
  const save = useMutation({
    mutationFn: () => recordLoanReview(applicationId, {
      kind: open!, doneOn, doneBy: doneBy.trim(), findings: findings.trim(),
      recommendation: open === 'CREDIT_INVESTIGATION' ? recommendation : null,
      recommendedAmount: open === 'CREDIT_INVESTIGATION' && recommendation === 'APPROVE_LOWER' ? Number(lower) : null,
    }),
    meta: { done: 'Recorded.' },
    onSuccess: () => { setOpen(null); onSaved() },
    onError: (e) => { notifyError(e) },
  })
  const ci = open === 'CREDIT_INVESTIGATION'
  const lowerOk = recommendation !== 'APPROVE_LOWER' || (Number(lower) > 0 && Number(lower) < amount)
  const ready = doneOn !== '' && doneBy.trim().length >= 2 && findings.trim().length >= 10 && (!ci || (recommendation !== '' && lowerOk))

  return (
    <Box sx={{ mt: 2 }}>
      <SectionLabel>
        Credit investigation and counselling{' '}
        <InfoTip label="About credit investigation and counselling">No loan is approved without a prior credit investigation, its report part of the loan file, and the borrower is counselled before release (CDA MC 2024-07). Record each once done; a later record is kept beside the earlier one.</InfoTip>
      </SectionLabel>
      <Surface label="Credit investigation and counselling">
        {!available && <Typography sx={{ p: 1.5 }} color="text.secondary">This database is not set up for these records yet.</Typography>}
        {available && KINDS.map(({ kind, title }, i) => {
          const latest = reviews.find((r) => r.kind === kind)
          const earlier = reviews.filter((r) => r.kind === kind).length - 1
          return (
            <Box key={kind} sx={(t) => ({ display: 'flex', gap: 1.5, alignItems: 'flex-start', p: 1.5, borderTop: i ? `1px solid ${t.palette.divider}` : 'none' })}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" component="p">{title}</Typography>
                {latest ? (
                  <>
                    <Typography variant="body2" color="text.secondary">
                      {latest.doneOn} by {latest.doneBy}{latest.recommendation ? ` · ${recommendationText(latest)}` : ''} · recorded by {latest.recordedBy}
                      {earlier > 0 ? ` · ${earlier} earlier ${earlier === 1 ? 'record' : 'records'}` : ''}
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>{latest.findings}</Typography>
                  </>
                ) : <Chip size="small" color="warning" variant="outlined" label="Not recorded" sx={{ mt: 0.5 }} />}
              </Box>
              {canRecord && <Button onClick={() => start(kind)} aria-label={`Record the ${title.toLowerCase()}`}>{latest ? 'Record again' : 'Record'}</Button>}
            </Box>
          )
        })}
      </Surface>
      <Dialog open={open != null} onClose={save.isPending ? undefined : () => setOpen(null)} maxWidth="sm" fullWidth aria-labelledby="loan-review-title">
        <DialogTitle id="loan-review-title">{ci ? 'Credit investigation' : 'Counselling'}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 2, pt: '8px !important' }}>
          <Box sx={{ display: 'flex', gap: 2 }}>
            <TextField required type="date" label="Done on" value={doneOn} onChange={(e) => setDoneOn(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today() } }} />
            <TextField required fullWidth label={ci ? 'Investigated by' : 'Counselled by'} value={doneBy} onChange={(e) => setDoneBy(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
          </Box>
          {ci && (
            <Box sx={{ display: 'flex', gap: 2 }}>
              <TextField select required fullWidth label="Recommendation" value={recommendation} onChange={(e) => setRecommendation(e.target.value)}>
                {RECOMMENDATIONS.map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
              </TextField>
              {recommendation === 'APPROVE_LOWER' && (
                <TextField required label="Amount recommended" value={lower} onChange={(e) => setLower(e.target.value.replace(/[^0-9.]/g, ''))} error={lower !== '' && !lowerOk}
                  helperText={lower !== '' && !lowerOk ? `Less than ${money(amount)}` : undefined} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
              )}
            </Box>
          )}
          <TextField required multiline minRows={4} maxRows={10} label={KINDS.find((k) => k.kind === open)?.findings ?? 'Findings'} value={findings}
            onChange={(e) => setFindings(e.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(null)} disabled={save.isPending}>Cancel</Button>
          <Button variant="contained" disabled={!ready || save.isPending} onClick={() => save.mutate()}>Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

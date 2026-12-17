import { Box, Checkbox, FormControlLabel, TextField, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { listSingleHand } from './api'
import { glass } from './glass'
import { Allowed } from './ui/Allowed'

/** The steps whose different-people rule an administrator can lift for one person (SingleHandGrants.STEPS), in that order. */
const ALONE_STEPS: { step: string; label: string; note: string }[] = [
  { step: 'LOAN_VERIFY', label: 'Verify a loan application', note: 'One they encoded themselves' },
  { step: 'LOAN_APPROVE', label: 'Approve a loan application', note: 'One they encoded or verified; also disapprove it' },
  { step: 'RELEASE_APPROVE', label: 'Approve a loan release voucher', note: 'One they encoded, or whose application they approved' },
  { step: 'RELEASE_POST', label: 'Post a loan release', note: 'A release voucher they encoded or approved' },
  { step: 'VOUCHER_APPROVE', label: 'Approve a Cash or Check Voucher', note: 'One they encoded' },
  { step: 'VOUCHER_POST', label: 'Post a Cash or Check Voucher', note: 'One they encoded or approved' },
]

/** Working alone as edited and not saved yet: the steps ticked, the reason, and whether a step was added (which needs the reason). */
export interface AloneDraft { steps: string[]; reason: string; adds: boolean }

/**
 * Working alone, beside a person's Loans section: normally the encoder, the verifier, the approver and the release's approver and poster are
 * different people. For when too few people are present, an administrator lifts that one step at a time. Ticked while editing and saved with the
 * window's Save, like the loan steps beside it; adding a step needs a reason, and every change is recorded.
 */
export default function LoansAloneCard({ username, enabled, self, editing, draft, onChange }: {
  username: string; enabled: boolean; self: boolean; editing: boolean
  draft: AloneDraft | null
  onChange: (d: AloneDraft | null) => void
}) {
  const single = useQuery({ queryKey: ['single-hand'], queryFn: listSingleHand })
  const grant = (single.data ?? []).find((g) => g.username.toLowerCase() === username.toLowerCase())
  const saved = grant?.steps ?? []
  const steps = draft?.steps ?? saved
  const live = editing && enabled && !self && !single.isLoading
  const why = self ? 'You cannot allow this for yourself.' : !enabled ? 'Switch the account on first.' : null
  const tick = (step: string, on: boolean) => {
    const next = ALONE_STEPS.map((s) => s.step).filter((x) => (x === step ? on : steps.includes(x)))
    const same = next.length === saved.length && next.every((x) => saved.includes(x))
    onChange(same ? null : { steps: next, reason: draft?.reason ?? '', adds: next.some((x) => !saved.includes(x)) })
  }
  return (
    <Box component="section" aria-label="Working alone" sx={(t) => ({ p: 1.5, mb: 1.5, breakInside: 'avoid', ...glass(t) })}>
      <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 1 }} color="text.secondary">Working alone</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {grant ? `Allowed by ${grant.grantedBy}: ${grant.reason}` : why ?? 'When too few people are present: lets this person take a step that is normally another person’s.'}
      </Typography>
      <Box sx={{ display: 'grid', gap: 1.25 }}>
        {ALONE_STEPS.map((s) => {
          const on = steps.includes(s.step)
          const hint = <Typography variant="body2" sx={{ ml: live ? 3.75 : 3.25, mt: live ? -0.75 : 0 }} color="text.secondary">{s.note}</Typography>
          if (!live) return <Box key={s.step}><Allowed on={on} label={s.label} />{hint}</Box>
          return (
            <Box key={s.step}>
              <FormControlLabel label={<Typography>{s.label}</Typography>}
                control={<Checkbox size="small" checked={on} onChange={(e) => tick(s.step, e.target.checked)} slotProps={{ input: { 'aria-label': `Alone: ${s.label}` } }} />} />
              {hint}
            </Box>
          )
        })}
      </Box>
      {live && draft?.adds && (
        <TextField required label="Reason for working alone" value={draft.reason} onChange={(e) => onChange({ ...draft, reason: e.target.value })}
          fullWidth multiline minRows={2} sx={{ mt: 1.5 }} slotProps={{ htmlInput: { maxLength: 500 } }} helperText="Recorded with your name when you save." />
      )}
    </Box>
  )
}

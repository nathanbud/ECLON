import { Box, Button, MenuItem, TextField, Typography, alpha } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiPlus, FiLink } from 'react-icons/fi'
import { applyLoanTypeAccountPlan, getChart, getLoanTypeAccountPlan, type LoanTypePlanRow } from './api'
import { Hinted } from './appleUi'
import { LIGHT } from './glass'
import { SURFACE_RADIUS } from './theme'
import { Explained } from './ui/Explained'
import { notifyError } from './ui/notices'

/**
 * Ledger accounts > Set up the remaining accounts: what one press does for each link the loan type still lacks, worked out from how the cooperative's
 * other loan types are set up (LoanSetupController.accountPlan): make the type's own account under the usual heading, numbered next and named like its
 * neighbours ("Emergency loan - current"), or use the account most types share (service fee). Where no other type shows the way (a cooperative's first loan
 * type) the heading is chosen here. Nothing is written until Set up is pressed; then the accounts are made and linked in one go, with the reason audited.
 */
export function AccountPlan({ code }: { code: number }) {
  const qc = useQueryClient()
  const plan = useQuery({ queryKey: ['loan-type-account-plan', code], queryFn: () => getLoanTypeAccountPlan(code) })
  const rows = (plan.data ?? []).filter((r) => r.action !== 'LINKED')
  const choosing = rows.some((r) => r.action === 'CHOOSE')
  const chart = useQuery({ queryKey: ['chart'], queryFn: getChart, enabled: choosing, staleTime: 60_000 })
  const [headings, setHeadings] = useState<Record<string, string>>({})
  const [reason, setReason] = useState('')
  const apply = useMutation({
    mutationFn: () => applyLoanTypeAccountPlan(code, { headings, reason: reason.trim() }),
    onError: notifyError,
    meta: { done: `The loan type's accounts are set up (${rows.length} ${rows.length === 1 ? 'link' : 'links'}).` },
    onSuccess: (wired) => {
      qc.setQueryData(['loan-type-accounts', code], wired)
      for (const k of [['loan-type-account-plan', code], ['loan-setup-types'], ['chart'], ['audit-log']]) void qc.invalidateQueries({ queryKey: k })
      setReason(''); setHeadings({})
    },
  })
  if (rows.length === 0) return null

  const missingHeading = rows.filter((r) => r.action === 'CHOOSE' && !headings[r.key])
  const why = missingHeading.length > 0 ? `Choose the heading for ${missingHeading.map((r) => r.label.toLowerCase()).join(', ')} first.`
    : reason.trim().length < 3 ? 'Give the reason for this change first (at least 3 characters).' : ''
  const making = rows.filter((r) => r.action !== 'SHARE').length
  // principal sits under an asset heading, the income links under a revenue one
  const headingsFor = (r: LoanTypePlanRow) => (chart.data ?? []).filter((a) => a.summary && !a.disabled && a.type === (r.event === 11 ? 1 : 4))

  return (
    <Box component="section" aria-label="Set up the remaining accounts" sx={(t) => ({
      mt: 1, mb: 2, borderRadius: `${SURFACE_RADIUS}px`, border: `1px solid ${alpha(t.palette.primary.main, 0.28)}`,
      bgcolor: t.palette.mode === 'dark' ? alpha(t.palette.primary.main, 0.08) : alpha(t.palette.primary.main, 0.04), overflow: 'hidden',
    })}>
      <Box sx={{ px: 2, pt: 1.5, pb: 1 }}>
        <Typography sx={{ fontWeight: 600 }}>Set up the remaining accounts</Typography>
        <Typography variant="body2" color="text.secondary">
          The way your other loan types are set up: {making > 0 ? `${making} new ${making === 1 ? 'account' : 'accounts'} in the chart` : 'no new accounts'}
          {rows.length - making > 0 ? `, ${rows.length - making} shared` : ''}. Nothing changes until you press Set up.
        </Typography>
      </Box>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {rows.map((r) => (
          <Box component="li" key={r.key} sx={(t) => ({
            display: 'grid', gridTemplateColumns: '170px 64px minmax(0, 1fr)', alignItems: 'center', columnGap: 1.5, px: 2, py: 0.9,
            borderTop: `1px solid ${t.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : LIGHT.hairline}`,
          })}>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>{r.label}</Typography>
            <Badge action={r.action} />
            {r.action === 'CHOOSE' ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
                <TextField select size="small" label="Under heading" value={headings[r.key] ?? ''} sx={{ width: 260, flex: 'none' }}
                  onChange={(e) => setHeadings((h) => ({ ...h, [r.key]: e.target.value }))}>
                  {headingsFor(r).map((a) => <MenuItem key={a.code} value={a.code}>{a.code} · {a.name}</MenuItem>)}
                </TextField>
                <Typography variant="body2" color="text.secondary" noWrap>makes “{r.accountName}”</Typography>
              </Box>
            ) : (
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" noWrap><Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.account}</Box> · {r.accountName}</Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="p">
                  {r.action === 'CREATE' ? `under ${r.heading} ${r.headingName ?? ''}` : 'used by most of your loan types'}
                </Typography>
              </Box>
            )}
          </Box>
        ))}
      </Box>
      <Box sx={(t) => ({ display: 'flex', alignItems: 'flex-start', gap: 1.5, px: 2, py: 1.25, borderTop: `1px solid ${t.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : LIGHT.hairline}` })}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Hinted tip="Kept in the audit log with each account made and each link set.">
            <TextField fullWidth size="small" label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} slotProps={{ htmlInput: { maxLength: 255 } }} />
          </Hinted>
        </Box>
        <Explained id={`plan-why-not-${code}`} why={why}>
          <Button variant="contained" disabled={!!why || apply.isPending} aria-describedby={why ? `plan-why-not-${code}` : undefined} onClick={() => apply.mutate()} sx={{ mt: 0.25 }}>
            Set up {rows.length} {rows.length === 1 ? 'link' : 'links'}
          </Button>
        </Explained>
      </Box>
    </Box>
  )
}

function Badge({ action }: { action: LoanTypePlanRow['action'] }) {
  const shared = action === 'SHARE'
  return (
    <Box component="span" sx={(t) => ({
      display: 'inline-flex', alignItems: 'center', gap: 0.5, justifySelf: 'start', px: 0.75, height: 20, borderRadius: '10px', fontSize: 11, fontWeight: 600,
      color: shared ? t.palette.text.secondary : t.palette.primary.main,
      bgcolor: shared ? (t.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)') : alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.22 : 0.1),
    })}>
      {shared ? <FiLink size={11} aria-hidden /> : <FiPlus size={11} aria-hidden />}
      {shared ? 'Use' : 'New'}
    </Box>
  )
}

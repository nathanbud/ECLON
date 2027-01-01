import { Box, Button, MenuItem, TextField, Typography, alpha } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FiPlus, FiLink } from 'react-icons/fi'
import { applyLoanTypeAccountPlan, createChartAccount, getChart, getLoanTypeAccountPlan, type ChartAccount, type LoanTypePlanRow } from './api'
import { nextCode } from './ui/chartSuggest'
import { Hinted } from './appleUi'
import { SURFACE_RADIUS } from './theme'
import { Explained } from './ui/Explained'
import { notifyError } from './ui/notices'

/**
 * Ledger accounts > Set up the remaining accounts: what one press does for each link the loan type still lacks, worked out from how the cooperative's
 * other loan types are set up (LoanSetupController.accountPlan): make the type's own account under the usual heading, numbered next and named like its
 * neighbours ("Emergency loan - current"), or use the account most types share (service fee). Where no other type shows the way (a cooperative's first loan
 * type) the heading is chosen here. Nothing is written until Set up is pressed; then the accounts are made and linked in one go, with the reason audited.
 * `given` is the reason while the type is still being added: it is then not asked.
 */
export function AccountPlan({ code, given = '' }: { code: number; given?: string }) {
  const qc = useQueryClient()
  const plan = useQuery({ queryKey: ['loan-type-account-plan', code], queryFn: () => getLoanTypeAccountPlan(code) })
  const rows = (plan.data ?? []).filter((r) => r.action !== 'LINKED')
  const choosing = rows.some((r) => r.action === 'CHOOSE')
  const chart = useQuery({ queryKey: ['chart'], queryFn: getChart, enabled: choosing, staleTime: 60_000 })
  const [headings, setHeadings] = useState<Record<string, string>>({})
  const [reason, setReason] = useState(given)
  const apply = useMutation({
    mutationFn: () => applyLoanTypeAccountPlan(code, { headings, reason: reason.trim() }),
    onError: notifyError,
    meta: { done: `The loan type's accounts are set up (${rows.length} ${rows.length === 1 ? 'link' : 'links'}).` },
    onSuccess: (wired) => {
      qc.setQueryData(['loan-type-accounts', code], wired)
      for (const k of [['loan-type-account-plan', code], ['loan-setup-types'], ['chart'], ['audit-log']]) void qc.invalidateQueries({ queryKey: k })
      setReason(given); setHeadings({})
    },
  })
  if (rows.length === 0) return null

  const missingHeading = rows.filter((r) => r.action === 'CHOOSE' && !headings[r.key])
  const why = missingHeading.length > 0 ? `Choose the heading for ${missingHeading.map((r) => r.label.toLowerCase()).join(', ')} first.`
    : reason.trim().length < 3 ? 'Give the reason for this change first (at least 3 characters).' : ''
  const making = rows.filter((r) => r.action !== 'SHARE').length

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
            borderTop: `1px solid ${t.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : t.day.hairline}`,
          })}>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>{r.label}</Typography>
            <Badge action={r.action} />
            {r.action === 'CHOOSE' ? (
              <HeadingChoice row={r} chart={chart.data} loading={chart.isLoading} failed={chart.error ? (chart.error as Error).message : null} reason={reason}
                value={headings[r.key] ?? ''} onChange={(code) => setHeadings((h) => ({ ...h, [r.key]: code }))} />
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
      <Box sx={(t) => ({ display: 'flex', alignItems: 'flex-start', gap: 1.5, px: 2, py: 1.25, borderTop: `1px solid ${t.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : t.day.hairline}` })}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {!given && <Hinted tip="Kept in the audit log with each account made and each link set.">
            <TextField fullWidth size="small" label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} slotProps={{ htmlInput: { maxLength: 255 } }} />
          </Hinted>}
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

/** The heading a new heading for each link is suggested to be called, as the first cooperative's chart calls them. */
const SUGGESTED: Record<string, string> = {
  '11/11': 'LOANS - CURRENT', '11/12': 'LOANS - PAST DUE', '11/13': 'LOANS - IN LITIGATION', '11/14': 'LOANS - RESTRUCTURED',
  '23/99': 'INTEREST INCOME FROM LOANS', '31/99': 'SERVICE FEES', '41/99': 'FINES, PENALTIES & SURCHARGES',
}
const NEW = '__new'

/**
 * The heading a link's new account goes under, for a cooperative with no loan type to learn from: its own headings of the right kind (assets for principal,
 * revenue for the income links), or New heading… to make one here (suggested name, numbered next under the heading chosen for it, with the panel's
 * reason). Says when the list is loading or failed, and when the chart has no section of that kind to put a heading in.
 */
function HeadingChoice({ row, chart, loading, failed, reason, value, onChange }: {
  row: LoanTypePlanRow; chart: ChartAccount[] | undefined; loading: boolean; failed: string | null; reason: string; value: string; onChange: (code: string) => void
}) {
  const qc = useQueryClient()
  const type = row.event === 11 ? 1 : 4
  const kind = type === 1 ? 'asset' : 'revenue'
  const options = (chart ?? []).filter((a) => a.summary && !a.disabled && a.type === type).sort((a, b) => a.code.localeCompare(b.code))
  const [making, setMaking] = useState(false)
  const [name, setName] = useState(SUGGESTED[row.key] ?? '')
  // where the new heading goes: a heading about loans or income if there is one, else the top of the section
  const usual = options.find((a) => (a.name ?? '').toLowerCase().includes(type === 1 ? 'loan' : 'income')) ?? options[0]
  const [under, setUnder] = useState('')
  const parent = options.find((a) => a.code === (under || usual?.code))
  const code = parent && chart ? nextCode(chart, parent) : null
  const add = useMutation({
    mutationFn: () => createChartAccount({ code: code!, name: name.trim(), summary: true, parent: parent!.code, reason: reason.trim() }),
    onError: notifyError,
    meta: { done: (a: ChartAccount) => `Heading ${a.code} ${a.name ?? ''} was added to the chart.` },
    onSuccess: async (a) => { await qc.invalidateQueries({ queryKey: ['chart'] }); onChange(a.code); setMaking(false) },
  })
  const whyNot = !name.trim() ? 'Give the heading a name first.' : reason.trim().length < 3 ? 'Give the reason below first (at least 3 characters).' : !code ? 'There is no free number under that heading.' : ''

  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
        <TextField select size="small" label="Under heading" value={making ? NEW : value} sx={{ width: 280, flex: 'none' }}
          helperText={failed ? `The chart could not be read: ${failed}` : undefined} error={!!failed}
          onChange={(e) => { if (e.target.value === NEW) setMaking(true); else { setMaking(false); onChange(e.target.value) } }}>
          {loading && <MenuItem disabled value="">Loading the headings…</MenuItem>}
          {!loading && options.length === 0 && <MenuItem disabled value="">No {kind} headings in the chart yet</MenuItem>}
          {options.map((a) => <MenuItem key={a.code} value={a.code}>{a.code} · {a.name}</MenuItem>)}
          {!loading && options.length > 0 && (
            <MenuItem value={NEW} sx={{ color: 'primary.main', borderTop: 1, borderColor: 'divider', mt: 0.5 }}><FiPlus size={13} style={{ marginRight: 6 }} />New heading…</MenuItem>
          )}
        </TextField>
        <Typography variant="body2" color="text.secondary" noWrap>makes “{row.accountName}”</Typography>
      </Box>
      {!loading && !failed && options.length === 0 && (
        <Typography variant="body2" sx={{ mt: 0.75, color: 'warning.main' }}>
          The chart has no {kind} section to put a heading in. Load the chart first in Settings › Accounting › Chart of Accounts › Upload from Excel, then come back.
        </Typography>
      )}
      {making && (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, mt: 1, flexWrap: 'wrap' }}>
          <TextField size="small" label="New heading" value={name} onChange={(e) => setName(e.target.value)} sx={{ width: 240 }} slotProps={{ htmlInput: { maxLength: 50 } }}
            helperText={code ? `Will be account ${code}` : ' '} />
          <TextField select size="small" label="Inside" value={parent?.code ?? ''} onChange={(e) => setUnder(e.target.value)} sx={{ width: 220 }}>
            {options.map((a) => <MenuItem key={a.code} value={a.code}>{a.code} · {a.name}</MenuItem>)}
          </TextField>
          <Explained id={`new-heading-${row.key}`} why={whyNot}>
            <Button variant="outlined" disabled={!!whyNot || add.isPending} aria-describedby={whyNot ? `new-heading-${row.key}` : undefined} onClick={() => add.mutate()} sx={{ mt: 0.25 }}>Add heading</Button>
          </Explained>
          <Button color="inherit" onClick={() => setMaking(false)} sx={{ mt: 0.25 }}>Cancel</Button>
        </Box>
      )}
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

import { Box, Button, Chip, MenuItem, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { approveSavingsInterest, encodeSavingsInterest, getSavingsInterestPreview, getSavingsInterestVouchers, postSavingsInterest, type AccrualVoucher, type SavingsInterestHeld } from './api'
import { money } from './FoTransactionForm'
import { glass } from './glass'
import { ConfirmButton } from './ui/dialogs'
import { notifyError } from './ui/notices'
import { LoadingBlock } from './ui/Loading'
import { DataGrid } from './ui/DataGrid'
import type { GridColumn } from './ui/gridRules'
import { AboutNote } from './appleUi'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The last eight quarter ends that are over (the server refuses a quarter that has not ended), newest first. */
export function endedQuarters(today = new Date()): string[] {
  const out: string[] = []
  // day 0 of a month is the last day of the month before: the quarter that ended before today
  let m = Math.floor(today.getMonth() / 3) * 3
  let y = today.getFullYear()
  for (let i = 0; i < 8; i++) {
    out.push(iso(new Date(y, m, 0)))
    m -= 3
    if (m < 0) { m += 12; y -= 1 }
  }
  return out
}

const STATUS: Record<AccrualVoucher['status'], { label: string; color: 'warning' | 'info' | 'success' }> = {
  'WAITING FOR APPROVAL': { label: 'Waiting for approval', color: 'warning' },
  APPROVED: { label: 'Approved', color: 'info' },
  POSTED: { label: 'Posted', color: 'success' },
}

const HELD_COLUMNS: GridColumn<SavingsInterestHeld>[] = [
  { key: 'member', label: 'Member', type: 'number', value: (h) => h.clientId, width: 110 },
  { key: 'account', label: 'Account', value: (h) => `${h.typeCode}-${h.refNo}`, width: 110 },
  { key: 'interest', label: 'Interest', type: 'money', value: (h) => h.interest, width: 120 },
  { key: 'reason', label: 'Why it is held back', value: (h) => h.reason },
]

/**
 * Quarterly interest on savings, as the old "Interest on Deposits (Computer Generated)": a person previews a quarter and encodes its vouchers,
 * a second person approves each and a third posts it. A quarter that already has vouchers cannot be run again.
 */
export function SavingsInterestPanel() {
  const qc = useQueryClient()
  const quarters = endedQuarters()
  const [quarter, setQuarter] = useState(quarters[0])
  const [asked, setAsked] = useState<string | null>(null)
  const preview = useQuery({ queryKey: ['savings-interest-preview', asked], queryFn: () => getSavingsInterestPreview(asked!), enabled: !!asked, retry: false })
  const vouchers = useQuery({ queryKey: ['savings-interest-vouchers', asked], queryFn: () => getSavingsInterestVouchers(asked!), enabled: !!asked, retry: false, refetchInterval: 20_000 })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['savings-interest-preview'] }); void qc.invalidateQueries({ queryKey: ['savings-interest-vouchers'] }) }
  const encode = useMutation({ meta: { done: 'Interest vouchers made. They now wait for approval.' },
    mutationFn: () => encodeSavingsInterest(asked!),
    onSuccess: refresh,
    onError: (e) => notifyError(e),
  })
  const act = useMutation({ meta: { done: (_, v) => ((v as { kind: string }).kind === 'approve' ? 'Voucher approved. Someone else can now post it.' : 'Interest voucher posted.') },
    mutationFn: (v: { kind: 'approve' | 'post'; r: AccrualVoucher }) => (v.kind === 'approve' ? approveSavingsInterest : postSavingsInterest)(v.r.year, v.r.controlNo),
    onSuccess: refresh,
    onError: (e) => notifyError(e),
  })

  const p = preview.data
  const names = new Map((p?.types ?? []).map((t) => [t.typeCode, t.type]))
  return (
    <Box component="section" aria-label="Savings interest" sx={(t) => ({ p: 1.5, flex: 1, minHeight: 0, overflow: 'auto', ...glass(t) })}>
      <Typography variant="overline" component="h2" sx={{ display: 'block', mb: 0.75 }} color="text.secondary">Savings interest</Typography>
      <AboutNote sx={{ mb: 1.5 }}>
        Interest earned on savings accounts for a quarter, credited to each account and taken to the savings interest expense account (Settings &gt; System &gt; Policies).
        Nothing runs by itself: choose the quarter, look at the figures, then encode the vouchers. Another person approves and a third posts them. A quarter is run once.
      </AboutNote>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
        <TextField select size="small" label="Quarter ending" value={quarter} sx={{ minWidth: 200 }} onChange={(e) => { setQuarter(e.target.value); setAsked(null) }}>
          {quarters.map((q) => <MenuItem key={q} value={q}>{q}</MenuItem>)}
        </TextField>
        <Button variant="outlined" onClick={() => setAsked(quarter)}>Preview</Button>
      </Box>
      <LoadingBlock q={preview} what="the preview" />
      {p && (
        <Box sx={{ mb: 2 }}>
          <Typography sx={{ mb: 0.5 }}>{p.from} to {p.quarterEnd} · {p.accounts.toLocaleString()} accounts · <b>{money(p.total)}</b></Typography>
          {p.types.length === 0 && <Typography color="text.secondary">No account earns interest for this quarter.</Typography>}
          {p.types.map((t) => (
            <Box key={t.typeCode} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
              <Typography sx={{ flex: 1 }}>{t.type} · {t.rate}% a year · {t.accounts.toLocaleString()} accounts · {money(t.total)}</Typography>
              <Typography variant="body2" color="text.secondary">{t.vouchers} voucher{t.vouchers === 1 ? '' : 's'}</Typography>
            </Box>
          ))}
          {p.heldCount > 0 && (
            <Box sx={{ mt: 1.5 }}>
              <Typography variant="subtitle2" component="p" sx={{ mb: 0.5 }}>{p.heldCount.toLocaleString()} account{p.heldCount === 1 ? '' : 's'} held back{p.heldCount > p.held.length ? ` (first ${p.held.length} shown)` : ''}</Typography>
              <DataGrid rows={p.held} columns={HELD_COLUMNS} rowKey={(h) => `${h.clientId}-${h.typeCode}-${h.refNo}`} label="Accounts held back" maxHeight={220} />
            </Box>
          )}
          {p.alreadyEncoded
            ? <Chip sx={{ mt: 1 }} size="small" variant="outlined" label="This quarter already has vouchers" />
            : p.types.length > 0 && (
              <ConfirmButton sx={{ mt: 1 }} variant="contained" disabled={encode.isPending} onConfirm={() => encode.mutate()} title={`Encode interest for the quarter ending ${p.quarterEnd}?`}
                message={<>It makes vouchers crediting <b>{money(p.total)}</b> to {p.accounts.toLocaleString()} accounts. They wait for another person to approve them; the quarter cannot be run again.</>}>
                Encode vouchers
              </ConfirmButton>
            )}
        </Box>
      )}
      {(vouchers.data ?? []).length > 0 && (
        <>
          <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 0.5 }} color="text.secondary">Vouchers for this quarter</Typography>
          {vouchers.data!.map((v) => (
            <Box key={`${v.year}-${v.controlNo}`} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.9, borderTop: '1px solid', borderColor: 'divider' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography>{v.documentNo} · {names.get(v.typeCode) ?? `Type ${v.typeCode}`} · {money(v.total)}</Typography>
                <Typography variant="body2" color="text.secondary">{v.lines.toLocaleString()} lines</Typography>
              </Box>
              <Chip size="small" variant="outlined" color={STATUS[v.status].color} label={STATUS[v.status].label} />
              {v.status === 'WAITING FOR APPROVAL' && (
                <Button size="small" variant="contained" aria-label={`Approve voucher ${v.documentNo}`} disabled={act.isPending} onClick={() => act.mutate({ kind: 'approve', r: v })}>Approve</Button>
              )}
              {v.status === 'APPROVED' && (
                <ConfirmButton size="small" variant="contained" color="success" aria-label={`Post voucher ${v.documentNo}`} disabled={act.isPending} onConfirm={() => act.mutate({ kind: 'post', r: v })} title={`Post interest voucher ${v.documentNo}?`}
                  message={<>It credits <b>{money(v.total)}</b> of interest in {v.lines.toLocaleString()} lines. A posted voucher cannot be edited.</>}>Post</ConfirmButton>
              )}
            </Box>
          ))}
        </>
      )}
    </Box>
  )
}

import { Box, Button, Chip, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import type { AccrualVoucher } from './api'
import { money } from './FoTransactionForm'
import { ConfirmButton } from './ui/dialogs'

const STATUS: Record<AccrualVoucher['status'], { label: string; color: 'warning' | 'info' | 'success' }> = {
  'WAITING FOR APPROVAL': { label: 'Waiting for approval', color: 'warning' },
  APPROVED: { label: 'Approved', color: 'info' },
  POSTED: { label: 'Posted', color: 'success' },
}

/** A batch run's vouchers (TD accruals, savings interest): status, Approve when waiting, Post (confirmed) when approved. */
export function BatchVoucherRows({ heading, vouchers, names, kind, postMessage, busy, onAct }: {
  heading: string
  vouchers: AccrualVoucher[]
  names: Map<number, string>
  kind: string
  postMessage: (v: AccrualVoucher) => ReactNode
  busy: boolean
  onAct: (kind: 'approve' | 'post', v: AccrualVoucher) => void
}) {
  if (vouchers.length === 0) return null
  return (
    <>
      <Typography variant="overline" component="h3" sx={{ display: 'block', mb: 0.5 }} color="text.secondary">{heading}</Typography>
      {vouchers.map((v) => (
        <Box key={`${v.year}-${v.controlNo}`} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.9, borderTop: '1px solid', borderColor: 'divider' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography>{v.documentNo} · {names.get(v.typeCode) ?? `Type ${v.typeCode}`} · {money(v.total)}</Typography>
            <Typography variant="body2" color="text.secondary">{v.lines.toLocaleString()} lines</Typography>
          </Box>
          <Chip size="small" variant="outlined" color={STATUS[v.status].color} label={STATUS[v.status].label} />
          {v.status === 'WAITING FOR APPROVAL' && (
            <Button size="small" variant="contained" aria-label={`Approve voucher ${v.documentNo}`} disabled={busy} onClick={() => onAct('approve', v)}>Approve</Button>
          )}
          {v.status === 'APPROVED' && (
            <ConfirmButton size="small" variant="contained" color="success" aria-label={`Post voucher ${v.documentNo}`} disabled={busy} onConfirm={() => onAct('post', v)}
              title={`Post ${kind} voucher ${v.documentNo}?`} message={postMessage(v)}>Post</ConfirmButton>
          )}
        </Box>
      ))}
    </>
  )
}

import { Box, MenuItem, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getNetProceedsTo, setNetProceedsTo } from './api'
import { notifyError } from './ui/notices'

/**
 * Net proceeds go to: where a loan's net proceeds are credited when its release is posted. Vouchers payable means the member collects them at the window
 * (Front Office > Disbursements > Pay out vouchers payable), the old system's only way; one of the member's active savings accounts means they are credited
 * straight there and nothing is handed over. Changeable until the application is approved, which builds the release voucher; the preview below follows.
 */
export function NetProceedsChoice({ applicationId }: { applicationId: number }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['loan-net-proceeds', applicationId], queryFn: () => getNetProceedsTo(applicationId) })
  const change = useMutation({
    mutationFn: (key: string) => {
      const o = q.data!.options.find((x) => x.key === key)!
      return setNetProceedsTo(applicationId, { savingsType: o.savingsType, savingsRef: o.savingsRef })
    },
    onError: notifyError,
    meta: { done: 'Where the net proceeds go was changed. The release voucher below shows it.' },
    onSuccess: (r) => {
      qc.setQueryData(['loan-net-proceeds', applicationId], r)
      void qc.invalidateQueries({ queryKey: ['loan-application', applicationId] })
    },
  })
  const d = q.data
  if (!d) return null
  const chosen = d.options.find((o) => o.key === d.current)
  const toSavings = chosen?.savingsType != null
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 1.5, flexWrap: 'wrap' }}>
      <TextField select size="small" label="Net proceeds go to" value={d.current} disabled={!d.changeable || change.isPending} sx={{ width: 340 }}
        onChange={(e) => { if (e.target.value !== d.current) change.mutate(e.target.value) }}>
        {d.options.map((o) => <MenuItem key={o.key} value={o.key}>{o.label}</MenuItem>)}
      </TextField>
      <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 240, mt: 0.5 }}>
        {toSavings
          ? 'Credited to this savings account when the release is posted; no cash is handed over.'
          : 'The member collects them in cash at the window (Front Office > Disbursements > Pay out vouchers payable).'}
        {!d.changeable ? ' Set when the application was approved.' : d.options.length === 1 ? ' The member has no active savings account to send them to.' : ''}
      </Typography>
    </Box>
  )
}

import { Box, Chip, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'
import { Alert } from './ui/Alert'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { getCashDifferences, postCashDifference, type CashDifference } from './api'
import { money } from './FoTransactionForm'
import { glass } from './glass'
import { ConfirmButton } from './ui/dialogs'
import { newRequestKey } from './ui/requestKey'
import { notifyError } from './ui/notices'

const overline = (t: string) => <Typography variant="overline" sx={{ display: 'block', mb: 0.75 }} color="text.secondary">{t}</Typography>

/**
 * Handover > Cash shortages and overages: every drawer counted with a difference on the business day. A head cashier who did not make the count posts it,
 * so the books hold what was counted: a shortage leaves the drawer against the shortage account, an overage comes in against the overage account. End Day
 * waits until the latest count of each drawer is posted. Tellers see their own counts and whether they were posted.
 */
export default function CashDifferences() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['cash-differences'], queryFn: getCashDifferences, refetchInterval: 30_000 })
  // one request key per difference, so a second press or a retry posts it once
  const keys = useRef(new Map<number, string>())
  const keyFor = (id: number) => { if (!keys.current.has(id)) keys.current.set(id, newRequestKey()); return keys.current.get(id)! }
  const [note, setNote] = useState('')
  const post = useMutation({
    onError: notifyError,
    meta: { done: (r: CashDifference) => `${r.drawer}: ${r.variance < 0 ? 'shortage' : 'overage'} of ${money(Math.abs(r.variance))} posted as document ${r.documentNo ?? ''}.` },
    mutationFn: (d: CashDifference) => postCashDifference(d.closeId, note.trim() || null, keyFor(d.closeId)),
    onSuccess: () => {
      setNote('')
      for (const k of [['cash-differences'], ['fo-handover-mine'], ['fo-handover-drawers'], ['business-day']]) void qc.invalidateQueries({ queryKey: k })
    },
  })
  const s = q.data
  if (!s || !s.available || s.items.length === 0) return null
  const waiting = s.items.filter((d) => d.latest && !d.postedBy)
  const missing = s.headCashier && waiting.some((d) => (d.variance < 0 ? !s.shortageAccount : !s.overageAccount))
  return (
    <Box sx={(t) => ({ ...glass(t), overflow: 'auto' })}>
      <Box sx={{ p: 1.5, pb: 0.5 }}>
        {overline('Cash shortages and overages')}
        {waiting.length > 0 && (
          <Alert severity="warning" sx={{ mb: 1 }}>
            {waiting.length === 1 ? 'One drawer was' : `${waiting.length} drawers were`} counted with a difference not yet posted. End Day waits until {waiting.length === 1 ? 'it is' : 'they are'} posted
            {s.headCashier ? '.' : ' by a head cashier.'}
          </Alert>
        )}
        {missing && (
          <Alert severity="info" sx={{ mb: 1 }}>
            No {waiting.some((d) => d.variance < 0 && !s.shortageAccount) ? 'shortage' : 'overage'} account is chosen yet. An administrator chooses it in Settings &gt; Front Office &gt; Cash and teller drawers.
          </Alert>
        )}
      </Box>
      <Table size="small" aria-label="Cash shortages and overages">
        <TableHead>
          <TableRow>
            <TableCell>Drawer</TableCell><TableCell>Counted by</TableCell><TableCell align="right">Difference</TableCell><TableCell>Reason given</TableCell><TableCell>Status</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {s.items.map((d) => {
            const short = d.variance < 0
            const what = `${short ? 'Short' : 'Over'} ${money(Math.abs(d.variance))}`
            return (
              <TableRow key={d.closeId}>
                <TableCell>{d.drawer}<Typography variant="body2" color="text.secondary">at {d.countedAt}</Typography></TableCell>
                <TableCell sx={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.countedBy ?? ''}</TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, color: short ? 'error.main' : 'warning.main' }}>{what}</TableCell>
                <TableCell sx={{ maxWidth: 220 }}>{d.reason ?? ''}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  {d.postedBy ? <Chip size="small" color="success" label={`Posted ${d.postedAt} · ${d.documentNo ?? ''}`} />
                    : !d.latest ? <Chip size="small" label="Replaced by a recount" />
                    : s.headCashier ? (
                      <ConfirmButton size="small" variant="contained" color={short ? 'warning' : 'primary'} disabled={post.isPending || !d.account}
                        title={`Post the ${short ? 'shortage' : 'overage'} of ${d.drawer}`} confirmLabel="Post"
                        message={(
                          <>
                            <Box sx={{ mb: 1.5 }}>
                              {short
                                ? <>Take <b>{money(Math.abs(d.variance))}</b> out of {d.drawer} in the books, against account <b>{d.account}</b>. The books will then hold the {money(d.counted)} that was counted.</>
                                : <>Put <b>{money(d.variance)}</b> into {d.drawer} in the books, against account <b>{d.account}</b>. The books will then hold the {money(d.counted)} that was counted.</>}
                              {' '}It is posted at once and cannot be edited afterwards.
                            </Box>
                            <TextField fullWidth size="small" label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 250 } }} />
                          </>
                        )}
                        onConfirm={() => post.mutate(d)}>
                        Post {short ? 'shortage' : 'overage'}
                      </ConfirmButton>
                    )
                    : <Chip size="small" color="warning" label="Waiting for the head cashier" />}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      <Typography variant="body2" sx={{ p: 1.5 }} color="text.secondary">
        A head cashier who did not make the count posts each difference, so the drawer&apos;s balance in the books agrees with the cash. If the money turns up, count the drawer again before it is posted.
      </Typography>
    </Box>
  )
}

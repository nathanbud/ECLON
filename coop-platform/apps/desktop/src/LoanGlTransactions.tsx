import { Box, Chip, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { getLoanGlTransactions, type LoanGlTransaction } from './api'
import { money } from './ui/format'
import { LoadingBlock } from './ui/Loading'

/** One voucher: its heading (date, transaction, number, explanation, not posted yet) and its GL lines with their totals. */
function Voucher({ t }: { t: LoanGlTransaction }) {
  const dr = t.lines.reduce((s, l) => s + (l.debit ?? 0), 0)
  const cr = t.lines.reduce((s, l) => s + (l.credit ?? 0), 0)
  const label = `${t.codeName || `Transaction ${t.code}`} ${t.documentNo || t.controlNo}`
  return (
    <Box component="section" aria-label={label} sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
        <Typography variant="subtitle2" component="h3">{t.date} · {t.codeName || `Transaction ${t.code}`}</Typography>
        <Typography variant="body2" color="text.secondary">Doc No. {t.documentNo || '—'} · Control No. {String(t.controlNo).padStart(8, '0')}</Typography>
        {!t.posted && <Chip size="small" color="warning" variant="outlined" label="Not posted yet" />}
      </Box>
      {t.explanation && <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>{t.explanation}</Typography>}
      <Table size="small" aria-label={`GL lines of ${label}`}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 140 }}>Account</TableCell>
            <TableCell>Title</TableCell>
            <TableCell align="right" sx={{ width: 150 }}>Debit</TableCell>
            <TableCell align="right" sx={{ width: 150 }}>Credit</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {t.lines.map((l, i) => (
            <TableRow key={i}>
              <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.account}</TableCell>
              <TableCell>{l.title}</TableCell>
              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.debit == null ? '' : money(l.debit)}</TableCell>
              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{l.credit == null ? '' : money(l.credit)}</TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell colSpan={2} sx={{ fontWeight: 600 }}>Total</TableCell>
            <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{money(dr)}</TableCell>
            <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{money(cr)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Box>
  )
}

/**
 * The GL transactions of one loan application's loan (Loan applications found window): every voucher that wrote the loan's ledger, oldest first, each
 * with its general-ledger lines, and an approved application's release voucher while it still waits in Front Office.
 */
export function LoanGlTransactions({ applicationId }: { applicationId: number }) {
  const q = useQuery({ queryKey: ['loan-gl-transactions', applicationId], queryFn: () => getLoanGlTransactions(applicationId), retry: false })
  const r = q.data
  return (
    <Box>
      <LoadingBlock q={q} what="the GL transactions" />
      {r && r.transactions.length === 0 && <Typography color="text.secondary">No GL transactions yet: the loan has not been released.</Typography>}
      {r?.more && <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Showing the first {r.transactions.length}; the rest are in the loan&apos;s own ledger.</Typography>}
      {r?.transactions.map((t) => <Voucher key={`${t.date}-${t.code}-${t.controlNo}`} t={t} />)}
    </Box>
  )
}

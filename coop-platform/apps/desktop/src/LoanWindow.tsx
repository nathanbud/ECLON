import { Box, Chip, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { getLoanDetail } from './api'
import { appBackground } from './glass'
import LoanProfileDialog from './LoanProfileDialog'
import { LoanDetail } from './LoansTab'
import { fmtDate } from './profile/format'
import { Figure, FigureRow } from './ui/AccountCard'
import { moneyOr } from './ui/format'
import { LoadingBlock } from './ui/Loading'

const money = (n: number | null | undefined) => moneyOr(n, '—')

/**
 * One member's loan in a window of its own (Member profile > Accounts > Loans, Open in new window), so its facts, schedule and ledger can be seen whole.
 * Read only, like the Loans tab; the Loan profile opens from it. It asks the main window for the sign-in, so signing out there closes this one too; the
 * window's own title bar closes it.
 */
export default function LoanWindow() {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const [b, c, t, r] = ['b', 'c', 't', 'r'].map((k) => Number(q.get(k)))
  const valid = [b, c, t, r].every((n) => Number.isFinite(n) && n > 0)
  const query = useQuery({ queryKey: ['member-loan', b, c, t, r], queryFn: () => getLoanDetail(b, c, t, r), enabled: valid, retry: false })
  const [profile, setProfile] = useState(false)
  const l = query.data?.loan
  return (
    <Box component="main" sx={(th) => ({ minHeight: '100dvh', p: 2, background: appBackground(th) })}>
      {!valid && <Typography color="error" role="alert">This window was opened without a loan to show. Close it and open the loan again from the member's Loans tab.</Typography>}
      {valid && !l && <LoadingBlock q={query} what="the loan" />}
      {l && (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
            <Typography variant="h4" component="h1">{l.type ?? `Type ${l.typeCode}`}</Typography>
            <Typography variant="h6" component="span" color="text.secondary">#{l.refNo}</Typography>
            <Chip size="small" variant="outlined" label={l.statusName} color={l.status === 11 ? 'success' : l.status === 12 || l.status === 13 ? 'error' : 'default'} />
            {l.restructured && <Chip size="small" variant="outlined" label="Restructured" />}
          </Box>
          <FigureRow>
            <Figure label="Amount" value={money(l.amount)} />
            <Figure label="Outstanding" value={money(l.outstanding)} />
            <Figure label="Past due" value={l.pastDuePrincipal > 0 ? `${money(l.pastDuePrincipal)} · ${l.daysPastDue} d` : 'None'} tone={l.pastDuePrincipal > 0 ? 'error' : undefined} />
            <Figure label="Next due" value={l.nextDueDate ? `${fmtDate(l.nextDueDate)} · ${money((l.nextDuePrincipal ?? 0) + (l.nextDueInterest ?? 0))}` : '—'} />
          </FigureRow>
          <LoanDetail standalone branchCode={b} clientId={c} loan={l} onProfile={() => setProfile(true)} />
          {profile && <LoanProfileDialog branchCode={b} clientId={c} typeCode={t} refNo={r} onClose={() => setProfile(false)} />}
        </>
      )}
    </Box>
  )
}

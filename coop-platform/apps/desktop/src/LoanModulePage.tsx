import { Box, Button, Typography } from '@mui/material'
import { Alert } from './ui/Alert'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { FiCheckCircle, FiFilePlus, FiLock, FiSearch } from 'react-icons/fi'
import { getLoanAppPermissions, getLoanApplications, type LoanAppPermissions } from './api'
import { openLoanApplicationWindow, openLoanSetupWindow } from './detachedWindow'
import { appBackground } from './glass'
import LoanApplicationDialog from './LoanApplicationDialog'
import { LoanFindDialog } from './LoanFindDialog'
import { LoanApplicationsPanel } from './LoanApplicationsPanel'
import { FILTERS, FIND_LOAN_SHORTCUT, LoanMenu, NEW_LOAN_SHORTCUT, type LoanFilter } from './LoanMenu'
import { useMe } from './session'
import { ToolbarPortal } from './toolbarSlot'
import { RADIUS, SURFACE_RADIUS } from './theme'
import { InfoTip, ScreenTitle } from './appleUi'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

const STEPS = [
  ['1', 'Profiling', 'Encode the application: member, loan type, principal, terms, collateral, co-makers.', 'canAdd'],
  ['2', 'Deduction', 'Fees, share capital and pay-offs that come out of the proceeds.', 'canDeduct'],
  ['3', 'Verification', 'Check the application and its figures. Not by the person who encoded it.', 'canVerify'],
  ['4', 'Approval', 'Approve or disapprove. Approving makes the release voucher.', 'canApprove'],
] as const satisfies readonly (readonly [string, string, string, keyof LoanAppPermissions])[]

/** Whether the signed-in person has a step: a check and "Granted to you", or a lock and "Not granted". Nothing while the rights are loading. */
function Granted({ yes }: { yes: boolean | undefined }) {
  if (yes == null) return null
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.75, fontSize: 12, fontWeight: 600, color: yes ? 'success.main' : 'text.secondary' }}>
      {yes ? <FiCheckCircle aria-hidden /> : <FiLock aria-hidden />}
      {yes ? 'Granted to you' : 'Not granted'}
    </Box>
  )
}

/**
 * Loan Module: where a loan application is started and goes through its steps, Profiling, Deduction, Verification and Approval. Releasing the
 * money is not done here: the release voucher is approved and posted, and the cash paid out, in Front Office > Disbursements, by the people with the
 * Cash Voucher right (Settings > Users > Transaction Types).
 */
export default function LoanModulePage() {
  const perms = useQuery({ queryKey: ['loan-app-permissions'], queryFn: getLoanAppPermissions, staleTime: 60_000 })
  const p = perms.data
  const anyStep = !p || p.canAdd || p.canDeduct || p.canVerify || p.canApprove
  // The form opens in a window of its own; inside a browser that cannot open one, it opens here instead.
  const [inline, setInline] = useState(false)
  const [finding, setFinding] = useState(false)
  const start = () => { if (!openLoanApplicationWindow({})) setInline(true) }
  const mayStart = p == null || p.canAdd
  const me = useMe()
  const [filter, setFilter] = useState<LoanFilter>('all')
  // the same list the panel shows (one request, shared through the query cache), for the counts in the menu
  const list = useQuery({ queryKey: ['loan-applications'], queryFn: getLoanApplications, refetchInterval: 30_000, retry: false, enabled: anyStep })
  const counts = list.data ? Object.fromEntries(FILTERS.map((f) => [f.key, list.data!.filter(f.test).length])) as Record<LoanFilter, number> : null
  // Ctrl+N (⌘N on a Mac) starts a new application, as it starts a new member on Member Profile; Ctrl+F (⌘F) finds applications instead of the browser's
  // find. Not while a dialog or menu is open.
  const startRef = useRef(start)
  startRef.current = start
  const mayRef = useRef(mayStart)
  mayRef.current = mayStart
  const anyRef = useRef(anyStep)
  anyRef.current = anyStep
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey || (key !== 'n' && key !== 'f') || e.repeat) return
      if (document.querySelector('.MuiModal-root:not(.MuiModal-hidden), [role="dialog"], [role="listbox"], [role="menu"]')) return
      e.preventDefault() // the browser would open a new window, or its own find bar
      if (key === 'f') { if (anyRef.current) setFinding(true) } else if (mayRef.current) startRef.current()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: { xs: 2, md: 3 }, background: appBackground(t) })}>
      <ToolbarPortal>
        <LoanMenu onNew={start} mayNew={mayStart} onFind={() => setFinding(true)} filter={filter} onFilter={setFilter} counts={counts}
          onLoanSetup={me.admin ? () => { void openLoanSetupWindow('types') } : undefined} />
      </ToolbarPortal>
      <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
          <Box sx={{ flex: 1, minWidth: 240 }}>
            <ScreenTitle title="Loan Module">Start a loan application and take it through its steps up to approval.</ScreenTitle>
          </Box>
          <Button variant="contained" startIcon={<FiFilePlus />} disabled={!mayStart} onClick={start} aria-keyshortcuts={isMac ? 'Meta+N' : 'Control+N'}
            title={!mayStart ? 'Your account may not do the Profiling step.' : `New loan application (${NEW_LOAN_SHORTCUT})`}>
            New loan application
            <Box component="kbd" aria-hidden sx={{ ml: 1, px: 0.6, borderRadius: `${RADIUS}px`, fontSize: 11, fontFamily: 'inherit', bgcolor: 'rgba(255,255,255,0.22)' }}>{NEW_LOAN_SHORTCUT}</Box>
          </Button>
          {anyStep && (
            <Button variant="outlined" startIcon={<FiSearch />} onClick={() => setFinding(true)} aria-keyshortcuts={isMac ? 'Meta+F' : 'Control+F'} title={`Find loan applications (${FIND_LOAN_SHORTCUT})`}>
              Find
            </Button>
          )}
        </Box>

        <Box component="ol" aria-label="Loan steps" sx={{ listStyle: 'none', p: 0, m: 0, mb: 2, display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(5, 1fr)' } }}>
          {STEPS.map(([n, name, what, right]) => (
            <Box component="li" key={n} aria-label={`${n} · ${name}${p ? (p[right] ? ', granted to you' : ', not granted to you') : ''}`}
              sx={{ border: 1, borderColor: p?.[right] ? 'success.main' : 'divider', borderRadius: `${SURFACE_RADIUS - 2}px`, p: 1.25, display: 'flex', flexDirection: 'column' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flex: 1 }}>
                <Typography variant="subtitle2" component="p">{n} · {name}</Typography>
                <InfoTip label={`About ${name}`}>{what}</InfoTip>
              </Box>
              <Granted yes={p?.[right]} />
            </Box>
          ))}
          <Box component="li" aria-label={`5 · Loan Release${p?.canRelease != null ? (p.canRelease ? ', granted to you' : ', not granted to you') : ''}`}
            sx={{ border: 1, borderColor: p?.canRelease ? 'success.main' : 'divider', borderStyle: 'dashed', borderRadius: `${SURFACE_RADIUS - 2}px`, p: 1.25, display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flex: 1 }}>
              <Typography variant="subtitle2" component="p">5 · Loan Release</Typography>
              <InfoTip label="About Loan Release">In Front Office &gt; Disbursements, by those allowed to release money (the Cash Voucher right).</InfoTip>
            </Box>
            <Granted yes={p?.canRelease} />
          </Box>
        </Box>

        {p && anyStep && STEPS.some(([, , , right]) => !p[right]) && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: -1, mb: 2 }}>
            A step marked Not granted is given by an administrator in Settings &gt; Users: your user, tab Receivables, Loan process (Loan Release: tab Transaction Types, New on Cash Voucher).
          </Typography>
        )}
        {!anyStep && (
          <Alert severity="info" sx={{ mb: 2 }}>
            Your account has none of the loan application steps. An administrator can give them in Settings &gt; Users: open your user, tab Receivables, Loan process.
          </Alert>
        )}
        {anyStep && <LoanApplicationsPanel full filter={filter} onFilter={setFilter} onShowAll={() => setFilter('all')} />}
      </Box>
      {inline && <LoanApplicationDialog onClose={() => setInline(false)} />}
      <LoanFindDialog open={finding} onClose={() => setFinding(false)} />
    </Box>
  )
}

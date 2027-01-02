import { openKycWindow } from './detachedWindow'
import { RequestAccess } from './ui/RequestAccess'
import { missingTellerRights } from './tellerRights'
import { resumedMember, setLastTeller } from './tellerResume'
import { Avatar, Box, Button, ButtonBase, Chip, IconButton, Popover, useTheme, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { Alert } from './ui/Alert'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FiActivity, FiAlertTriangle, FiArrowDownCircle, FiExternalLink, FiBriefcase, FiChevronDown, FiChevronLeft, FiChevronRight, FiChevronUp, FiClock, FiCreditCard, FiGrid, FiInfo, FiPercent, FiSearch, FiShoppingBag, FiUser } from 'react-icons/fi'
import { PesoIcon } from './ui/moneyIcons'
import { getFoTellerTotals, getKyc, getLoans, getLookups, getMember, getMembershipPolicy, getSavings, getShares, listFoTransactions, type FoSetup, type KycStatus } from './api'
import { fullName, memberNo, statusOf, type Id } from './clients'
import MemberSearchBox from './MemberSearchBox'
import { money } from './FoTransactionForm'
import { IconChip } from './appleUi'
import { glass } from './glass'
import LoansTab from './LoansTab'
import { useMemberImage } from './memberImage'
import { SECTION_FEATURE, featureOn, useFeaturesOff } from './ui/features'
import { fmtDate } from './profile/format'
import { SavingsTab } from './profile/Savings'
import TellerTransaction, { type TellerOnly, type TellerPreset } from './TellerTransaction'
import { OwesChip, ReceivablesTab, useReceivables } from './profile/Receivables'
import { ShareCapitalTab } from './profile/ShareCapital'
import { TimeDepositsTab } from './profile/TimeDeposits'
import { LoadingBlock } from './ui/Loading'
import { tileFill, SURFACE_RADIUS, RADIUS } from './theme'
import { Ring } from './profile/ProfileHeader'

const SECTIONS = ['Savings', 'Share Capital', 'Loans', 'Time Deposits', 'Receivables'] as const
type Section = (typeof SECTIONS)[number]

/** What a teller does most, each one opening the account type it belongs to (the posting itself, with its limits, holds and approvals, is in the section below). */
const QUICK: { label: string; section: Section; only: Exclude<TellerOnly, null>; preset?: Omit<TellerPreset, 'seq'>; icon: React.ReactNode; color: string }[] = [
  { label: 'Savings', section: 'Savings', only: 'savings', preset: { kind: 'savings', mode: 'deposit' }, icon: <FiArrowDownCircle />, color: tileFill.green },
  { label: 'Share capital', section: 'Share Capital', only: 'share', preset: { kind: 'share', mode: 'payment' }, icon: <FiPercent />, color: tileFill.blue },
  { label: 'Loan', section: 'Loans', only: 'loan', preset: { kind: 'loan', mode: 'payment' }, icon: <PesoIcon />, color: tileFill.orange },
  { label: 'Time deposit', section: 'Time Deposits', only: 'td', icon: <FiClock />, color: tileFill.purple },
  // only offered to a member who has such an account
  { label: 'Receivable', section: 'Receivables', only: 'receivable', preset: { kind: 'receivable', mode: 'payment' }, icon: <FiShoppingBag />, color: tileFill.indigo },
]

const REMINDERS = [
  'Verify the member’s identity for large transactions.',
  'Count your drawer at the start and the end of your shift (Summary tab).',
  'Print a receipt for every deposit and withdrawal.',
  'Follow the KYC and anti-money-laundering rules.',
]

const COLS_KEY = 'coop.teller.cols'
const DEFAULT_COLS = [0.3, 0.4, 0.3]
/** A column narrower than this share of the width is dragged away: it is hidden. */
const HIDE_BELOW = 0.1

const storedCols = (): number[] => {
  try {
    const v = JSON.parse(localStorage.getItem(COLS_KEY) ?? 'null')
    if (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && x >= 0) && Math.abs(v[0] + v[1] + v[2] - 1) < 0.01 && v.some((x) => x > 0)) return v
  } catch { /* storage unavailable */ }
  return DEFAULT_COLS
}

/**
 * The border between two columns: drag it to move the boundary, and drag it far enough to the side and the column there is hidden (a small tab stays to bring it back; a double
 * click also brings it back). The widths are kept for next time.
 */
function Splitter({ index, cols, setCols, container }: { index: 0 | 1; cols: number[]; setCols: (c: number[]) => void; container: React.RefObject<HTMLDivElement | null> }) {
  const drag = useRef<{ x: number; start: number[]; width: number } | null>(null)
  const left = cols[index], right = cols[index + 1]
  const restore = (side: 0 | 1) => {
    const next = [...cols]
    const i = index + side
    const donor = next.map((v, k) => ({ v, k })).filter((o) => o.k !== i).sort((a, b) => b.v - a.v)[0].k
    const give = Math.min(0.28, next[donor] - 0.12)
    next[i] = give
    next[donor] -= give
    setCols(next)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x) / d.width
    const next = [...d.start]
    let a = d.start[index] + dx, b = d.start[index + 1] - dx
    const total = d.start[index] + d.start[index + 1]
    if (a < HIDE_BELOW) { a = 0; b = total } else if (b < HIDE_BELOW) { b = 0; a = total } else { a = Math.max(HIDE_BELOW, Math.min(total - HIDE_BELOW, a)); b = total - a }
    next[index] = a
    next[index + 1] = b
    setCols(next)
  }
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const w = container.current?.getBoundingClientRect().width
    if (!w) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, start: [...cols], width: w }
  }
  const up = () => { drag.current = null; try { localStorage.setItem(COLS_KEY, JSON.stringify(cols)) } catch { /* storage unavailable */ } }
  return (
    <Box
      role="separator" aria-orientation="vertical" aria-label={index === 0 ? 'Resize the left column' : 'Resize the right column'} tabIndex={0}
      onPointerDown={down} onPointerMove={onMove} onPointerUp={up} onPointerCancel={up}
      onDoubleClick={() => { if (left === 0) restore(0); else if (right === 0) restore(1); else setCols(DEFAULT_COLS) }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        const step = e.key === 'ArrowLeft' ? -0.03 : 0.03
        const total = left + right
        const a = Math.max(0, Math.min(total, left + step))
        const next = [...cols]
        next[index] = a < HIDE_BELOW ? 0 : total - a < HIDE_BELOW ? total : a
        next[index + 1] = total - next[index]
        setCols(next)
      }}
      sx={(t) => ({
        position: 'relative', alignSelf: 'stretch', minHeight: 240, cursor: 'col-resize', touchAction: 'none', borderLeft: `1px solid ${t.palette.divider}`, mx: 0.25,
        '&:hover, &:focus-visible, &:active': { borderLeftColor: t.palette.primary.main, boxShadow: `inset 1px 0 0 ${t.palette.primary.main}`, outline: 'none' },
      })}
    >
      {left === 0 && <Tab_ label="Show the left column" side="left" onClick={() => restore(0)} />}
      {right === 0 && <Tab_ label="Show the right column" side="right" onClick={() => restore(1)} />}
    </Box>
  )
}

/** The small tab left at the edge where a column was hidden. */
function Tab_({ label, side, onClick }: { label: string; side: 'left' | 'right'; onClick: () => void }) {
  return (
    <ButtonBase
      aria-label={label} title={label} onClick={onClick} onPointerDown={(e) => e.stopPropagation()}
      sx={(t) => ({
        position: 'absolute', top: 8, [side === 'left' ? 'left' : 'right']: -1, width: 18, height: 40, zIndex: 2, bgcolor: t.palette.background.paper, color: 'text.secondary',
        border: `1px solid ${t.palette.divider}`, borderRadius: side === 'left' ? '0 5px 5px 0' : '5px 0 0 5px', '&:hover': { color: t.palette.primary.main },
      })}
    >
      {side === 'left' ? <FiChevronRight size={14} /> : <FiChevronLeft size={14} />}
    </ButtonBase>
  )
}

const Card = ({ title, icon, color, action, children, sx }: { title: string; icon?: React.ReactNode; color?: string; action?: React.ReactNode; children: React.ReactNode; sx?: object }) => (
  <Box component="section" aria-label={title} sx={(t) => ({ p: 1.75, ...glass(t), ...sx })}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.25 }}>
      {icon && <IconChip icon={icon} color={color} />}
      <Typography variant="h6" component="h2" noWrap sx={{ flex: 1, minWidth: 0 }}>{title}</Typography>
      {action}
    </Box>
    {children}
  </Box>
)

/** A label and its value on one line, the label quiet. */
const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <Typography variant="body2" component="dt" sx={{ m: 0 }} color="text.secondary">{label}</Typography>
    <Typography component="dd" sx={{ m: 0, fontVariantNumeric: 'tabular-nums', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{children}</Typography>
  </>
)

function Balance({ label, value, color, icon }: { label: string; value: number | null; color: string; icon: React.ReactNode }) {
  return (
    <Box sx={{ flex: '1 1 104px', minWidth: 0, px: 1, py: 1, borderRadius: `${SURFACE_RADIUS}px`, bgcolor: `${color}14`, boxShadow: `inset 0 0 0 1px ${color}30` }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5, color }}>
        <Box aria-hidden sx={{ display: 'flex', fontSize: 13, flexShrink: 0 }}>{icon}</Box>
        <Typography variant="body2" sx={{ minWidth: 0 }} color="text.secondary" noWrap title={label}>{label}</Typography>
      </Box>
      <Typography variant="h5" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }} noWrap>{value === null ? '…' : money(value)}</Typography>
    </Box>
  )
}

const KYC_TEXT: Partial<Record<KycStatus, string>> = {
  NONE: 'This member has no KYC record.',
  INCOMPLETE: 'This member’s KYC record is incomplete.',
  EXPIRED: 'The ID on this member’s KYC record has expired.',
}

/**
 * The member's KYC standing, so the teller knows before counting cash. When the cooperative requires KYC for withdrawals (Membership policy), a missing, incomplete or
 * expired record stops every pay-out and the server refuses it with the same reason; otherwise it is a reminder. An overdue review never stops a withdrawal.
 */
export function KycNotice({ id }: { id: Id }) {
  const kyc = useQuery({ queryKey: ['kyc', id.branchCode, id.clientId], queryFn: () => getKyc(id.branchCode, id.clientId), retry: false })
  const policy = useQuery({ queryKey: ['membership-policy'], queryFn: getMembershipPolicy, retry: false })
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const s = kyc.data?.status
  if (!s || s === 'COMPLETE') return null
  const blocking = s !== 'REVIEW_DUE' && (policy.data?.kycBlocksWithdrawals ?? false)
  const severity = s === 'REVIEW_DUE' ? 'info' : blocking ? 'error' : 'warning'
  const text = s === 'REVIEW_DUE'
    ? `KYC review is overdue${kyc.data?.nextReview ? ` (due ${fmtDate(kyc.data.nextReview)})` : ''}. Withdrawals are not affected.`
    : `${KYC_TEXT[s]} ${blocking ? 'Withdrawals are stopped until it is put right (Member info > KYC).' : 'Ask for the member’s ID and record it (Member info > KYC).'}`
  // Only the sign shows beside the name; the reason opens on a click, so the card stays short.
  return (
    <>
      <IconButton
        size="small" color={severity} aria-label={blocking ? 'KYC: withdrawals stopped, show why' : 'KYC needs attention, show why'} aria-haspopup="dialog"
        title={blocking ? 'KYC: withdrawals stopped' : 'KYC needs attention'} onClick={(e) => setAnchor(e.currentTarget)} sx={{ flexShrink: 0 }}
      >
        <FiAlertTriangle aria-hidden />
      </IconButton>
      <Popover
        open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { maxWidth: 340 } } }}
      >
        <Alert severity={severity}>{text}</Alert>
        <Box sx={{ px: 1, pb: 1, display: 'flex', justifyContent: 'flex-end' }}>
          <Button size="small" startIcon={<FiExternalLink aria-hidden />} onClick={() => { setAnchor(null); openKycWindow(id) }}>Open KYC record</Button>
        </Box>
      </Popover>
    </>
  )
}

/**
 * Said as soon as the teller window opens, not after a transaction is filled in: what this person's account may not post here, and who can change it.
 * The server refuses the same things; this only tells the teller first.
 */
/** One thing the account lacks for this window, in words, and what to request for it. */
type Gap = { key: string; text: string; kind: 'TRANSACTION' | 'DRAWER' | 'DEPARTMENT' | 'FRONT_OFFICE'; trCode?: number; what: string }

function gapsOf(setup: FoSetup): Gap[] {
  // without front office access nothing else matters here
  if (!setup.canAccess) return [{ key: 'fo', text: 'Your account may not use the front office, so nothing can be posted here.', kind: 'FRONT_OFFICE', what: 'front office access' }]
  const out: Gap[] = []
  if (!setup.defaultDept || setup.defaultDept <= 0) out.push({ key: 'dept', text: 'Your account has no department, so nothing can be posted (every entry carries it).', kind: 'DEPARTMENT', what: 'a department on your account' })
  if (setup.drawerProblem) out.push({ key: 'drawer', text: `${setup.drawerProblem} Until then no cash can be taken in or paid out here.`, kind: 'DRAWER', what: 'a cash drawer (the Teller assignment and a teller number)' })
  for (const m of missingTellerRights(setup)) {
    out.push({ key: `t${m.code}`, text: `You cannot ${m.what}: New on ${m.name} (type ${m.code}) is not ticked.`, kind: 'TRANSACTION', trCode: m.code, what: `New on ${m.name} (transaction type ${m.code})` })
  }
  return out
}

/**
 * What the account lacks for the teller window, said when it opens. One thing is shown as it is; several are one summary line with Show details,
 * which opens the list over the page (anchored under the notice, so nothing below moves; Esc or a click outside closes it). Each thing has its
 * own Request access at the end of its row.
 */
export function TellerRightsNotice({ setup }: { setup: FoSetup }) {
  const gaps = gapsOf(setup)
  const anchor = useRef<HTMLDivElement>(null)
  // the notice the list opens under, taken when Show details is pressed (its width is the list's)
  const [shownAt, setShownAt] = useState<HTMLDivElement | null>(null)
  const open = !!shownAt
  if (gaps.length === 0) return null
  const blocked = !setup.canAccess || gaps.some((g) => g.kind === 'DEPARTMENT')
  const many = gaps.length > 1
  const rows = (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: many ? 0 : 0.5 }}>
      {gaps.map((g, i) => (
        <Box component="li" key={g.key} sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderTop: i === 0 ? 'none' : `1px solid ${t.palette.divider}` })}>
          <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{g.text}</Typography>
          <Box sx={{ flexShrink: 0 }}><RequestAccess inline kind={g.kind} trCode={g.trCode ?? null} what={g.what} /></Box>
        </Box>
      ))}
    </Box>
  )
  const footer = <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>Or ask an administrator to change it in Settings &gt; Users &gt; {setup.user}.</Typography>
  return (
    <Alert ref={anchor} severity={blocked ? 'error' : 'warning'} sx={{ width: '100%', '& .MuiAlert-message': { flex: 1, minWidth: 0 } }}>
      {many ? (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, flex: 1 }}>Your account is missing {gaps.length} things for this window.</Typography>
            <Button size="small" color="inherit" onClick={() => setShownAt(open ? null : anchor.current)} aria-expanded={open} aria-controls="teller-rights-details" aria-haspopup="dialog"
              endIcon={open ? <FiChevronUp aria-hidden /> : <FiChevronDown aria-hidden />}>{open ? 'Hide details' : 'Show details'}</Button>
          </Box>
          {/* over the page, the notice's width, just under it: the page below does not move */}
          <Popover
            open={open} anchorEl={shownAt} onClose={() => setShownAt(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            slotProps={{ paper: { id: 'teller-rights-details', role: 'dialog', 'aria-label': 'What your account is missing', sx: (th) => ({ ...glass(th), mt: 0.5, px: 1.75, py: 1, width: shownAt?.offsetWidth, maxWidth: 'calc(100vw - 32px)', maxHeight: '60vh', overflow: 'auto' }) } }}
          >
            {rows}
            {footer}
          </Popover>
        </>
      ) : <>{rows}{footer}</>}
    </Alert>
  )
}

/** The photo on the teller's member card (the profile's is larger). */
const TELLER_PHOTO = 76

function MemberCard({ id, lk }: { id: Id; lk: ReturnType<typeof getLookups> extends Promise<infer T> ? T | undefined : never }) {
  const member = useQuery({ queryKey: ['member', id], queryFn: () => getMember(id.branchCode, id.clientId) })
  const photo = useMemberImage('photo', id)
  const savings = useQuery({ queryKey: ['teller-savings', id], queryFn: () => getSavings(id.branchCode, id.clientId), retry: false })
  const shares = useQuery({ queryKey: ['teller-shares', id], queryFn: () => getShares(id.branchCode, id.clientId), retry: false })
  const loans = useQuery({ queryKey: ['teller-loans', id], queryFn: () => getLoans(id.branchCode, id.clientId, false), retry: false })
  const m = member.data
  const status = m ? statusOf(m, lk) : null
  const type = m?.clientType != null ? lk?.clientType?.[m.clientType] : null
  const theme = useTheme()
  const loanBalance = loans.data ? (Array.isArray(loans.data) ? loans.data : []).reduce((n, l) => n + (l.outstanding ?? 0), 0) : null
  return (
    <Card title="Member information" icon={<FiUser />}>
      <Box sx={{ display: 'flex', gap: 1.75, alignItems: 'center', mb: 1.5 }}>
        {/* the profile's frame: the photo in a frame of the person's chosen colour, amber when dormant, grey when closed */}
        <Box sx={{ flexShrink: 0 }}>
          <Ring size={TELLER_PHOTO} color={status?.kind === 'success' ? theme.palette.primary.main : status?.kind === 'warning' ? theme.palette.warning.main : theme.palette.divider}>
            <Avatar variant="square" src={photo ?? undefined} alt={m ? `Photo of ${fullName(m)}` : ''} sx={(t) => ({ width: TELLER_PHOTO, height: TELLER_PHOTO, borderRadius: '2px', bgcolor: t.palette.mode === 'dark' ? '#3A3A3C' : '#E5E7EB', color: 'text.secondary' })}><FiUser size={34} aria-hidden /></Avatar>
          </Ring>
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          {/* the whole name, wrapping onto a second line when long, so the teller can match it to the member's ID */}
          <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 0.75, minWidth: 0 }}>
            <Typography variant="h5" component="p" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{m ? fullName(m) : '…'}</Typography>
            {status && <Chip size="small" label={status.label} color={status.kind === 'default' ? 'default' : status.kind} variant="outlined" sx={{ flexShrink: 0 }} />}
            <KycNotice id={id} />
            <OwesChip id={id} />
          </Box>
          <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 1.5, rowGap: 0.25 }}>
            <Fact label="Member no.">{memberNo(id)}</Fact>
            {type && <Fact label="Type">{type}</Fact>}
            {m?.dateOpened && <Fact label="Member since">{fmtDate(m.dateOpened)}</Fact>}
          </Box>
        </Box>
      </Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
        <Balance label="Savings" icon={<FiArrowDownCircle />} value={savings.data ? savings.data.totalBalance : savings.isError ? 0 : null} color={tileFill.green} />
        <Balance label="Share capital" icon={<FiPercent />} value={shares.data ? shares.data.totalBalance : shares.isError ? 0 : null} color={tileFill.blue} />
        <Balance label="Loans owed" icon={<PesoIcon />} value={loanBalance} color={tileFill.orange} />
      </Box>
    </Card>
  )
}

/** The accounts of the member and what can be taken out of each. */
function AccountSummary({ id }: { id: Id }) {
  const savings = useQuery({ queryKey: ['teller-savings', id], queryFn: () => getSavings(id.branchCode, id.clientId), retry: false })
  return (
    <Card title="Account summary" icon={<FiCreditCard />} color={tileFill.green}>
      <LoadingBlock q={savings} what="the savings accounts" />
      {savings.data && savings.data.accounts.length === 0 && <Typography color="text.secondary">No savings accounts.</Typography>}
      <Box sx={{ display: 'grid', gap: 1 }}>
        {savings.data?.accounts.filter((a) => a.status === 15).map((a) => (
          <Box key={`${a.typeCode}-${a.refNo}`} sx={(t) => ({ p: 1.25, borderRadius: `${SURFACE_RADIUS - 2}px`, border: `1px solid ${t.palette.divider}`, bgcolor: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.55)' })}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle2" component="p" noWrap>{a.type ?? 'Savings'}</Typography>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }} color="text.secondary" noWrap>{a.refNoText ?? a.refNo}</Typography>
              </Box>
              <Chip size="small" label={a.statusName} color="success" variant="outlined" />
            </Box>
            {([['Current balance', a.balance, false], ['Available balance', a.available, true], ['Hold amount', a.held + a.uncleared, false]] as const).map(([k, v, main]) => (
              <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', py: 0.2 }}>
                <Typography variant="body2" color="text.secondary">{k}</Typography>
                <Typography sx={{ fontSize: main ? 15 : 13, fontWeight: main ? 600 : 500, fontVariantNumeric: 'tabular-nums' }}>{money(v)}</Typography>
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    </Card>
  )
}

/** The signed-in teller's own cash for the day. A full count is done on the Summary tab. */
function DrawerCard({ setup }: { setup: FoSetup }) {
  const totals = useQuery({ queryKey: ['fo-totals', setup.systemDate], queryFn: () => getFoTellerTotals(setup.systemDate), staleTime: 15_000, refetchInterval: 30_000 })
  const c = totals.data?.cash
  const rows: [string, number | undefined][] = [['Beginning balance', c?.beginning], ['Cash in', c?.in], ['Cash out', c?.out], ['Pending in', c?.pendingIn], ['Pending out', c?.pendingOut]]
  return (
    <Card title="Cash drawer" icon={<FiBriefcase />} color={tileFill.teal}>
      {totals.data && !totals.data.known && <Typography color="text.secondary">{totals.data.reason}</Typography>}
      <LoadingBlock q={totals} what="the drawer totals" />
      {totals.data?.known && (
        <>
          {rows.map(([k, v]) => (
            <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.2 }}>
              <Typography variant="body2" color="text.secondary">{k}</Typography><Typography sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(v ?? 0)}</Typography>
            </Box>
          ))}
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: 1, borderColor: 'divider', mt: 0.75, pt: 0.75 }}>
            <Typography variant="subtitle2" component="p">Total cash</Typography><Typography variant="h5" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(c?.ending ?? 0)}</Typography>
          </Box>
        </>
      )}
    </Card>
  )
}

/** The kind of a transaction as a small coloured label: money in green, money out red, loans orange, the rest blue. */
function TypeBadge({ type }: { type: string | null }) {
  const t = type ?? '—'
  const c = /withdraw|disburse|payout|pay-out|voucher|release/i.test(t) ? tileFill.red : /loan/i.test(t) ? tileFill.orange : /deposit|receipt|payment|collection/i.test(t) ? tileFill.green : tileFill.blue
  return <Box component="span" sx={{ display: 'inline-block', maxWidth: '100%', px: 0.75, py: 0.1, borderRadius: `${RADIUS}px`, fontSize: 11, fontWeight: 600, color: c, bgcolor: `${c}1A`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'middle' }}>{t}</Box>
}

/** The day's transactions as they come in, newest first. It refreshes by itself. */
function TodayCard({ setup }: { setup: FoSetup }) {
  const ids = useMemo(() => setup.tabs.flatMap((t) => t.types).filter((t) => t.canFind).map((t) => t.id), [setup])
  const { data, isFetching } = useQuery({ queryKey: ['fo-summary', setup.systemDate, ids], queryFn: () => listFoTransactions(setup.systemDate, ids, ''), enabled: ids.length > 0, refetchInterval: 15_000 })
  const rows = (data ?? []).slice(0, 8)
  return (
    <Card title="Today’s transactions" icon={<FiActivity />} color={tileFill.indigo} action={<Chip size="small" color={isFetching ? 'default' : 'success'} variant="outlined" label="Live" />}>
      <Table size="small" aria-label="Today’s transactions" sx={(t) => ({ '& td, & th': { py: 0.6, px: 0.75, fontSize: 12, borderBottom: `0.5px solid ${t.palette.divider}` }, '& th': { fontSize: 11, fontWeight: 600, color: 'text.secondary' }, '& tbody tr:last-of-type td': { borderBottom: 0 } })}>
        <TableHead><TableRow><TableCell>Time</TableCell><TableCell>Type</TableCell><TableCell>Member</TableCell><TableCell align="right">Amount</TableCell></TableRow></TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.year}-${r.module}-${r.code}-${r.ctlNo}`}>
              <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.time?.slice(0, 5)}</TableCell><TableCell><TypeBadge type={r.type} /></TableCell>
              <TableCell sx={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.clientName ?? '—'}</TableCell>
              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(r.total)}</TableCell>
            </TableRow>
          ))}
          {data && rows.length === 0 && <TableRow><TableCell colSpan={4}><Typography variant="body2" sx={{ p: 1, textAlign: 'center' }} color="text.secondary">Nothing yet today.</Typography></TableCell></TableRow>}
        </TableBody>
      </Table>
    </Card>
  )
}

/**
 * The teller's workspace. Search for the member, see who they are and what they hold, choose what they want to do (the quick actions), and do it in the section in the middle.
 * Every cash deposit and withdrawal on a member's accounts happens here, in the teller window, and nowhere else: savings deposits and withdrawals, share capital payments and
 * withdrawals, loan payments, and time deposit placements, interest withdrawals and pre-terminations. The member's profile only shows the accounts. The posting rules (open
 * drawer, limits, holds, supervisor approvals) belong to the cashier signed in here. The right side keeps the drawer and the day's work in view.
 */
export default function MemberAccountsPanel({ setup }: { setup: FoSetup }) {
  const { data: lk } = useQuery({ queryKey: ['lookups'], queryFn: getLookups, staleTime: 300_000 /* re-read every 5 minutes, like the server, so a value added to a lookup table appears */ })
  // back within a few minutes: the same member is still open; the first time, or after a long while, the window starts at the search
  const [id, setIdState] = useState<Id | null>(() => resumedMember(Date.now()))
  const currentMember = useRef<Id | null>(id)
  useEffect(() => { currentMember.current = id }, [id])
  useEffect(() => () => { setLastTeller({ id: currentMember.current, at: Date.now() }) }, [])
  /** The kind chosen under Go to account; the transaction panel then offers only accounts of that kind. A new member starts with all of them. */
  const [only, setOnly] = useState<TellerOnly>(null)
  const setId = (next: Id | null) => { setIdState(next); setOnly(null) }
  const off = useFeaturesOff()
  // the sections and quick tiles of an area this cooperative switched off (Settings > System > Features) are left out
  // receivables (the canteen) only for a member who has such an account
  const receivables = useReceivables(id)
  const offered = (x: Section) => featureOn(off, SECTION_FEATURE[x]) && (x !== 'Receivables' || (receivables.data?.accounts.length ?? 0) > 0)
  const sections = SECTIONS.filter(offered)
  const quick = QUICK.filter((q) => offered(q.section))
  const [picked, setSection] = useState<Section>(sections[0] ?? 'Share Capital')
  const section = sections.includes(picked) ? picked : (sections[0] ?? 'Share Capital')
  const [preset, setPreset] = useState<TellerPreset | null>(null)
  const [cols, setColsState] = useState<number[]>(storedCols)
  const container = useRef<HTMLDivElement>(null)
  const setCols = (c: number[]) => setColsState(c)

  // No member yet: nothing but the search, in the middle of the window, ready to type into.
  if (!id) {
    return (
      <Box component="section" aria-labelledby="teller-start" sx={{ minHeight: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.5, px: 2, pb: '8vh' }}>
        <IconChip icon={<FiSearch />} size={44} />
        <Typography id="teller-start" variant="h5" component="h2">Who is at the window?</Typography>
        <MemberSearchBox lk={lk} onPick={setId} width="min(560px, 100%)" autoFocus />
        <Typography variant="body2" color="text.secondary">Type a name or member number, then ↑ ↓ and Enter to open the member.</Typography>
      </Box>
    )
  }

  return (
    <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <MemberSearchBox lk={lk} onPick={setId} width={{ xs: '100%', md: '60%', lg: '50%' }} />
      {/* what the account lacks is said at the top of the Front Office page, beside the business day notice (FrontOfficePage) */}

      <Box ref={container} sx={{ display: 'grid', alignItems: 'start', gridTemplateColumns: `${cols[0] === 0 ? '0px' : `minmax(0, ${cols[0]}fr)`} 10px ${cols[1] === 0 ? '0px' : `minmax(0, ${cols[1]}fr)`} 10px ${cols[2] === 0 ? '0px' : `minmax(0, ${cols[2]}fr)`}` }}>
        <Box className="col" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0, ...(cols[0] === 0 && { visibility: 'hidden', overflow: 'hidden' }) }}>
          <MemberCard id={id} lk={lk} />
          <Card title="Go to account" icon={<FiGrid />} color={tileFill.purple}>
            <Box sx={{ display: 'grid', gap: 0.75, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
              {quick.map((q) => (
                <ButtonBase
                  key={q.label} disabled={!id} aria-label={q.label} aria-pressed={only === q.only}
                  onClick={() => {
                    // a second click on the chosen kind shows every account again
                    if (only === q.only) { setOnly(null); return }
                    setOnly(q.only); setSection(q.section)
                    if (q.preset) setPreset({ ...q.preset, seq: (preset?.seq ?? 0) + 1 })
                  }}
                  sx={(t) => ({
                    flexDirection: 'column', gap: 0.75, py: 1.25, borderRadius: `${SURFACE_RADIUS}px`, border: `1px solid ${t.palette.divider}`, bgcolor: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.55)',
                    transition: 'background-color 140ms, border-color 140ms, transform 140ms', '&:hover': { bgcolor: t.palette.action.hover }, '&:active': { transform: 'scale(0.97)' }, '&.Mui-disabled': { opacity: 0.45 },
                    ...(only === q.only && { borderColor: q.color, bgcolor: `${q.color}14`, boxShadow: `inset 0 0 0 1px ${q.color}`, '&:hover': { bgcolor: `${q.color}1F` } }),
                  })}
                >
                  <IconChip icon={q.icon} color={q.color} size={34} />
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>{q.label}</Typography>
                </ButtonBase>
              ))}
            </Box>
          </Card>
          <TodayCard setup={setup} />
        </Box>

        <Splitter index={0} cols={cols} setCols={setCols} container={container} />
        <Box className="col" sx={{ minWidth: 0, ...(cols[1] === 0 && { visibility: 'hidden', overflow: 'hidden' }) }}>
          {!id ? (
            <Box sx={(t) => ({ ...glass(t), p: 5, display: 'grid', placeItems: 'center', textAlign: 'center', minHeight: 260 })}>
              <Box>
                <Box sx={{ display: 'flex', justifyContent: 'center', mb: 1.5 }}><IconChip icon={<FiSearch />} size={52} /></Box>
                <Typography variant="h5" component="p" sx={{ mb: 0.5 }}>Find a member to begin</Typography>
                <Typography sx={{ maxWidth: 320, mx: 'auto' }} color="text.secondary">Search by name or member number above. Their accounts, balances and the transaction form open here.</Typography>
              </Box>
            </Box>
          ) : (
            <>
              <TellerTransaction id={id} preset={preset} only={only} onShowAll={() => setOnly(null)} />
              <Box role="tablist" aria-label="Member accounts" sx={(t) => ({ display: 'flex', gap: '2px', p: '3px', mb: 1.25, borderRadius: `${SURFACE_RADIUS}px`, bgcolor: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' })}>
                {sections.map((x) => (
                  <ButtonBase
                    key={x} role="tab" aria-selected={section === x} onClick={() => setSection(x)}
                    sx={(t) => ({
                      flex: 1, minWidth: 0, minHeight: 28, px: 1, borderRadius: `${SURFACE_RADIUS - 2}px`, fontSize: 13, fontWeight: section === x ? 600 : 500, fontFamily: 'inherit',
                      color: section === x ? 'text.primary' : 'text.secondary', transition: 'background-color 160ms, color 160ms',
                      ...(section === x && { bgcolor: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.16)' : '#FBFBFC', boxShadow: t.palette.mode === 'dark' ? '0 1px 2px rgba(0,0,0,0.4)' : '0 1px 3px rgba(0,0,0,0.12)' }),
                    })}
                  ><Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x}</Box></ButtonBase>
                ))}
              </Box>
              {section === 'Savings' && <SavingsTab id={id} teller />}
              {section === 'Share Capital' && <ShareCapitalTab id={id} teller />}
              {section === 'Loans' && <LoansTab branchCode={id.branchCode} clientId={id.clientId} teller />}
              {section === 'Time Deposits' && <TimeDepositsTab id={id} teller />}
              {section === 'Receivables' && <ReceivablesTab id={id} teller />}
            </>
          )}
        </Box>

        <Splitter index={1} cols={cols} setCols={setCols} container={container} />
        <Box className="col" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0, ...(cols[2] === 0 && { visibility: 'hidden', overflow: 'hidden' }) }}>
          {id && <AccountSummary id={id} />}
          <DrawerCard setup={setup} />
          <Card title="Notes and reminders" icon={<FiInfo />} color={tileFill.gray}>
            <Box component="ul" sx={{ m: 0, pl: 2, fontSize: 12, display: 'grid', gap: 0.5, color: 'text.secondary' }}>{REMINDERS.map((r) => <li key={r}>{r}</li>)}</Box>
          </Card>
        </Box>
      </Box>
    </Box>
  )
}

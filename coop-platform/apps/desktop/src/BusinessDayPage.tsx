import { alpha, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, type Theme } from '@mui/material'
import { DatabaseChangeNotice } from './DatabaseChangeNotice'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import {
  FiAlertCircle, FiAlertTriangle, FiBarChart2, FiCalendar, FiCheckSquare, FiClock, FiColumns, FiCreditCard, FiEdit3, FiFileText, FiInbox, FiList,
  FiLock, FiPercent, FiRefreshCw, FiRepeat, FiShield, FiSliders, FiTrendingUp, FiUnlock, FiUsers, FiX,
} from 'react-icons/fi'
import { checkStartDay, endDay, getBusinessDay, getDayJobs, getDrawerOpen, reopenDay, runDayJobs, setDrawerOpenPolicy, startDay, type BusinessDayState, type DayCheck, type DayJobs, type DayJobStep } from './api'
import { useMe } from './session'
import { AboutNote, InfoTip, listTable, ScreenTitle, Surface } from './appleUi'
import { appBackground, LIGHT } from './glass'
import { RADIUS, SURFACE_RADIUS } from './theme'
import { ConfirmButton, ReasonDialog } from './ui/dialogs'
import { notifyError } from './ui/notices'
import { LoadingBlock, LoadingRow } from './ui/Loading'

/** At least this many letters for a reason (closing a day that failed a check, reopening one); the server checks the same. */
const MIN_REASON = 10

const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Status colours only: green done or passed, amber to review or not today, red failed; grey for nothing yet. */
type Tone = 'success' | 'warning' | 'error' | 'neutral'
const toneColor = (t: Theme, tone: Tone) => (tone === 'neutral' ? t.palette.text.secondary : t.palette[tone].main)

/** A small rounded square with an icon, tinted in a status colour (or the accent, for the screen's own mark). */
function Mark({ icon, tone, size }: { icon: ReactNode; tone: Tone | 'primary'; size: number }) {
  return (
    <Box aria-hidden sx={(t) => {
      const c = tone === 'primary' ? t.palette.primary.main : tone === 'neutral' ? t.palette.text.secondary : t.palette[tone].main
      return { width: size, height: size, flex: 'none', display: 'grid', placeItems: 'center', borderRadius: `${Math.round(size * 0.28)}px`, color: c, bgcolor: alpha(c, 0.13), fontSize: Math.round(size * 0.52), lineHeight: 0 }
    }}>{icon}</Box>
  )
}

/** The subject of each End Day check and end-of-day job, as an icon; the colour around it says how it stands. */
const CHECK_ICONS: Record<string, ReactNode> = {
  drawers: <FiInbox />, handoffs: <FiRepeat />, balanced: <FiColumns />, posted: <FiFileText />, drafts: <FiEdit3 />, approvals: <FiUsers />,
  vouchers: <FiFileText />, uncollected: <FiClock />, differences: <FiAlertCircle />,
}
const JOB_ICONS: Record<string, ReactNode> = {
  balances: <FiBarChart2 />, loan_aging: <FiPercent />, maturities: <FiClock />, accruals: <FiTrendingUp />, cheques: <FiCreditCard />,
}

/** A page of a desk calendar for a date: the weekday on top, the day large, the month and year under it. */
function DateLeaf({ iso, tone }: { iso: string; tone: Tone }) {
  const d = new Date(`${iso}T00:00:00`)
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', o)
  return (
    <Box aria-hidden sx={(t) => ({
      width: 64, flex: 'none', textAlign: 'center', overflow: 'hidden', borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: 'divider',
      bgcolor: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.06)' : LIGHT.paper,
    })}>
      <Typography variant="overline" component="p" sx={(t) => ({ py: 0.25, color: toneColor(t, tone), bgcolor: alpha(toneColor(t, tone), 0.12) })}>{part({ weekday: 'short' })}</Typography>
      <Typography variant="h3" component="p" sx={{ pt: 0.25 }}>{d.getDate()}</Typography>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ pb: 0.5, textTransform: 'uppercase', fontWeight: 600 }}>{part({ month: 'short', year: 'numeric' })}</Typography>
    </Box>
  )
}

/** The heading of a card: a small icon square, the title, a line saying how it stands, and its actions on the right. */
function CardHead({ icon, tone = 'neutral', title, status, about, children }: { icon: ReactNode; tone?: Tone; title: string; status?: ReactNode; about?: ReactNode; children?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, pt: 1.25, pb: 1, flexWrap: 'wrap' }}>
      <Mark tone={tone} icon={icon} size={28} />
      <Box sx={{ flex: 1, minWidth: 140 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          <Typography variant="h6" component="h2">{title}</Typography>
          {about && <InfoTip label={`About ${title}`}>{about}</InfoTip>}
        </Box>
        {status && <Typography variant="body2" color="text.secondary">{status}</Typography>}
      </Box>
      {/* The card's actions keep to the right, even when they wrap under the title. */}
      {children && <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>{children}</Box>}
    </Box>
  )
}

/** The list the End Day checks and the end-of-day jobs sit in: one full-width card under another. */
const tileGrid = { listStyle: 'none', m: 0, px: 1.5, pb: 1.5, pt: 0, display: 'grid', gap: 0.75, gridTemplateColumns: '1fr' } as const

/** One full-width card of a status list: what it is about, what was found, and a chip saying how it stands; the card takes its status colour only when it needs attention. */
function StatusTile({ name, tone, calm, icon, label, detail, detailColor = 'text.secondary', chip, foot }: {
  name: string; tone: Tone; calm: boolean; icon: ReactNode; label: string; detail: ReactNode; detailColor?: string; chip: string; foot?: ReactNode
}) {
  return (
    <Box component="li" aria-label={name}
      sx={(t) => ({
        display: 'flex', alignItems: 'center', gap: 1.25, py: 0.75, px: 1.25, minWidth: 0, borderRadius: `${SURFACE_RADIUS}px`, border: 1,
        borderColor: calm ? 'divider' : alpha(toneColor(t, tone), 0.45), bgcolor: alpha(toneColor(t, tone), calm ? 0.05 : 0.08),
      })}>
      <Mark tone={tone} icon={icon} size={26} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" component="p">{label}</Typography>
        {detail && <Typography variant="body2" color={detailColor}>{detail}</Typography>}
      </Box>
      <Box sx={{ flex: 'none', textAlign: 'right' }}>
        <Chip size="small" variant="outlined" color={tone === 'neutral' ? 'default' : tone} label={chip} />
        {foot && <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 0.25 }}>{foot}</Typography>}
      </Box>
    </Box>
  )
}

/** One End Day check as a card: what it checks, what was found, and passed, failed or to review. */
function CheckCard({ c }: { c: DayCheck }) {
  const tone: Tone = c.ok ? 'success' : c.mustPass ? 'error' : 'warning'
  return (
    <StatusTile name={`${c.label}: ${c.ok ? 'passed' : c.mustPass ? 'failed' : 'to review'}`} tone={tone} calm={c.ok}
      icon={CHECK_ICONS[c.key] ?? <FiCheckSquare />}
      label={c.label} detail={c.detail} chip={c.ok ? 'Passed' : c.mustPass ? 'Failed' : 'To review'} />
  )
}

function ChecksCard({ s, checking, onCheck }: { s: BusinessDayState; checking: boolean; onCheck: () => void }) {
  const passed = s.checks.filter((c) => c.ok).length
  const failing = s.checks.filter((c) => c.mustPass && !c.ok).length
  const tone: Tone = failing > 0 ? 'error' : passed < s.checks.length ? 'warning' : 'success'
  return (
    <Surface label="End Day checks">
      <CardHead icon={<FiCheckSquare />} tone={tone} title="End Day checks"
        status={s.checks.length === 0 ? 'No checks for this day.' : `${passed} of ${s.checks.length} passed${failing > 0 ? `, ${failing} must pass first` : ''}`}>
        <Button size="small" variant="outlined" startIcon={<FiRefreshCw />} onClick={onCheck} disabled={checking}>{checking ? 'Checking…' : 'Check again'}</Button>
      </CardHead>
      <Box component="ul" aria-label="End Day checks" sx={tileGrid}>
        {s.checks.map((c) => <CheckCard key={c.key} c={c} />)}
      </Box>
    </Surface>
  )
}

/** The day's status at the top: the date as a calendar page, who opened it, and whether postings are taken; the Start Day form while none is open. */
function DayHero({ s }: { s: BusinessDayState }) {
  const behind = !!s.open && s.open.date !== s.calendarDate
  const tone: Tone = s.open ? (behind ? 'warning' : 'success') : 'neutral'
  return (
    <Box role="group" aria-label="Business day status"
      sx={(t) => ({
        overflow: 'hidden', borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: 'divider',
        background: `linear-gradient(110deg, ${alpha(toneColor(t, tone), t.palette.mode === 'dark' ? 0.2 : 0.12)} 0%, ${alpha(toneColor(t, tone), 0.03)} 65%), ${t.palette.mode === 'dark' ? 'rgba(40,40,46,0.6)' : LIGHT.panel}`,
        backdropFilter: 'blur(24px) saturate(180%)',
      })}>
      <Box sx={{ p: 1.5, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <DateLeaf iso={s.open?.date ?? s.calendarDate} tone={tone} />
        <Box sx={{ flex: 1, minWidth: 220 }}>
          <Typography variant="h4" component="p">{s.open ? s.open.words : 'No business day is open'}</Typography>
          <Typography color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.5 }}>
            <Box component="span" aria-hidden sx={{ display: 'inline-flex', fontSize: 15 }}>{s.open ? <FiClock /> : <FiLock />}</Box>
            {s.open ? `Started by ${s.open.openedBy} at ${s.open.openedAt}.`
              : s.lastClosed ? `The last day, ${s.lastClosed.words}, was ended by ${s.lastClosed.closedBy} at ${s.lastClosed.closedAt}.` : 'No business day has been started yet.'}
          </Typography>
        </Box>
        <Chip color={s.open ? (behind ? 'warning' : 'success') : 'default'} icon={s.open ? <FiUnlock /> : <FiLock />} label={s.open ? 'Open for posting' : 'Posting closed'} />
      </Box>
      {behind && (
        <Typography role="status" sx={{ mx: 1.5, mb: 1.5, display: 'flex', gap: 0.75, alignItems: 'flex-start', color: 'warning.main' }}>
          <Box component="span" aria-hidden sx={{ display: 'inline-flex', fontSize: 15, mt: '2px' }}><FiAlertTriangle /></Box>
          The open business day is not today ({s.calendarDate}). Postings are still dated {s.open!.words}. End it and start today when that day's work is done.
        </Typography>
      )}
      {!s.inUse && <Typography color="text.secondary" sx={{ mx: 1.5, mb: 1.5 }}>This server does not require a business day; postings carry the calendar date.</Typography>}
      {!s.open && (
        <Box sx={(t) => ({ borderTop: 1, borderColor: 'divider', bgcolor: t.palette.mode === 'dark' ? 'rgba(0,0,0,0.12)' : alpha(LIGHT.paper, 0.6) })}>
          {s.mayStart ? <StartPanel key={s.suggested ?? ''} s={s} />
            : <Typography sx={{ p: 1.5 }} color="text.secondary">Your account does not have the Start Day right. An administrator gives it in Settings &gt; Users, tab Transactions, Business day.</Typography>}
        </Box>
      )}
    </Box>
  )
}

function StartPanel({ s }: { s: BusinessDayState }) {
  const qc = useQueryClient()
  const [date, setDate] = useState(s.suggested ?? s.calendarDate)
  const [confirmed, setConfirmed] = useState(false)
  const check = useQuery({ queryKey: ['business-day-start-check', date], queryFn: () => checkStartDay(date), enabled: !!date, retry: false })
  const start = useMutation({
    onError: notifyError,
    meta: { done: (r: unknown) => `Business day ${(r as BusinessDayState).open?.words ?? ''} started. Postings now carry this date.` },
    mutationFn: () => startDay(date, confirmed),
    onSuccess: (r) => { qc.setQueryData(['business-day'], r); void qc.invalidateQueries({ queryKey: ['business-day-status'] }) },
  })
  const warnings = check.data?.warnings ?? []
  const problem = check.data?.problem
  const ready = !!date && !!check.data && !problem && (warnings.length === 0 || confirmed)
  const min = s.lastClosed ? plusDays(s.lastClosed.date, 1) : undefined
  return (
    <Box sx={{ px: 1.5, py: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1 }}>
        <Typography variant="subtitle2" component="h2">Start Day</Typography>
        <AboutNote label="What starting does">Opening a day lets the branch post again. Everything posted until End Day carries the date you open, even after midnight.</AboutNote>
      </Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
        <TextField type="date" label="Business date" value={date} onChange={(e) => { setDate(e.target.value); setConfirmed(false) }} sx={{ width: 200 }}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { min, max: s.calendarDate } }}
          helperText={s.suggested === date ? 'Suggested: the latest working day up to today' : ' '} />
        <ConfirmButton variant="contained" disabled={!ready || start.isPending} title="Start the business day" startIcon={<FiUnlock />}
          message={<>Open <b>{check.data && !problem ? date : ''}</b> for the branch. From now until End Day, every deposit, withdrawal, payment and voucher is dated on it.</>}
          onConfirm={() => start.mutate()}>
          Start Day
        </ConfirmButton>
      </Stack>
      {(check.error || problem) && (
        <Typography role="alert" color="error" sx={{ display: 'flex', gap: 0.75, alignItems: 'flex-start', mt: 0.5 }}>
          <Box component="span" aria-hidden sx={{ display: 'inline-flex', fontSize: 15, mt: '2px' }}><FiX /></Box>
          {problem ?? (check.error as Error).message}
        </Typography>
      )}
      {warnings.length > 0 && (
        <Box sx={(t) => ({ mt: 1, p: 1.5, borderRadius: `${RADIUS}px`, border: 1, borderColor: alpha(t.palette.warning.main, 0.45), bgcolor: alpha(t.palette.warning.main, 0.08) })}>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{warnings.map((w) => <Typography component="li" key={w}>{w}</Typography>)}</Box>
          <FormControlLabel sx={{ mt: 0.5 }} control={<Checkbox size="small" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />}
            label={<Typography>I have checked this; open the day anyway.</Typography>} />
        </Box>
      )}
    </Box>
  )
}

/** The End Day panel beside the day's status: whether it may be ended, the reason when a check fails, and End Day. */
function EndPanel({ s }: { s: BusinessDayState }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const failing = s.checks.filter((c) => c.mustPass && !c.ok)
  const end = useMutation({
    onError: notifyError,
    meta: { done: () => `Business day ${s.open?.words ?? ''} ended. Nothing more can be posted until the next day is started.` },
    mutationFn: () => endDay(failing.length > 0 ? reason.trim() : null),
    onSuccess: (r) => { qc.setQueryData(['business-day'], r); setReason(''); void qc.invalidateQueries({ queryKey: ['business-day-status'] }) },
  })
  const ready = failing.length === 0 || reason.trim().length >= MIN_REASON
  // Ending the day while it is still that day on the calendar shuts the window early, so it is asked twice; a day left open from before is asked once.
  const sameDay = s.open?.date === s.calendarDate
  const [second, setSecond] = useState(false)
  const tone: Tone = failing.length === 0 ? 'success' : 'error'
  return (
    <Box role="group" aria-label="End Day"
      sx={(t) => ({
        display: 'flex', flexDirection: 'column', gap: 1, p: 1.5, minWidth: 0,
        borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: alpha(toneColor(t, tone), 0.35),
        background: `linear-gradient(110deg, ${alpha(toneColor(t, tone), t.palette.mode === 'dark' ? 0.18 : 0.1)} 0%, ${alpha(toneColor(t, tone), 0.02)} 70%), ${t.palette.mode === 'dark' ? 'rgba(40,40,46,0.6)' : LIGHT.panel}`,
      })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
        <Mark tone={tone} icon={<FiShield />} size={28} />
        <Typography variant="h6" component="h2">{failing.length === 0 ? 'Ready to end the day' : 'Not ready to end the day'}</Typography>
      </Box>
      {failing.length === 0
        ? <Typography color="text.secondary">Every check that must pass passes. The day can be ended.</Typography>
        : (
          <Typography color="text.secondary">
            {failing.length === 1 ? 'One check that must pass does not.' : `${failing.length} checks that must pass do not.`} Settle {failing.length === 1 ? 'it' : 'them'} first,
            or give the reason for ending the day anyway. The reason and the failed checks are kept with the day and in the audit log.
          </Typography>
        )}
      {!s.mayEnd && <Typography color="text.secondary">Your account does not have the End Day right. An administrator gives it in Settings &gt; Users, tab Transactions, Business day.</Typography>}
      {s.mayEnd && failing.length > 0 && (
        <TextField label="Reason for ending the day anyway" value={reason} onChange={(e) => setReason(e.target.value)} fullWidth multiline minRows={2}
          helperText={reason.trim().length < MIN_REASON ? `At least ${MIN_REASON} letters.` : ' '} slotProps={{ htmlInput: { maxLength: 300 } }} />
      )}
      {s.mayEnd && (
        <ConfirmButton variant="contained" fullWidth color={failing.length > 0 ? 'warning' : 'primary'} disabled={!ready || end.isPending} title="End the business day" startIcon={<FiLock />}
          sx={{ mt: 'auto' }}
          message={<>Close <b>{s.open?.words}</b>. Nothing more can be posted on it, and nothing can be posted at all until the next day is started. Only an administrator can reopen it.{failing.length > 0 && <> It closes with {failing.length === 1 ? 'a check' : 'checks'} failing, for the reason given.</>}</>}
          onConfirm={() => (sameDay ? setSecond(true) : end.mutate())}>
          {end.isPending ? 'Running the jobs and ending…' : 'End Day'}
        </ConfirmButton>
      )}
      {second && (
        <Dialog open onClose={() => setSecond(false)} maxWidth="xs" fullWidth>
          <DialogTitle>End today’s business day now?</DialogTitle>
          <DialogContent>
            <Typography component="div">
              <b>{s.open?.words}</b> is still today on the calendar. Once it is ended, no deposit, withdrawal, payment or voucher can be posted for the rest of the day
              unless an administrator reopens it. End it only when the branch is done for today.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSecond(false)}>Keep it open</Button>
            <Button variant="contained" color="warning" onClick={() => { setSecond(false); end.mutate() }}>Yes, end today</Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  )
}

/** One end-of-day job as a card, in the same grid as the End Day checks: what it does, what it found or why it failed, and done, failed or not run yet. */
function JobCard({ st }: { st: DayJobStep }) {
  const done = st.status === 'DONE', failed = st.status === 'FAILED'
  const tone: Tone = done ? 'success' : failed ? 'error' : 'neutral'
  return (
    <StatusTile name={`${st.label}: ${st.status.toLowerCase()}`} tone={tone} calm={!failed}
      icon={JOB_ICONS[st.key] ?? <FiList />}
      label={st.label} detail={st.error ?? st.result ?? (done ? 'Done.' : 'Runs at End Day, or now with Run the jobs now.')} detailColor={failed ? 'error' : 'text.secondary'}
      chip={done ? 'Done' : failed ? `Failed (${st.attempts} ${st.attempts === 1 ? 'try' : 'tries'})` : 'Not run yet'} foot={done ? st.finishedAt : null} />
  )
}

/**
 * The end-of-day jobs of the open day (balance snapshot, loan aging and penalties, time deposit maturities, interest accruals due, cheques past their
 * clearing day). End Day runs them by itself before closing; they can be run earlier here. A step that failed is tried again on the next run; the
 * steps that read the day are done again at End Day so they see the whole day.
 */
function JobsPanel({ s }: { s: BusinessDayState }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['business-day-jobs', s.open?.date], queryFn: () => getDayJobs(s.open?.date), retry: false })
  const run = useMutation({
    onError: notifyError,
    meta: { done: (r: unknown) => ((r as DayJobs).status === 'FAILED' ? 'The end-of-day jobs ran; a step failed and is tried again on the next run.' : 'The end-of-day jobs ran.') },
    mutationFn: runDayJobs,
    onSuccess: (r) => { qc.setQueryData(['business-day-jobs', s.open?.date], r); void qc.invalidateQueries({ queryKey: ['business-day'] }) },
  })
  const j = q.data
  const done = j?.steps.filter((st) => st.status === 'DONE').length ?? 0
  const failed = j?.steps.some((st) => st.status === 'FAILED') ?? false
  const tone: Tone = !j ? 'neutral' : failed ? 'error' : done === j.steps.length ? 'success' : 'neutral'
  return (
    <Surface label="End-of-day jobs">
      <CardHead icon={<FiList />} tone={tone} title="End-of-day jobs"
        status={run.isPending ? 'Running; this can take a minute.' : j?.available ? `${done} of ${j.steps.length} done` : undefined}
        about="End Day runs them by itself before it closes the day. Nothing is posted by them except the interest runs that fall due, which wait for approval.">
        {s.mayEnd && j?.available && (
          <Button size="small" variant="outlined" startIcon={<FiRefreshCw />} disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? 'Running…' : 'Run the jobs now'}</Button>
        )}
      </CardHead>
      {(q.isLoading || !j) ? <Box sx={{ px: 2, pb: 2 }}><LoadingBlock q={q} what="the end-of-day jobs" /></Box>
        : !j.available ? <Box sx={{ px: 2, pb: 2 }}><DatabaseChangeNotice>The end-of-day jobs are not set up in this database yet.</DatabaseChangeNotice></Box>
          : (
            <Box component="ul" aria-label="End-of-day jobs" sx={tileGrid}>
              {j.steps.map((st) => <JobCard key={st.key} st={st} />)}
            </Box>
          )}
    </Surface>
  )
}

/** Whether tellers and cashiers must count their drawer at the start of the day before taking or paying out cash (administrators change it). */
function DrawerRule() {
  const qc = useQueryClient()
  const me = useMe()
  const admin = me.admin
  const q = useQuery({ queryKey: ['drawer-open'], queryFn: getDrawerOpen, retry: false })
  const [asking, setAsking] = useState<boolean | null>(null)
  const policyOn = q.data?.policyOn
  if (!q.data?.available && !admin) return null
  return (
    <Box sx={{ flex: { md: '1 1 0' }, minWidth: 0 }}>
    <Surface label="Business day rules">
      <CardHead icon={<FiSliders />} title="Rules" />
      <Box sx={{ px: 1.5, py: 1, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', borderTop: 1, borderColor: 'divider' }}>
        <Box sx={{ flex: 1, minWidth: 240 }}>
          <Typography variant="subtitle2" component="p">Open the drawer before cash</Typography>
          <Typography variant="body2" color="text.secondary">
            {policyOn === false ? 'Off: tellers may take and pay out cash without counting their drawer first.'
              : 'On: each teller and cashier counts their drawer once at the start of the business day (Cash Handover > Open my drawer) before any cash crosses the window.'}
          </Typography>
        </Box>
        {admin && policyOn !== undefined && (
          <FormControlLabel control={<Switch checked={policyOn} onChange={(e) => setAsking(e.target.checked)} />} label={<Typography>{policyOn ? 'On' : 'Off'}</Typography>} />
        )}
      </Box>
      {asking !== null && (
        <ReasonDialog title={asking ? 'Require opening the drawer' : 'Stop requiring the drawer count'} label="Why (kept in the audit log)" onClose={() => setAsking(null)}
          onRun={(reason) => setDrawerOpenPolicy(asking, reason).then(() => { void qc.invalidateQueries({ queryKey: ['drawer-open'] }) })} />
      )}
    </Surface>
    </Box>
  )
}

/**
 * Front Office > Business Day: Start Day and End Day, the way core banking systems run the day. Postings carry the branch's open business date and are
 * refused while none is open. End Day checks that every teller who handled cash closed the drawer, no hand-off is waiting and the day balances; a day
 * can be ended with a failed check only with a reason. An administrator may reopen the last closed day. The rights are Start Day and End Day in
 * Settings > Users > Transactions.
 */
export default function BusinessDayPage() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['business-day'], queryFn: getBusinessDay, refetchInterval: 30_000, retry: false })
  const [reopening, setReopening] = useState(false)
  const s = q.data
  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1200, mx: 'auto' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
          <Mark tone="primary" icon={<FiCalendar />} size={28} />
          <ScreenTitle title="Business Day">
            The branch posts on one business day at a time. Start Day opens it in the morning; End Day checks the drawers and the books and closes it.
            While no day is open, nothing can be posted.
          </ScreenTitle>
        </Box>
        <LoadingBlock q={q} what="the business day" />
        {s && !s.available && (
          <DatabaseChangeNotice>The business day is not set up in this database yet; until it is, postings carry the calendar date.</DatabaseChangeNotice>
        )}
        {s && s.available && (
          <Stack spacing={1.5}>
            {/* The day's status takes three quarters of the top row and End Day the last quarter; stacked on a narrow window, and the status alone while no day is open. */}
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: s.open ? '3fr 1fr' : '1fr' }, alignItems: 'stretch' }}>
              <DayHero s={s} />
              {s.open && <EndPanel s={s} />}
            </Box>

            {s.open && (
              <>
                {/* Checks and jobs side by side, one column each; stacked on a narrow window. */}
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, alignItems: 'stretch' }}>
                  <ChecksCard s={s} checking={q.isFetching} onCheck={() => void qc.invalidateQueries({ queryKey: ['business-day'] })} />
                  <JobsPanel s={s} />
                </Box>
              </>
            )}

            {/* Recent days take three quarters of the row and the rules the last quarter, as in the top row; stacked on a narrow window. */}
            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 1.5, alignItems: { md: 'flex-start' } }}>
            <Box sx={{ flex: { md: '3 1 0' }, minWidth: 0 }}>
            <Surface label="Recent business days">
              <CardHead icon={<FiClock />} title="Recent days" status={s.legacyDate ? `The old system's own business date was ${s.legacyDate}; it is not changed from here.` : undefined}>
                {s.mayReopen && <Button size="small" variant="outlined" color="warning" onClick={() => setReopening(true)}>Reopen {s.lastClosed?.words}</Button>}
              </CardHead>
              <Table size="small" aria-label="Recent business days" sx={listTable}>
                <TableHead><TableRow><TableCell>Business day</TableCell><TableCell>Started</TableCell><TableCell>Ended</TableCell><TableCell>Note</TableCell></TableRow></TableHead>
                <TableBody>
                  <LoadingRow q={q} what="the days" />
                  {s.recent.length === 0 && <TableRow><TableCell colSpan={4}><Typography color="text.secondary">No business day yet.</Typography></TableCell></TableRow>}
                  {s.recent.map((d) => (
                    <TableRow key={d.date}>
                      <TableCell>{d.words}</TableCell>
                      <TableCell>{d.openedBy}<Typography variant="body2" color="text.secondary">{d.openedAt}</Typography></TableCell>
                      <TableCell>{d.status === 'OPEN' ? <Chip size="small" color="success" variant="outlined" label="Open" /> : <>{d.closedBy}<Typography variant="body2" color="text.secondary">{d.closedAt}</Typography></>}</TableCell>
                      <TableCell sx={{ maxWidth: 320 }}>
                        {d.overrideReason
                          ? <><Typography variant="subtitle2" component="p" sx={{ color: 'warning.main' }}>Ended with checks failing</Typography><Typography variant="body2">{d.overrideReason}</Typography><Typography variant="body2" color="text.secondary">{d.failedChecks}</Typography></>
                          : d.status === 'CLOSED' ? <Typography variant="body2" color="text.secondary">All checks passed</Typography> : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Surface>
            </Box>
            <DrawerRule />
            </Box>
          </Stack>
        )}
      </Box>
      {reopening && s?.lastClosed && (
        <ReasonDialog title={`Reopen ${s.lastClosed.words}`} label={`Why it is reopened (at least ${MIN_REASON} letters)`} onClose={() => setReopening(false)}
          onRun={(reason) => reopenDay(reason).then((r) => { qc.setQueryData(['business-day'], r); void qc.invalidateQueries({ queryKey: ['business-day-status'] }) })} />
      )}
    </Box>
  )
}

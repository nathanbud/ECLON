import { alpha, Box, Chip, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import {
  FiAlertTriangle, FiBookOpen, FiBox, FiCheck, FiCreditCard, FiDownload, FiList, FiPackage, FiSettings, FiShoppingCart, FiUsers, FiX,
} from 'react-icons/fi'
import { getStarterSetup, loadStarterLists, type StarterList, type StarterStatus } from './api'
import { Hinted, ScreenTitle, Surface } from './appleUi'
import { appBackground, LIGHT } from './glass'
import { SURFACE_RADIUS } from './theme'
import { ConfirmButton } from './ui/dialogs'
import { LoadingBlock } from './ui/Loading'
import { notifyError } from './ui/notices'
import { CardHead, Mark, StatusTile } from './ui/statusCards'
import { statusPanel, tileGrid, toneColor, type Tone } from './ui/statusTone'

const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** The standing of one list in words, for its status chip. */
export function standing(l: StarterList): { text: string; color: 'success' | 'info' | 'warning' | 'error' } {
  if (l.problem) return { text: 'Cannot be loaded here', color: 'error' }
  if (l.missing > 0) return { text: `${plural(l.missing, 'row')} to add`, color: 'info' }
  if (l.leftOut > 0) return { text: `${plural(l.leftOut, 'row')} left out`, color: 'warning' }
  return { text: 'Complete', color: 'success' }
}

/** A list's status colour: red cannot be loaded, amber rows to add or left out, green complete. */
const toneOf = (l: StarterList): Tone => (l.problem ? 'error' : l.missing > 0 || l.leftOut > 0 ? 'warning' : 'success')
const worst = (tones: Tone[]): Tone => (tones.includes('error') ? 'error' : tones.includes('warning') ? 'warning' : 'success')
const done = (l: StarterList) => !l.problem && l.missing === 0

/** Each group of lists (lists.txt) as an icon; a group not named here gets the plain list mark. */
const GROUP_ICONS: Record<string, ReactNode> = {
  'Accounts and ledger': <FiBookOpen />, 'Cash and cheques': <FiCreditCard />, 'Inventory and sales': <FiShoppingCart />, Loans: <FiBox />,
  Members: <FiUsers />, System: <FiSettings />,
}

/**
 * Starter setup (Settings > System, administrators): the system's standard lists (account statuses, ledger postings, terms, payment modes, genders,
 * civil statuses, places and the rest) that the application ships, compared with the connected database. Missing rows are added with one button and a
 * reason; rows already there are never changed, nothing is deleted, and each list added to is recorded in the audit log. Laid out like Business Day:
 * how the database stands and the one action beside it, then a card per group of lists.
 */
export default function StarterSetupPage() {
  const q = useQuery({ queryKey: ['starter-setup'], queryFn: getStarterSetup })
  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1200, mx: 'auto' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
          <Mark tone="primary" icon={<FiPackage />} size={28} />
          <ScreenTitle title="Starter setup">
            The standard lists the system works with: account statuses and ledger postings, terms and payment modes, loan classes and purposes, genders, civil statuses,
            places, notes and coins, and others. A new database has none of them, and screens such as Products, New Member and the teller window cannot work without them.
            Loading adds only the rows that are missing; rows already here are kept as they are and nothing is deleted.
          </ScreenTitle>
        </Box>
        {q.data ? <Lists s={q.data} /> : <LoadingBlock q={q} what="the standard lists" />}
      </Box>
    </Box>
  )
}

/** How many of the lists are complete, as a large figure on a card, coloured by how the database stands. */
function CountLeaf({ n, of, tone }: { n: number; of: number; tone: Tone }) {
  return (
    <Box aria-hidden sx={(t) => ({
      width: 72, flex: 'none', textAlign: 'center', overflow: 'hidden', borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: 'divider',
      bgcolor: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.06)' : LIGHT.paper,
    })}>
      <Typography variant="overline" component="p" sx={(t) => ({ py: 0.25, color: toneColor(t, tone), bgcolor: alpha(toneColor(t, tone), 0.12) })}>Lists</Typography>
      <Typography variant="h3" component="p" sx={{ pt: 0.25 }}>{n}</Typography>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ pb: 0.5, textTransform: 'uppercase', fontWeight: 600 }}>of {of}</Typography>
    </Box>
  )
}

/** The database's standing at the top: lists complete, rows missing, and why nothing can be loaded when that is so. */
function Hero({ s }: { s: StarterStatus }) {
  const problems = s.lists.filter((l) => l.problem).length
  const toAdd = s.lists.filter((l) => l.missing > 0).length
  const complete = s.lists.filter(done).length
  const allDone = s.missing === 0 && problems === 0
  const tone: Tone = problems > 0 ? 'error' : allDone ? 'success' : 'warning'
  return (
    <Box role="group" aria-label="Starter setup status"
      sx={(t) => ({
        overflow: 'hidden', borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: 'divider',
        background: statusPanel(t, tone),
        backdropFilter: 'blur(24px) saturate(180%)',
      })}>
      <Box sx={{ p: 1.5, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <CountLeaf n={complete} of={s.lists.length} tone={tone} />
        <Box sx={{ flex: 1, minWidth: 220 }}>
          <Typography variant="h4" component="p">{allDone ? 'Every standard list is complete on this database.' : `${plural(s.missing, 'row')} ${s.missing === 1 ? 'is' : 'are'} missing in ${plural(toAdd, 'list')}`}</Typography>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {allDone
              ? s.leftOut > 0 ? `Apart from ${plural(s.leftOut, 'row')} left out, shown below.` : 'Products, New Member and the teller window have every list they need.'
              : `${complete} of ${plural(s.lists.length, 'list')} complete.${problems > 0 ? ` ${plural(problems, 'list')} cannot be loaded here.` : ''} Give a reason and load the missing rows.`}
          </Typography>
        </Box>
        <Chip color={allDone ? 'success' : problems > 0 ? 'error' : 'warning'} icon={allDone ? <FiCheck /> : <FiAlertTriangle />} label={allDone ? 'Complete' : 'Rows to add'} />
      </Box>
      {!s.canLoad && s.cannotLoad && (
        <Typography role="status" sx={{ mx: 1.5, mb: 1.5, display: 'flex', gap: 0.75, alignItems: 'flex-start', color: 'warning.main' }}>
          <Box component="span" aria-hidden sx={{ display: 'inline-flex', fontSize: 15, mt: '2px' }}><FiAlertTriangle /></Box>
          {s.cannotLoad}
        </Typography>
      )}
    </Box>
  )
}

/** Beside the standing: the one action, loading every missing row together, with the reason the audit log keeps. */
function LoadPanel({ s }: { s: StarterStatus }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const toAdd = s.lists.filter((l) => l.missing > 0)
  const load = useMutation({
    mutationFn: () => loadStarterLists(reason.trim()),
    onError: notifyError,
    meta: { done: (r: unknown) => { const x = r as { added: number; loaded: string[] }; return `${plural(x.added, 'row')} added to ${plural(x.loaded.length, 'list')} and recorded in the audit log.` } },
    onSuccess: (r) => { qc.setQueryData(['starter-setup'], r.status); setReason(''); void qc.invalidateQueries() },
  })
  const nothing = s.missing === 0
  const tone: Tone = nothing ? 'success' : 'warning'
  return (
    <Box role="group" aria-label="Load the missing rows"
      sx={(t) => ({
        display: 'flex', flexDirection: 'column', gap: 1, p: 1.5, minWidth: 0,
        borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: alpha(toneColor(t, tone), 0.35),
        background: statusPanel(t, tone, 0.1, 0.02, 70),
      })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
        <Mark tone={tone} icon={nothing ? <FiCheck /> : <FiDownload />} size={28} />
        <Typography variant="h6" component="h2">{nothing ? 'Nothing to load' : 'Load the missing rows'}</Typography>
      </Box>
      {nothing
        ? <Typography color="text.secondary">Every row the application ships is here. Rows already here are never changed from this screen.</Typography>
        : (<>
          <Typography color="text.secondary">Adds {plural(s.missing, 'row')} to {plural(toAdd.length, 'list')}, all together or not at all. Nothing already here is changed or deleted.</Typography>
          <Hinted tip="Recorded in the audit log with each list added to.">
            <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: setting up the new database" fullWidth multiline minRows={2}
              disabled={!s.canLoad} slotProps={{ htmlInput: { maxLength: 300 } }} />
          </Hinted>
          <ConfirmButton variant="contained" fullWidth disabled={!s.canLoad || reason.trim().length < 3 || load.isPending} sx={{ mt: 'auto' }}
            title="Load the missing rows?" confirmLabel="Load them" startIcon={<FiDownload />}
            message={<>This adds {plural(s.missing, 'missing row')} to {plural(toAdd.length, 'standard list')} on this database, all together or not at all.
              Rows already here are not changed and nothing is deleted. Each list added to is recorded in the audit log with your reason. Added rows cannot be removed from
              this screen afterwards.</>}
            onConfirm={() => load.mutate()}>
            {load.isPending ? 'Loading…' : `Load ${plural(s.missing, 'missing row')}`}
          </ConfirmButton>
        </>)}
    </Box>
  )
}

/** One standard list as a row of its group's card: what it is, how many rows are here of those shipped, and how it stands. */
function ListTile({ l }: { l: StarterList }) {
  const st = standing(l)
  const tone = toneOf(l)
  const why = l.problem ? [l.problem] : l.leftOutWhy
  return (
    <StatusTile name={`${l.label}: ${st.text}`} tone={tone} calm={tone === 'success'} icon={tone === 'success' ? <FiCheck /> : tone === 'error' ? <FiX /> : <FiList />}
      label={l.label}
      detail={<>
        {l.here.toLocaleString()} of {l.inPackage.toLocaleString()} here · <Box component="span" sx={{ fontFamily: 'monospace' }}>{l.table}</Box>
        {l.missing > 0 && l.leftOut > 0 && <> · {plural(l.leftOut, 'row')} left out</>}
        {why.map((w) => <Typography component="span" variant="body2" key={w} sx={{ display: 'block' }}>{w}</Typography>)}
      </>}
      chip={st.text} />
  )
}

function Lists({ s }: { s: StarterStatus }) {
  const [onlyOpen, setOnlyOpen] = useState(s.missing > 0 || s.lists.some((l) => l.problem || l.leftOut > 0))
  const shown = onlyOpen ? s.lists.filter((l) => l.missing > 0 || l.leftOut > 0 || l.problem) : s.lists
  const groups = [...new Set(shown.map((l) => l.group))]

  return (
    <Stack spacing={1.5}>
      {/* The standing takes three quarters of the top row and loading the last quarter, as on Business Day; stacked on a narrow window. */}
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '3fr 1fr' }, alignItems: 'stretch' }}>
        <Hero s={s} />
        <LoadPanel s={s} />
      </Box>

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="subtitle2" component="h2">{plural(s.lists.length, 'standard list')} in {plural(new Set(s.lists.map((l) => l.group)).size, 'group')}</Typography>
        <FormControlLabel control={<Switch checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />} label="Only lists with something to do" />
      </Box>

      <Box component="section" aria-label="Standard lists">
        {shown.length === 0
          ? <Surface label="Nothing to do"><Typography color="text.secondary" sx={{ p: 2 }}>Nothing to do: every list is complete.</Typography></Surface>
          : (
            // A card per group, two side by side; stacked on a narrow window.
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, alignItems: 'start' }}>
              {groups.map((g) => {
                const all = s.lists.filter((l) => l.group === g)
                const here = shown.filter((l) => l.group === g)
                const complete = all.filter(done).length
                return (
                  <Surface key={g} label={g}>
                    <CardHead icon={GROUP_ICONS[g] ?? <FiList />} tone={worst(all.map(toneOf))} title={g} status={`${complete} of ${plural(all.length, 'list')} complete`} />
                    <Box component="ul" aria-label={g} sx={tileGrid}>
                      {here.map((l) => <ListTile key={l.table} l={l} />)}
                    </Box>
                  </Surface>
                )
              })}
            </Box>
          )}
      </Box>
    </Stack>
  )
}

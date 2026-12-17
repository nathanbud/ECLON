import { Autocomplete, Box, Button, Chip, FormControlLabel, MenuItem, Radio, RadioGroup, Stack, Switch, Tab, Tabs, TextField, Typography, alpha } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiRotateCcw, FiX } from 'react-icons/fi'
import { getAgingOptions, type AgingOptions, type AgingRequest } from '../api/receivables'
import { AboutNote, ScreenTitle } from '../appleUi'
import { openReportWindow } from '../detachedWindow'
import { LoadingBlock } from '../ui/Loading'
import { notifyError } from '../ui/notices'
import { DEFAULT_REQUEST, forgetRequest, rememberedRequest, rememberRequest } from './aging'
import { NO_REPORT_WINDOW } from './window/route'

const blankToNull = (s: string) => (s.trim() === '' ? null : s)
const numOrNull = (s: string) => (s.trim() === '' || Number.isNaN(Number(s.replace(/,/g, ''))) ? null : Number(s.replace(/,/g, '')))

/**
 * Aging of receivables (Reports > Receivables), the old system's AGING OF RECEIVABLES FILTER ({@code pics/reports.png}) rebuilt: a cut-off date, age by PAR @ n days or by
 * maturity, the setup dates, SL classes and types, number filters, up to three nested groupings, sorting and Show totals only; then a summary, the aging spread and the
 * table with a subtotal per group that can be folded, shown in a report window of its own (`window/AgingWindow`). The choices are remembered on this computer.
 */
export default function ReceivablesAging() {
  const options = useQuery({ queryKey: ['receivables-aging-options'], queryFn: getAgingOptions, staleTime: 5 * 60_000 })
  if (!options.data) return <LoadingBlock q={options} what="the aging choices" />
  return <AgingScreen options={options.data} />
}

function AgingScreen({ options }: { options: AgingOptions }) {
  const [req, setReq] = useState<AgingRequest>(() => {
    const r = rememberedRequest(options.cutOff)
    const classes = r.classes.filter((c) => options.classes.some((o) => o.code === c))
    const groupBy = r.groupBy.filter((g) => options.groupings.some((o) => o.key === g)).slice(0, 3)
    return { ...r, classes: classes.length ? classes : [12, 13], groupBy }
  })
  const [tab, setTab] = useState(0)
  const set = (patch: Partial<AgingRequest>) => setReq((r) => ({ ...r, ...patch }))
  const go = () => {
    rememberRequest(req)
    if (!openReportWindow({ kind: 'aging', request: req })) notifyError(new Error(NO_REPORT_WINDOW))
  }

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' }, gap: 1.5, mb: 1.5 }}>
        <Box>
          <ScreenTitle title="Aging of receivables">Loans and accounts receivable still owed on the cut-off date, aged and grouped the way you choose.</ScreenTitle>
        </Box>
        <BasisPicker req={req} set={set} />
      </Stack>

      <Box className="no-print" component="form" onSubmit={(e) => { e.preventDefault(); go() }}
        sx={(t) => ({ border: 1, borderColor: 'divider', borderRadius: 2, mb: 2, bgcolor: alpha(t.palette.background.paper, 0.5) })}>
        <Stack direction="row" sx={{ alignItems: 'center', borderBottom: 1, borderColor: 'divider', px: 1, gap: 1, flexWrap: 'wrap' }}>
          <Tabs value={tab} onChange={(_, v: number) => setTab(v)} sx={{ flex: 1, minWidth: 0 }} variant="scrollable" scrollButtons={false}>
            <Tab label="Basic" />
            <Tab label={`Groupings${req.groupBy.length ? ` (${req.groupBy.length})` : ''}`} />
            <Tab label="Number filters" />
            <Tab label={`Accrued interest${req.accruedInterest ? ' (on)' : ''}`} />
          </Tabs>
          <FormControlLabel control={<Switch checked={req.totalsOnly} onChange={(e) => set({ totalsOnly: e.target.checked })} />} label="Show totals only" sx={{ mr: 1 }} />
        </Stack>
        <Box sx={{ p: 2 }}>
          {tab === 0 && <BasicTab req={req} set={set} options={options} />}
          {tab === 1 && <GroupingTab req={req} set={set} options={options} />}
          {tab === 2 && <NumbersTab req={req} set={set} />}
          {tab === 3 && <AccrualTab req={req} set={set} />}
        </Box>
        <Stack direction="row" sx={{ gap: 1, px: 2, pb: 2, flexWrap: 'wrap', alignItems: 'center' }}>
          <Button type="submit" variant="contained">Run report</Button>
          <Button startIcon={<FiRotateCcw />} onClick={() => { forgetRequest(); setReq(DEFAULT_REQUEST(options.cutOff)) }}>Reset choices</Button>
          <Typography sx={{ fontSize: 12, ml: { sm: 'auto' } }} color="text.secondary">{summaryOf(req, options)}</Typography>
        </Stack>
        <Typography variant="body2" sx={{ px: 2, pb: 1.5, mt: -1 }} color="text.secondary">
          {req.basis === 'PAR'
            ? `PAR @ ${req.parDays}: ages each account by how late its oldest unpaid instalment is, and counts its whole balance at risk once it is ${req.parDays} or more days late.`
            : `Maturity @ ${req.parDays}: ages each account by the days since its maturity date, and counts it at risk once it is ${req.parDays} or more days past maturity.`}
        </Typography>
      </Box>

    </Box>
  )
}

/** The old screen's PAR @ / Maturity choice, top right: age by days late or days past maturity, and the days from which an account counts as at risk. */
function BasisPicker({ req, set }: { req: AgingRequest; set: (p: Partial<AgingRequest>) => void }) {
  return (
    <Stack className="no-print" direction="row" sx={{ alignItems: 'center', gap: 1.5, border: 1, borderColor: 'divider', borderRadius: 2, px: 1.5, py: 0.75 }}>
      <RadioGroup row value={req.basis} onChange={(e) => set({ basis: e.target.value as AgingRequest['basis'] })} aria-label="Age by">
        <FormControlLabel value="PAR" control={<Radio size="small" />} label="PAR @" />
        <FormControlLabel value="MATURITY" control={<Radio size="small" />} label="Maturity @" />
      </RadioGroup>
      <TextField label="Days" type="number" value={req.parDays} onChange={(e) => set({ parDays: Math.max(1, Math.min(3650, Number(e.target.value) || 1)) })}
        sx={{ width: 90 }} slotProps={{ htmlInput: { min: 1, max: 3650 } }} helperText={null} />
    </Stack>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }} color="text.secondary">{label}</Typography>
      {children}
    </Box>
  )
}

function DateRange({ from, to, onFrom, onTo, label }: { from: string | null; to: string | null; onFrom: (v: string | null) => void; onTo: (v: string | null) => void; label: string }) {
  return (
    <Field label={label}>
      <Stack direction="row" sx={{ gap: 1 }}>
        <TextField type="date" label="From" value={from ?? ''} onChange={(e) => onFrom(blankToNull(e.target.value))} slotProps={{ inputLabel: { shrink: true } }} fullWidth />
        <TextField type="date" label="To" value={to ?? ''} onChange={(e) => onTo(blankToNull(e.target.value))} slotProps={{ inputLabel: { shrink: true } }} fullWidth />
      </Stack>
    </Field>
  )
}

function BasicTab({ req, set, options }: { req: AgingRequest; set: (p: Partial<AgingRequest>) => void; options: AgingOptions }) {
  const typeOptions = options.classes.filter((c) => req.classes.includes(c.code)).flatMap((c) => c.types.map((t) => ({ key: `${c.code}:${t.code}`, label: t.name, group: c.name })))
  const chosenTypes = typeOptions.filter((o) => req.types.includes(o.key))
  const toggleClass = (code: number) => {
    const classes = req.classes.includes(code) ? req.classes.filter((c) => c !== code) : [...req.classes, code]
    if (classes.length === 0) return
    set({ classes, types: req.types.filter((t) => classes.includes(Number(t.split(':')[0]))) })
  }
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1.2fr)' }, gap: 2.5 }}>
      <Stack sx={{ gap: 2 }}>
        <Field label="Cut-off date">
          <TextField type="date" label="Balances as of" required value={req.cutOff} onChange={(e) => e.target.value && set({ cutOff: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 200 }} />
        </Field>
        <DateRange label="Date released" from={req.releasedFrom} to={req.releasedTo} onFrom={(v) => set({ releasedFrom: v })} onTo={(v) => set({ releasedTo: v })} />
        <DateRange label="Maturity date" from={req.maturityFrom} to={req.maturityTo} onFrom={(v) => set({ maturityFrom: v })} onTo={(v) => set({ maturityTo: v })} />
        <DateRange label="Last transaction date" from={req.lastTransFrom} to={req.lastTransTo} onFrom={(v) => set({ lastTransFrom: v })} onTo={(v) => set({ lastTransTo: v })} />
      </Stack>
      <Stack sx={{ gap: 2 }}>
        <Field label="SL class">
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            {options.classes.map((c) => {
              const on = req.classes.includes(c.code)
              return <Chip key={c.code} label={c.name} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} onClick={() => toggleClass(c.code)} aria-pressed={on} />
            })}
          </Stack>
        </Field>
        <Field label="SL type">
          <Autocomplete multiple options={typeOptions} groupBy={(o) => o.group} value={chosenTypes} getOptionLabel={(o) => o.label} isOptionEqualToValue={(a, b) => a.key === b.key}
            onChange={(_, v) => set({ types: v.map((o) => o.key) })} disableCloseOnSelect limitTags={4}
            renderInput={(p) => <TextField {...p} label={chosenTypes.length ? 'Types' : 'All types'} placeholder={chosenTypes.length ? '' : 'Leave empty for every type'} />} />
          <Typography variant="body2" sx={{ mt: 0.75 }} color="text.secondary">Leave empty to take every type of the chosen classes.</Typography>
        </Field>
      </Stack>
    </Box>
  )
}

function GroupingTab({ req, set, options }: { req: AgingRequest; set: (p: Partial<AgingRequest>) => void; options: AgingOptions }) {
  const label = (k: string) => options.groupings.find((g) => g.key === k)?.label ?? k
  const full = req.groupBy.length >= 3
  return (
    <Stack sx={{ gap: 2 }}>
      <Field label="Group by (in this order, up to three)">
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', minHeight: 32 }}>
          {req.groupBy.length === 0 && <Typography color="text.secondary">No grouping: one line per account. Choose below.</Typography>}
          {req.groupBy.map((g, i) => (
            <Chip key={g} color="primary" label={`${i + 1} · ${label(g)}`} onDelete={() => set({ groupBy: req.groupBy.filter((x) => x !== g) })} deleteIcon={<FiX aria-label={`Remove ${label(g)}`} />} />
          ))}
        </Stack>
      </Field>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {options.groupings.filter((g) => !req.groupBy.includes(g.key)).map((g) => (
          <Chip key={g.key} label={g.label} variant="outlined" disabled={full} onClick={() => set({ groupBy: [...req.groupBy, g.key] })} />
        ))}
      </Box>
      {full && <Typography variant="body2" color="text.secondary">Three groupings chosen; remove one to choose another.</Typography>}
      <Field label="Sort the accounts by">
        <TextField select value={req.sort} onChange={(e) => set({ sort: e.target.value })} sx={{ width: 280 }}>
          {options.sorts.map((s) => (
            <MenuItem key={s.key} value={s.key} disabled={ACCRUAL_SORTS.includes(s.key) && !req.accruedInterest}>
              {s.label}{ACCRUAL_SORTS.includes(s.key) && !req.accruedInterest ? ' (turn on accrued interest)' : ''}
            </MenuItem>
          ))}
        </TextField>
      </Field>
    </Stack>
  )
}

function NumbersTab({ req, set }: { req: AgingRequest; set: (p: Partial<AgingRequest>) => void }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2.5, maxWidth: 720 }}>
      <Field label="Outstanding balance">
        <Stack direction="row" sx={{ gap: 1 }}>
          <TextField label="At least" value={req.minBalance ?? ''} onChange={(e) => set({ minBalance: numOrNull(e.target.value) })} fullWidth slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
          <TextField label="At most" value={req.maxBalance ?? ''} onChange={(e) => set({ maxBalance: numOrNull(e.target.value) })} fullWidth slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
        </Stack>
      </Field>
      <Field label={req.basis === 'PAR' ? 'Days late' : 'Days past maturity'}>
        <Stack direction="row" sx={{ gap: 1 }}>
          <TextField label="At least" value={req.minDays ?? ''} onChange={(e) => set({ minDays: numOrNull(e.target.value) })} fullWidth slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
          <TextField label="At most" value={req.maxDays ?? ''} onChange={(e) => set({ maxDays: numOrNull(e.target.value) })} fullWidth slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
        </Stack>
      </Field>
    </Box>
  )
}

/** Sorts that read the Accrued Interest tab's figures. */
const ACCRUAL_SORTS = ['interest', 'totaldue']

/**
 * The old screen's Accrued Interest tab: whether to work out, per account, the interest owed on the cut-off date (as the interest and penalty worksheet does) and the
 * penalty, and whether to list only the accounts that owe some.
 */
function AccrualTab({ req, set }: { req: AgingRequest; set: (p: Partial<AgingRequest>) => void }) {
  const on = req.accruedInterest
  return (
    <Stack sx={{ gap: 1.5, maxWidth: 760 }}>
      <FormControlLabel control={<Switch checked={on} onChange={(e) => set(e.target.checked ? { accruedInterest: true } : { accruedInterest: false, penalty: false, owingOnly: false, sort: ACCRUAL_SORTS.includes(req.sort) ? 'name' : req.sort })} />}
        label="Work out accrued interest" />
      <AboutNote sx={{ mt: -1, ml: 6 }}>
        Interest owed on the cut-off date, worked out as on the loan&apos;s interest and penalty worksheet: the yearly rate on the principal balance for each day (365-day year), less
        interest paid. Interest taken in advance at release counts as paid; a payment ahead shows as paid ahead. Adds a few seconds.
      </AboutNote>
      <FormControlLabel disabled={!on} control={<Switch checked={req.penalty} onChange={(e) => set({ penalty: e.target.checked })} />} label="Include penalty (estimate)" />
      <Typography variant="body2" sx={{ mt: -1, ml: 6 }} color="text.secondary">
        The yearly penalty rate on the late principal, less penalty paid or waived. Not yet confirmed against the old system, so treat it as an estimate.
      </Typography>
      <FormControlLabel disabled={!on} control={<Switch checked={req.owingOnly} onChange={(e) => set({ owingOnly: e.target.checked })} />} label="Only accounts that owe interest or penalty" />
    </Stack>
  )
}

/** One line under the form that says what will run. */
function summaryOf(r: AgingRequest, o: AgingOptions): string {
  const classes = o.classes.filter((c) => r.classes.includes(c.code)).map((c) => c.name).join(', ')
  const groups = r.groupBy.map((g) => o.groupings.find((x) => x.key === g)?.label ?? g).join(' › ')
  return `${classes}${r.types.length ? ` (${r.types.length} type${r.types.length > 1 ? 's' : ''})` : ''} · ${r.basis === 'PAR' ? 'PAR' : 'Maturity'} @ ${r.parDays} · as of ${r.cutOff}${groups ? ` · by ${groups}` : ''}${r.accruedInterest ? ` · with accrued interest${r.penalty ? ' and penalty' : ''}` : ''}`
}

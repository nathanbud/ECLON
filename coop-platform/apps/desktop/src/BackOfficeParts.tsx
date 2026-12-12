import { alpha, Box, Button, useTheme, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TableSortLabel, TextField, Tooltip, Typography } from '@mui/material'
import { Alert } from './ui/Alert'
import { useState, type MutableRefObject, type ReactNode } from 'react'
import { FiArrowDown, FiArrowUp, FiCheck, FiAlertTriangle, FiSearch, FiX } from 'react-icons/fi'
import type { BackOfficeType } from './api'
import { DEFAULT_SORT, describeSort, filterEntries, filtersSet, NO_FILTER, nextSort, SORT_KEYS, sortEntries, yearsOf, type EntryFilter, type Sort, type SortKey } from './backOfficeSort'
import { EntryStepStatus } from './EntryStepStatus'
import { InfoTip } from './appleUi'
import { fmtDate } from './profile/format'
import { SURFACE_RADIUS } from './theme'
import { money } from './ui/format'
import { labelOf } from './ui/labels'

/** The pieces both Back Office windows (General Journal Transactions and Disbursement Transactions) are made of, after the old system's windows. */

/** An entry as a Back Office list shows it, whichever its type: a journal, a memo or a voucher. */
export interface Entry {
  id: number; reference: string; date: string; description: string; status: string; createdBy: string; approvedBy: string | null; postedBy: string | null
  total: number; reversal: boolean; documentNo: string | null
}

/** The Trans. type list: every type of the old system with its code and how much the old data used it; the ones not made here are greyed but can be chosen to see why. */
export function TypePicker({ types, value, onChange, extras = [], fullWidth }: {
  types: BackOfficeType[]; value: string; onChange: (v: string) => void; fullWidth?: boolean
  /** Choices after the old system's types, below a line (the journal window's Loan Adjustment and Penalty Waiver). */
  extras?: { value: string; label: string; note: string }[]
}) {
  const name = (v: string) => extras.find((x) => x.value === v)?.label ?? types.find((t) => String(t.id) === v)?.name ?? ''
  return (
    <TextField select size="small" label="Transaction type" value={value} onChange={(e) => onChange(e.target.value)} sx={{ width: fullWidth ? '100%' : 260 }}
      slotProps={{ select: { renderValue: (v) => name(String(v)), MenuProps: { slotProps: { paper: { sx: { maxHeight: 440 } } } } } }}>
      {types.map((t) => {
        const here = !!t.entry
        return (
          <MenuItem key={t.id} value={String(t.id)} sx={{ display: 'block', py: 0.5 }}>
            <Typography sx={{ fontWeight: here ? 600 : 400 }} color={here ? 'text.primary' : 'text.secondary'}>{t.name}</Typography>
            <Typography variant="caption" color="text.secondary">
              {[t.code, t.entries > 0 ? `${t.entries.toLocaleString('en-US')} in the old data` : 'never used', here ? null : t.madeElsewhere ? 'made elsewhere' : 'not available yet'].filter(Boolean).join(' · ')}
            </Typography>
          </MenuItem>
        )
      })}
      {extras.length > 0 && <Divider />}
      {extras.map((x) => (
        <MenuItem key={x.value} value={x.value} sx={{ display: 'block', py: 0.5 }}>
          <Typography variant="subtitle2" component="p">{x.label}</Typography>
          <Typography variant="caption" color="text.secondary">{x.note}</Typography>
        </MenuItem>
      ))}
    </TextField>
  )
}

/** A type of the old system that this window does not make: what it is, how much it was used, and where it is made if somewhere else. */
export function NotMadeHere({ type, otherwise }: { type: BackOfficeType; otherwise: string }) {
  return (
    <Panel>
      <Typography variant="h6" component="h2" sx={{ mb: 0.5 }}>{type.name} <Typography component="span" color="text.secondary">({type.code || `type ${type.id}`})</Typography></Typography>
      <Typography sx={{ mb: 1.5 }} color="text.secondary">
        {type.entries > 0
          ? `The old system has ${type.entries.toLocaleString('en-US')} of these, the last dated ${fmtDate(type.lastUsed ?? '') ?? type.lastUsed}.`
          : 'The old system never used this type.'}
      </Typography>
      <Alert severity="info">
        {type.madeElsewhere ?? `This application does not make this type of entry yet, so it can only be seen here. ${otherwise}`}
      </Alert>
    </Panel>
  )
}

/**
 * The title bar's Back Office menu reaching the window on screen: whether its search is open and whether it has one, whether a new entry is being
 * made (so Save can run), and the window's Previous / Next.
 */
export interface FindControl {
  finding: boolean; setFinding: (open: boolean) => void; setCanFind: (can: boolean) => void
  setCanSave: (can: boolean) => void; step: MutableRefObject<((d: -1 | 1) => void) | null>
  /** New entry (Ctrl+N): the window's blank form, or null where it cannot make one. */
  fresh: MutableRefObject<(() => void) | null>
}

/** Puts the cursor in the first field a person types in, once the blank form is on screen. */
export function focusForm(id: string) {
  window.setTimeout(() => (document.querySelector(`#${id} input:not([readonly]):not([type="hidden"]), #${id} [role="combobox"]`) as HTMLElement | null)?.focus(), 0)
}

/** The entry's commands (Find, New, Previous, Next…), in a row; it sits in the section header of the window. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <Stack direction="row" spacing={0.5} role="toolbar" aria-label="Entry" sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>{children}</Stack>
}

/** A square of the accent behind an icon: solid for the page, soft for a section. */
export function IconTile({ icon, solid = false, size = 36 }: { icon: ReactNode; solid?: boolean; size?: number }) {
  return (
    <Box aria-hidden sx={(t) => ({
      flex: '0 0 auto', width: size, height: size, borderRadius: `${SURFACE_RADIUS}px`, display: 'grid', placeItems: 'center', fontSize: size * 0.5,
      bgcolor: solid ? t.palette.primary.main : alpha(t.palette.primary.main, 0.12), color: solid ? t.palette.primary.contrastText : t.palette.primary.main,
    })}>{icon}</Box>
  )
}

/** A section's heading strip: its icon, title and one line of what it is for, with its commands at the right. In the Minimal look: the title, what it is for behind an ⓘ, and the commands. */
export function SectionHeader({ icon, title, subtitle, action, id }: { icon: ReactNode; title: string; subtitle?: string; action?: ReactNode; id?: string }) {
  const minimal = useTheme().look !== 'classic' // Minimal and Modern both use plain headings
  if (minimal) return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.5, minHeight: 32 }}>
      <Box sx={{ flex: '1 1 220px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.25 }}>
        <Typography id={id} variant="h6" component="h2">{title}</Typography>
        {subtitle && <InfoTip label={`About ${title}`}>{subtitle}</InfoTip>}
      </Box>
      {action}
    </Box>
  )
  return (
    <Box sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', p: 1.5, mb: 2, borderRadius: `${SURFACE_RADIUS}px`, bgcolor: alpha(t.palette.primary.main, 0.06) })}>
      <IconTile icon={icon} />
      <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
        <Typography id={id} variant="h6" component="h2">{title}</Typography>
        {subtitle && <Typography variant="body2" color="text.secondary">{subtitle}</Typography>}
      </Box>
      {action}
    </Box>
  )
}

export function ToolButton({ icon, label, hint, ...rest }: { icon: ReactNode; label: string; hint?: string; onClick?: () => void; disabled?: boolean; form?: string; type?: 'submit' }) {
  const b = <Button size="small" startIcon={icon} {...rest}>{label}</Button>
  return hint ? <Tooltip title={hint}><span>{b}</span></Tooltip> : b
}

/** A part of the window: a solid surface on the window's glass card (glass is never stacked on glass). */
export function Panel({ children, sx }: { children: ReactNode; sx?: object }) {
  return <Box sx={(t) => ({ bgcolor: 'background.paper', border: `1px solid ${t.palette.divider}`, borderRadius: `${SURFACE_RADIUS}px`, p: 1.75, ...sx })}>{children}</Box>
}

export function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 110 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="subtitle2" component="p">{value}</Typography>
    </Box>
  )
}

const COLUMNS: { key: SortKey; label: string; right?: boolean }[] = [
  { key: 'reference', label: 'Control No.' }, { key: 'date', label: 'Date' }, { key: 'description', label: 'Description' },
  { key: 'total', label: 'Amount', right: true }, { key: 'status', label: 'Status' }, { key: 'createdBy', label: 'Made by' },
]

/** The entries as a table; with {@code onSort} each heading sorts by its column (pressed again, the other way). */
export function EntryList({ entries, loading, error, onOpen, empty = 'No entries of this type yet.', sort, onSort }: {
  entries: Entry[]; loading: boolean; error: Error | null; onOpen: (id: number) => void; empty?: string; sort?: Sort; onSort?: (key: SortKey) => void
}) {
  if (error) return <Alert severity="error">{error.message}</Alert>
  if (loading) return <Typography color="text.secondary">Loading…</Typography>
  if (entries.length === 0) return <Alert severity="info">{empty}</Alert>
  return (
    <Table size="small" aria-label="Entries">
      <TableHead>
        <TableRow>
          {COLUMNS.map((c) => (
            <TableCell key={c.key} align={c.right ? 'right' : 'left'} sortDirection={sort?.key === c.key ? sort.dir : false}>
              {onSort
                ? <TableSortLabel active={sort?.key === c.key} direction={sort?.key === c.key ? sort.dir : SORT_KEYS.find((k) => k.key === c.key)?.first} onClick={() => onSort(c.key)}>{c.label}</TableSortLabel>
                : c.label}
            </TableCell>
          ))}
        </TableRow>
      </TableHead>
      <TableBody>
        {entries.map((e) => (
          <TableRow key={e.id} hover tabIndex={0} aria-label={`Open ${e.reference}`} onClick={() => onOpen(e.id)}
            onKeyDown={(k) => { if (k.key === 'Enter') { k.preventDefault(); onOpen(e.id) } }} sx={{ cursor: 'pointer' }}>
            <TableCell>{e.reference}{e.reversal ? ' (reversal)' : ''}</TableCell>
            <TableCell>{fmtDate(e.date)}</TableCell>
            <TableCell>{e.description}</TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(e.total)}</TableCell>
            <TableCell><EntryStepStatus status={e.status} /></TableCell>
            <TableCell>{e.createdBy}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/**
 * Find, after the old Transaction Filter window (pics/design/find.png): the type, year, control or reference number, a date range, the explanation and the
 * status, set in a panel; the entries that pass show under it as they are typed, in the order chosen, and open with a click or Enter. Enter in a filter opens
 * the entry when only one is left. (The old window's department is not kept on these entries, so it is not offered.)
 */
export function FindDialog({ entries, loading, error, typeLabel, onClose, onOpen, types, type, onType }: {
  entries: Entry[]; loading: boolean; error: Error | null; typeLabel: string; onClose: () => void; onOpen: (id: number) => void
  /** The types this window makes, to search another one without leaving the pop-up. */
  types?: { value: string; label: string }[]; type?: string; onType?: (value: string) => void
}) {
  const [f, setF] = useState<EntryFilter>(NO_FILTER)
  const set = (patch: Partial<EntryFilter>) => setF((x) => ({ ...x, ...patch }))
  // the order lasts while the pop-up is open; it opens on the date, newest first
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT)
  const found = sortEntries(filterEntries(entries, f), sort)
  const years = yearsOf(entries)
  const used = filtersSet(f)
  const badRange = !!f.from && !!f.to && f.from > f.to
  const onlyOne = (k: { key: string; preventDefault: () => void }) => { if (k.key === 'Enter' && found.length === 1) { k.preventDefault(); onOpen(found[0].id) } }
  const field = { size: 'small' as const, fullWidth: true, onKeyDown: onlyOne }
  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth aria-labelledby="find-title">
      <DialogTitle id="find-title" component="div" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1 }}>
        <IconTile icon={<FiSearch />} size={32} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" component="h2">Find a {typeLabel.toLowerCase()}</Typography>
        </Box>
        <IconButton aria-label="Close Find" onClick={onClose}><FiX /></IconButton>
      </DialogTitle>
      <DialogContent>
        <Box component="section" aria-label="Filters" sx={(t) => ({ p: 1.5, mb: 2, borderRadius: `${SURFACE_RADIUS}px`, bgcolor: alpha(t.palette.primary.main, 0.05), border: `1px solid ${t.palette.divider}` })}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '2fr 1fr 1.4fr 1.2fr' }, gap: 1.5 }}>
            {types && types.length > 1 && onType
              ? <TextField select {...field} label="Transaction type" value={type ?? ''} onChange={(e) => onType(e.target.value)}>
                  {types.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
                </TextField>
              : <TextField {...field} label="Transaction type" value={typeLabel} slotProps={{ input: { readOnly: true } }} />}
            <TextField select {...field} label="Year" value={f.year} onChange={(e) => set({ year: e.target.value })}>
              <MenuItem value="">Any year</MenuItem>
              {years.map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
            </TextField>
            <TextField {...field} autoFocus label="Control or reference no." value={f.number} onChange={(e) => set({ number: e.target.value })} />
            <TextField select {...field} label="Status" value={f.status} onChange={(e) => set({ status: e.target.value })}>
              <MenuItem value="">Any status</MenuItem>
              {['DRAFT', 'FOR_REVIEW', 'APPROVED', 'POSTED', 'CANCELLED'].map((st) => <MenuItem key={st} value={st}>{labelOf(st)}</MenuItem>)}
            </TextField>
            <TextField {...field} type="date" label="From" value={f.from} onChange={(e) => set({ from: e.target.value })} slotProps={{ inputLabel: { shrink: true } }}
              error={badRange} helperText={badRange ? 'After To' : undefined} />
            <TextField {...field} type="date" label="To" value={f.to} onChange={(e) => set({ to: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
            <Box sx={{ gridColumn: { xs: 'auto', sm: '1 / -1', md: '3 / -1' } }}>
              <TextField {...field} label="Explanation contains" value={f.explanation} onChange={(e) => set({ explanation: e.target.value })} />
            </Box>
          </Box>
        </Box>
        <Stack direction="row" spacing={1} sx={{ mb: 1, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
          <Typography variant="body2" sx={{ flex: 1, minWidth: 220 }} color="text.secondary" aria-live="polite">
            {found.length} of {entries.length} · {describeSort(sort)}
          </Typography>
          <TextField select size="small" label="Sort by" value={sort.key} sx={{ width: 170 }}
            onChange={(e) => { const key = e.target.value as SortKey; setSort({ key, dir: SORT_KEYS.find((k) => k.key === key)?.first ?? 'asc' }) }}>
            {SORT_KEYS.map((k) => <MenuItem key={k.key} value={k.key}>{k.label}</MenuItem>)}
          </TextField>
          <Tooltip title="Reverse the order">
            <IconButton aria-label={`Order: ${describeSort(sort)}. Reverse it`} onClick={() => setSort((x) => nextSort(x, x.key))}>
              {sort.dir === 'asc' ? <FiArrowUp /> : <FiArrowDown />}
            </IconButton>
          </Tooltip>
        </Stack>
        <Box sx={{ maxHeight: 340, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px` }}>
          <EntryList entries={found} loading={loading} error={error} onOpen={onOpen} sort={sort} onSort={(key) => setSort((x) => nextSort(x, key))}
            empty={entries.length === 0 ? 'No entries of this type yet.' : 'Nothing matches these filters. Clear one or all of them.'} />
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button disabled={used === 0} onClick={() => setF(NO_FILTER)} sx={{ mr: 'auto' }}>{used === 0 ? 'Clear filters' : `Clear filters (${used})`}</Button>
        <Button variant="contained" onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  )
}

/** The totals bar under the entries: total debit, total credit, and the difference, green with a check when they balance. */
export function Totals({ debit, credit }: { debit: number; credit: number }) {
  const difference = Math.round((debit - credit) * 100) / 100
  const even = difference === 0
  const figure = (label: string, value: number, color?: string) => (
    <Box sx={{ minWidth: 130, px: 2 }}>
      <Typography variant="body2" color={color ?? 'text.secondary'}>{label}</Typography>
      <Typography variant="h6" component="p" color={color} sx={{ fontVariantNumeric: 'tabular-nums' }}>{money(value)}</Typography>
    </Box>
  )
  return (
    <Stack direction="row" aria-label="Totals" divider={<Divider orientation="vertical" flexItem />}
      sx={(t) => ({ justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', rowGap: 1, py: 1.5, px: 1, bgcolor: alpha(t.palette.primary.main, 0.05), borderTop: `1px solid ${t.palette.divider}` })}>
      {figure('Total debit', debit)}
      {figure('Total credit', credit)}
      <Box sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 1.5, pr: 1, borderRadius: `${SURFACE_RADIUS}px`, bgcolor: alpha(even ? t.palette.success.main : t.palette.error.main, 0.08) })}>
        {figure('Difference', Math.abs(difference), even ? 'success.main' : 'error.main')}
        <Box aria-hidden sx={(t) => ({ width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center', color: t.palette.common.white, bgcolor: even ? 'success.main' : 'error.main' })}>
          {even ? <FiCheck /> : <FiAlertTriangle />}
        </Box>
      </Box>
    </Stack>
  )
}

/** Asks before an entry being made is thrown away. */
export function DiscardDialog({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  return (
    <Dialog open onClose={onKeep} maxWidth="xs" fullWidth>
      <DialogTitle>Discard the entry?</DialogTitle>
      <DialogContent><Typography>The entry you are making has not been saved. Discarding it loses what you typed.</Typography></DialogContent>
      <DialogActions>
        <Button onClick={onKeep}>Keep editing</Button>
        <Button color="warning" variant="contained" onClick={onDiscard}>Discard</Button>
      </DialogActions>
    </Dialog>
  )
}

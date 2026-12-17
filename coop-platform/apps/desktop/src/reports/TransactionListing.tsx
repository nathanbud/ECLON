import { Autocomplete, Box, Button, Chip, FormControlLabel, MenuItem, Stack, Switch, Tab, Tabs, TextField, Typography, alpha } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { FiExternalLink, FiX } from 'react-icons/fi'
import { getListingOptions, type ListingCode, type ListingOptions } from '../api/transactionListing'
import { openListingWindow } from '../detachedWindow'
import { LoadingBlock } from '../ui/Loading'
import { notifyError } from '../ui/notices'
import { ScreenTitle } from '../appleUi'
import { isListKey } from '../ui/listKey'
import type { ListingForm as Form } from './listing'

const MAX_GROUPS = 3
/** The choices being edited; the grouping names are added when the report runs. */
type Edit = Omit<Form, 'groupLabels'>

/**
 * Transaction listing (Reports > Transactions), the old system's TRANSACTION LISTING FILTER ({@code pics/transaction.png}) rebuilt: a period, report title, amount
 * filter, explanation, transaction types, GL accounts and posting tags, up to three nested groupings and Show totals only. Run report opens the result in a window
 * of its own at once (`ListingWindow`), one window per run, so several can be compared side by side.
 */
export default function TransactionListing() {
  const options = useQuery({ queryKey: ['transaction-listing-options'], queryFn: getListingOptions, staleTime: 5 * 60_000 })
  if (!options.data) return <LoadingBlock q={options} what="the transaction listing choices" />
  return <ListingScreen options={options.data} />
}

function ListingScreen({ options }: { options: ListingOptions }) {
  const [form, setForm] = useState<Edit>({
    from: options.from, to: options.to, types: [], accounts: [], tags: [1], amountOp: '<>', amount: 0, explanation: null, encodedBy: [], approvedBy: [], postedBy: [],
    title: 'Transactions listing', showExplanation: false, groupBy: ['type'], totalsOnly: false,
  })
  const [tab, setTab] = useState(0)
  const set = (patch: Partial<Edit>) => setForm((f) => ({ ...f, ...patch }))
  const go = () => {
    const groupLabels = form.groupBy.map((g) => options.groupings.find((x) => x.key === g)?.label ?? g)
    if (!openListingWindow({ ...form, groupLabels })) notifyError(new Error('The report window could not be opened. Allow pop-ups for this app and press Run report again; nothing was run.'))
  }

  return (
    <Box>
      <ScreenTitle title="Transaction listing">The ledger lines of a period, filtered and grouped the way you choose, with a total for each group.</ScreenTitle>
      <Box className="no-print" component="form" onSubmit={(e) => { e.preventDefault(); go() }}
        sx={(t) => ({ border: 1, borderColor: 'divider', borderRadius: 2, my: 2, bgcolor: alpha(t.palette.background.paper, 0.5) })}>
        <Stack direction="row" sx={{ alignItems: 'center', borderBottom: 1, borderColor: 'divider', px: 1, gap: 1, flexWrap: 'wrap' }}>
          <Tabs value={tab} onChange={(_, v: number) => setTab(v)} sx={{ flex: 1, minWidth: 0 }} variant="scrollable" scrollButtons={false}>
            <Tab label="General" />
            <Tab label={`Groupings${form.groupBy.length ? ` (${form.groupBy.length})` : ''}`} />
            <Tab label={`User${users(form) ? ` (${users(form)})` : ''}`} />
          </Tabs>
          <FormControlLabel control={<Switch checked={form.totalsOnly} onChange={(e) => set({ totalsOnly: e.target.checked })} />} label="Show totals only" sx={{ mr: 1 }} />
        </Stack>
        <Box sx={{ p: 2 }}>
          {tab === 0 && <GeneralTab form={form} set={set} options={options} />}
          {tab === 1 && <GroupingTab form={form} set={set} options={options} />}
          {tab === 2 && <UserTab form={form} set={set} options={options} />}
        </Box>
        <Stack direction="row" sx={{ gap: 1, px: 2, pb: 2, alignItems: 'center' }}>
          <Button type="submit" variant="contained" endIcon={<FiExternalLink />}>Run report</Button>
        </Stack>
      </Box>
    </Box>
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

/** A multiple choice of codes, "all" when empty; F2 opens the list, as in the account boxes. */
function Codes({ label, all, options, value, onChange, sep = ' ' }: {
  label: string; all: string; options: ListingCode[]; value: string[]; onChange: (v: string[]) => void; sep?: string
}) {
  const [open, setOpen] = useState(false)
  const chosen = options.filter((o) => value.includes(o.code))
  return (
    <Autocomplete multiple options={options} value={chosen} getOptionLabel={(o) => `${o.code}${sep}${o.name}`} isOptionEqualToValue={(a, b) => a.code === b.code}
      onChange={(_, v) => onChange(v.map((o) => o.code))} disableCloseOnSelect limitTags={4} open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}
      renderInput={(p) => <TextField {...p} label={label} placeholder={chosen.length ? '' : all}
        onKeyDown={(e) => { if (isListKey(e)) { e.preventDefault(); setOpen(true) } }} />} />
  )
}

const users = (f: Edit) => f.encodedBy.length + f.approvedBy.length + f.postedBy.length

/** The old screen's User tab: who encoded, who approved and who posted, each any number of users ("42 >> Focasan, Tyerry P."); empty means anyone. */
function UserTab({ form, set, options }: { form: Edit; set: (p: Partial<Edit>) => void; options: ListingOptions }) {
  const rows: [string, 'encodedBy' | 'approvedBy' | 'postedBy'][] = [['Encoded by', 'encodedBy'], ['Approved by', 'approvedBy'], ['Posted by', 'postedBy']]
  return (
    <Stack sx={{ gap: 2, maxWidth: 860 }}>
      {rows.map(([label, key]) => (
        <Field key={key} label={label}>
          <Codes label="Users" all="Anyone · F2 for the list" sep=" >> " options={options.users} value={form[key].map(String)} onChange={(v) => set({ [key]: v.map(Number) })} />
        </Field>
      ))}
    </Stack>
  )
}

function GeneralTab({ form, set, options }: { form: Edit; set: (p: Partial<Edit>) => void; options: ListingOptions }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1.4fr)' }, gap: 2.5 }}>
      <Box sx={{ gridColumn: '1 / -1' }}>
        <Field label="Report title">
          <TextField label="Title" value={form.title} onChange={(e) => set({ title: e.target.value })} fullWidth />
        </Field>
      </Box>
      <Stack sx={{ gap: 2 }}>
        <Field label="Cut-off dates">
          <Stack direction="row" sx={{ gap: 1 }}>
            <TextField type="date" label="From" required value={form.from} onChange={(e) => e.target.value && set({ from: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} fullWidth />
            <TextField type="date" label="To" required value={form.to} onChange={(e) => e.target.value && set({ to: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} fullWidth />
          </Stack>
        </Field>
        <Field label="Amount filter">
          <Stack direction="row" sx={{ gap: 1 }}>
            <TextField select label="Amount" value={form.amountOp ?? ''} onChange={(e) => set({ amountOp: e.target.value || null })} sx={{ width: 130 }}>
              <MenuItem value="">Any</MenuItem>
              {options.operators.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
            </TextField>
            <TextField label="Compared with" disabled={!form.amountOp} value={form.amount ?? ''} fullWidth slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              onChange={(e) => { const v = e.target.value.replace(/,/g, '').trim(); set({ amount: v === '' || Number.isNaN(Number(v)) ? null : Number(v) }) }} />
          </Stack>
        </Field>
        <Field label="Explanation">
          <FormControlLabel control={<Switch checked={form.showExplanation} onChange={(e) => set({ showExplanation: e.target.checked })} />} label="Include explanation" />
          <TextField label="Explanation contains" value={form.explanation ?? ''} onChange={(e) => set({ explanation: e.target.value || null })} fullWidth sx={{ mt: 1 }} />
        </Field>
      </Stack>
      <Stack sx={{ gap: 2 }}>
        <Field label="Transaction type">
          <Codes label="Types" all="All types" options={options.types} value={form.types.map(String)} onChange={(v) => set({ types: v.map(Number) })} />
        </Field>
        <Field label="GL account code">
          <Codes label="Accounts" all="All accounts" options={options.accounts} value={form.accounts} onChange={(v) => set({ accounts: v })} />
        </Field>
        <Field label="Posting tag">
          <Autocomplete multiple options={options.tags} value={options.tags.filter((o) => form.tags.includes(Number(o.code)))} getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.code === b.code} onChange={(_, v) => set({ tags: v.map((o) => Number(o.code)) })} disableCloseOnSelect
            renderInput={(p) => <TextField {...p} label="Tags" placeholder={form.tags.length ? '' : 'All tags'} />} />
        </Field>
      </Stack>
    </Box>
  )
}

function GroupingTab({ form, set, options }: { form: Edit; set: (p: Partial<Edit>) => void; options: ListingOptions }) {
  const label = (k: string) => options.groupings.find((g) => g.key === k)?.label ?? k
  const full = form.groupBy.length >= MAX_GROUPS
  return (
    <Stack sx={{ gap: 2 }}>
      <Field label="Group by (in this order, up to three)">
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', minHeight: 32 }}>
          {form.groupBy.length === 0 && <Typography color="text.secondary">No grouping: one list of lines. Choose below.</Typography>}
          {form.groupBy.map((g, i) => (
            <Chip key={g} color="primary" label={`${i + 1} · ${label(g)}`} onDelete={() => set({ groupBy: form.groupBy.filter((x) => x !== g) })} deleteIcon={<FiX aria-label={`Remove ${label(g)}`} />} />
          ))}
        </Stack>
      </Field>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {options.groupings.filter((g) => !form.groupBy.includes(g.key)).map((g) => (
          <Chip key={g.key} label={g.label} variant="outlined" disabled={full} onClick={() => set({ groupBy: [...form.groupBy, g.key] })} />
        ))}
      </Box>
      {full && <Typography variant="body2" color="text.secondary">Three groupings chosen; remove one to choose another.</Typography>}
    </Stack>
  )
}

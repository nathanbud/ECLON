import { Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { acceptCdaSuggestions, getCdaAccounts, getCdaMapping, setCdaCode, type CdaAccount, type CdaMapping, type CdaRow } from './api'
import { InfoTip, ScreenTitle } from './appleUi'
import { appBackground, glass } from './glass'
import { useMe } from './session'
import { Alert } from './ui/Alert'
import { BranchSelect } from './ui/BranchSelect'
import { DataGrid } from './ui/DataGrid'
import type { GridColumn } from './ui/gridRules'
import { ConfirmButton } from './ui/dialogs'
import { cdaFits } from './ui/cda'
import { LoadingBlock } from './ui/Loading'
import { notify, notifyError } from './ui/notices'

const TYPES: Record<number, string> = { 1: 'Asset', 2: 'Liability', 3: 'Equity', 4: 'Revenue', 5: 'Expense', 6: 'Other item' }

type Show = 'all' | 'without' | 'with' | 'notFitting' | 'typeDiffers'

/** A posting account in use: what the counts and the list are about (headings are shown too, so a code can be given to a whole heading). */
const posting = (r: CdaRow) => !r.heading && !r.disabled && r.type >= 1 && r.type <= 6

const matches = (r: CdaRow, show: Show) => {
  switch (show) {
    case 'without': return posting(r) && r.effectiveCode == null
    case 'with': return posting(r) && r.effectiveCode != null && r.fits
    case 'notFitting': return posting(r) && r.effectiveCode != null && !r.fits
    case 'typeDiffers': return posting(r) && r.typeDiffers
    default: return true
  }
}

/**
 * Accounting > CDA codes: the CDA Revised Standard Chart of Accounts for Cooperatives (MC 2022-24) beside this cooperative's chart. Each account keeps its own
 * number and is given the CDA code it is reported under, on itself or on a heading above it; the statements' CDA layout adds up the accounts by these codes.
 * Accountants and administrators give and change codes (a reason to change or remove one); auditors and bookkeepers read.
 */
export default function CdaCodesPage() {
  const me = useMe()
  const qc = useQueryClient()
  const canEdit = me.admin || me.roles.some((r) => r.replace('ROLE_', '') === 'ACCOUNTANT')
  const [branchCode, setBranchCode] = useState(me.branchCode ?? 1)
  const [show, setShow] = useState<Show>('without')
  const [open, setOpen] = useState<CdaRow | null>(null)
  const mapping = useQuery({ queryKey: ['cda-mapping', branchCode], queryFn: () => getCdaMapping(branchCode), enabled: branchCode > 0, retry: false })
  const list = useQuery({ queryKey: ['cda-accounts'], queryFn: getCdaAccounts, staleTime: Infinity, retry: false })
  const m = mapping.data
  const rows = useMemo(() => (m ? m.accounts.filter((r) => matches(r, show)) : []), [m, show])
  const acceptable = useMemo(() => rows.filter((r) => posting(r) && r.effectiveCode == null && r.suggestedCode != null), [rows])
  const saved = (next: CdaMapping) => qc.setQueryData(['cda-mapping', branchCode], next)

  const accept = useMutation({
    mutationFn: () => acceptCdaSuggestions(branchCode, acceptable.map((r) => r.code)),
    onSuccess: (r) => { saved(r.mapping); notify(`${r.accepted} ${r.accepted === 1 ? 'account was' : 'accounts were'} given the suggested CDA code.`) },
    onError: (e) => notifyError((e as Error).message),
  })

  const columns = useMemo<GridColumn<CdaRow>[]>(() => [
    { key: 'code', label: 'Account', value: (r) => r.code, width: 110, render: (r) => <Box component="span" sx={{ fontWeight: r.heading ? 600 : undefined, fontVariantNumeric: 'tabular-nums' }}>{r.code}</Box> },
    { key: 'name', label: 'Name', value: (r) => r.name, width: 260, render: (r) => <Box component="span" sx={{ fontWeight: r.heading ? 600 : undefined, color: r.disabled ? 'text.disabled' : undefined }}>{r.name}{r.heading ? ' (heading)' : ''}</Box> },
    { key: 'type', label: 'Type', value: (r) => TYPES[r.type] ?? `Type ${r.type}`, width: 100 },
    {
      key: 'cda', label: 'CDA code', value: (r) => (r.effectiveCode ? `${r.effectiveCode} ${r.effectiveTitle ?? ''}` : ''), width: 300,
      render: (r) => r.effectiveCode
        ? <span>{r.effectiveCode} {r.effectiveTitle}{r.inheritedFrom && <Typography component="span" variant="caption" color="text.secondary"> · from heading {r.inheritedFrom}</Typography>}</span>
        : <Typography component="span" variant="body2" color="text.secondary">None</Typography>,
    },
    { key: 'suggested', label: 'Suggested', value: (r) => (r.suggestedCode ? `${r.suggestedCode} ${r.suggestedTitle ?? ''}` : ''), width: 280 },
    {
      key: 'state', label: 'Check', width: 150,
      value: (r) => (!posting(r) ? '' : r.typeDiffers ? 'Type differs' : r.effectiveCode == null ? 'No code' : r.fits ? 'Done' : 'Does not fit'),
      render: (r) => !posting(r) ? null
        : r.typeDiffers ? <Chip size="small" color="error" variant="outlined" label="Type differs" />
          : r.effectiveCode == null ? <Chip size="small" color="warning" variant="outlined" label="No code" />
            : r.fits ? <Chip size="small" color="success" variant="outlined" label="Done" /> : <Chip size="small" color="error" variant="outlined" label="Does not fit" />,
    },
  ], [])

  const shows: { value: Show; label: string; n?: number }[] = m ? [
    { value: 'without', label: 'Without a CDA code', n: m.withoutCode },
    { value: 'with', label: 'With a CDA code', n: m.withCode },
    { value: 'notFitting', label: 'Code does not fit the type', n: m.notFitting },
    { value: 'typeDiffers', label: 'Type differs from the number', n: m.typeDiffers },
    { value: 'all', label: 'Every account and heading' },
  ] : []

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1240, mx: 'auto' }}>
        <Stack direction="row" spacing={2} sx={{ mb: 1, alignItems: 'center' }}>
          <ScreenTitle title="CDA codes" sx={{ flex: 1 }}>
            <InfoTip>
              CDA MC 2022-24 (Revised Standard Chart of Accounts for Cooperatives) requires the financial statements in its accounts. Each of our accounts keeps its own
              number, because posted entries refer to it, and is given the CDA code it is reported under. A code on a heading covers every account under it that has none of
              its own. A code must fit the account&apos;s type: assets 1xxxx, liabilities 2xxxx, equity 3xxxx, revenue 4xxxx, costs and expenses 5xxxx to 7xxxx and 9xxxx,
              other items (subsidies, gains and losses) 8xxxx. Suggestions come from the account&apos;s name and headings: check them before accepting. The statements in
              the CDA layout are on Accounting &gt; Statements (Layout: CDA codes).
            </InfoTip>
          </ScreenTitle>
          <BranchSelect value={branchCode} onChange={setBranchCode} />
        </Stack>
        <LoadingBlock q={mapping} what="the CDA codes" />
        {m && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              {m.withCode} of {m.postingAccounts} accounts in use have a CDA code{m.withoutCode > 0 ? `; ${m.withoutCode} have none yet` : ''}{m.notFitting > 0 ? `; ${m.notFitting} do not fit their type` : ''}.
            </Typography>
            {m.typeDiffers > 0 && (
              <Alert severity="warning" sx={{ mb: 1.5 }}>
                {m.typeDiffers === 1 ? '1 account is' : `${m.typeDiffers} accounts are`} recorded as another type than {m.typeDiffers === 1 ? 'its' : 'their'} number says (a loan
                receivable recorded as revenue), so every statement reports {m.typeDiffers === 1 ? 'it' : 'them'} in the wrong place. Correct the type on Chart of Accounts.
                Show: Type differs from the number lists {m.typeDiffers === 1 ? 'it' : 'them'}.
              </Alert>
            )}
            <Box sx={(t) => ({ p: 1.5, ...glass(t) })}>
              <DataGrid rows={rows} columns={columns} rowKey={(r) => r.code} label="Accounts and their CDA codes" maxHeight={560}
                storageKey="cda-codes" exportName="CDA codes" exportTitle={['CDA codes', m.circular]}
                onRowClick={(r) => setOpen(r)} rowLabel={(r) => `${canEdit ? 'Give or change the CDA code of' : 'See the CDA code of'} ${r.code} ${r.name}`}
                emptyText={show === 'without' ? 'Every account in use has a CDA code.' : 'No account here.'}
                toolbar={(
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <TextField select size="small" label="Show" value={show} onChange={(e) => setShow(e.target.value as Show)} sx={{ width: 290 }}>
                      {shows.map((x) => <MenuItem key={x.value} value={x.value}>{x.label}{x.n != null ? ` (${x.n})` : ''}</MenuItem>)}
                    </TextField>
                    {canEdit && acceptable.length > 0 && (
                      <ConfirmButton size="small" variant="contained" disabled={accept.isPending} title="Accept the suggested CDA codes"
                        message={<>
                          {acceptable.length === 1 ? 'The account' : `The ${acceptable.length} accounts`} listed with no CDA code get the code suggested beside {acceptable.length === 1 ? 'it' : 'them'}.
                          Check the suggestions first: they come from the names. Each one can be changed later, with a reason, and each is kept in the audit log.
                        </>}
                        confirmLabel="Accept" onConfirm={() => accept.mutate()}>
                        {accept.isPending ? 'Accepting…' : `Accept ${acceptable.length} suggestion${acceptable.length === 1 ? '' : 's'}`}
                      </ConfirmButton>
                    )}
                  </Stack>
                )} />
            </Box>
          </>
        )}
        {open && m && (
          <CodeDialog row={m.accounts.find((r) => r.code === open.code) ?? open} list={list.data ?? []} canEdit={canEdit} branchCode={branchCode}
            onSaved={(next) => { saved(next); setOpen(null) }} onClose={() => setOpen(null)} />
        )}
      </Box>
    </Box>
  )
}

/** Gives one account or heading its CDA code, changes it (with a reason) or removes it (with a reason). */
function CodeDialog({ row, list, canEdit, branchCode, onSaved, onClose }: {
  row: CdaRow; list: CdaAccount[]; canEdit: boolean; branchCode: number; onSaved: (m: CdaMapping) => void; onClose: () => void
}) {
  const choices = useMemo(() => list.filter((c) => !c.heading && cdaFits(c.code, row.type)), [list, row.type])
  const [code, setCode] = useState<string>(row.cdaCode ?? row.suggestedCode ?? '')
  const [reason, setReason] = useState('')
  const chosen = choices.find((c) => c.code === code) ?? null
  // a reason is asked only to change or remove a code the account has of its own; adding asks none
  const needsReason = row.cdaCode != null && code !== row.cdaCode
  const save = useMutation({
    mutationFn: (to: string) => setCdaCode(branchCode, row.code, to, needsReason || to === '' ? reason.trim() : null),
    onSuccess: onSaved,
    onError: (e) => notifyError((e as Error).message),
  })
  const reasonOk = reason.trim().length >= 3
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{row.code} {row.name}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Typography variant="body2" color="text.secondary">
            {TYPES[row.type] ?? `Type ${row.type}`}{row.heading ? ' heading: its code covers every account under it with none of its own' : ''}.
            {row.inheritedFrom ? ` Now reported under ${row.effectiveCode} ${row.effectiveTitle}, from heading ${row.inheritedFrom}.` : ''}
          </Typography>
          {row.typeDiffers && (
            <Alert severity="warning">Its number says another type than the {TYPES[row.type]?.toLowerCase() ?? 'type'} it is recorded as. Correct the type on Chart of Accounts first: the code follows the type.</Alert>
          )}
          {row.type < 1 || row.type > 6
            ? <Alert severity="info">This account is not an asset, liability, equity, revenue, expense or other item, so it takes no CDA code.</Alert>
            : (
              <Autocomplete options={choices} value={chosen} disabled={!canEdit}
                getOptionLabel={(c) => `${c.code} ${c.title}`} isOptionEqualToValue={(a, b) => a.code === b.code}
                onChange={(_, c) => setCode(c?.code ?? '')}
                renderInput={(p) => <TextField {...p} label="CDA code" helperText={row.suggestedCode ? `Suggested: ${row.suggestedCode} ${row.suggestedTitle}` : 'Type a code or words of its title.'} />} />
            )}
          {canEdit && row.cdaCode != null && (
            <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} required={needsReason}
              helperText="Needed to change or remove its code; kept in the audit log." />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {canEdit && row.cdaCode != null && (
          <Button color="error" disabled={!reasonOk || save.isPending} onClick={() => save.mutate('')} sx={{ mr: 'auto' }}>Remove its code</Button>
        )}
        <Button onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
        {canEdit && (
          <Button variant="contained" disabled={!code || code === row.cdaCode || (needsReason && !reasonOk) || save.isPending} onClick={() => save.mutate(code)}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}

import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, InputAdornment, MenuItem, Radio, Switch, Table, TableBody, TableCell, Tab, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha } from '@mui/material'
import { Alert } from './ui/Alert'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { FiAlertTriangle, FiChevronRight, FiCopy, FiFile, FiPlus } from 'react-icons/fi'
import {
  addNetProceedsLine, createLoanType, getChart, deleteSetupNamed, getHoldSetup, setHoldable, setHoldDefault, addLoanTypeLink, changeLoanTypeLink, getLoanSetupLists, getLoanSetupTypes, getLoanTypeAccounts, removeLoanTypeLink, getSetupCollateral, getSetupPurposes, saveSetupNamed, updateLoanType,
  type HoldSetupRow, type WiredAccount, type LoanSetupForm, type LoanSetupLists, type LoanSetupType, type SetupNamed, type CollateralKind,
} from './api'
import AmortizationTab from './AmortizationTab'
import LoanDeductions from './LoanDeductions'
import { AboutNote, Dot, Hinted, listTable, PageTitle, ReasonDialog, SearchField, SectionLabel, Segmented, Surface } from './appleUi'
import { announceLoanTypesSaved, closeThisWindow, onLoanTypesSaved, openNewLoanTypeWindow } from './detachedWindow'
import { appBackground } from './glass'
import { useLeaveGuard } from './leaveGuard'
import { SetupSteps, type Step } from './LoanTypeSteps'
import { AccountPlan } from './LoanTypeAccountPlan'
import { useMe } from './session'
import { notifyError, notify } from './ui/notices'
import { Loading } from './ui/Loading'
import { Explained } from './ui/Explained'
import { ChartAccountField } from './ui/ChartAccountField'
import { tabular } from './ui/format'
import { REDUCED_MOTION } from './motion'
import { SURFACE_RADIUS } from './theme'

const num = tabular
const pct = (v: number | null) => (v == null ? '—' : `${v.toFixed(2)}%`)

const blank: LoanSetupForm = {
  name: '', fullName: '', terms: null, termUnit: null, principalMode: null, interestMode: null, amortization: null, interestRate: null, penaltyRate: null,
  serviceFeeRate: null, minCoMakers: null, requireCollateral: false, priority: null, yearDays: 365, disabled: false, reason: '', dayCount: null, missingLinks: [], netProceeds: false,
}

const toForm = (t: LoanSetupType): LoanSetupForm => ({
  name: t.name, fullName: '', terms: t.terms, termUnit: t.termUnit, principalMode: t.principalMode, interestMode: t.interestMode, amortization: t.amortization,
  interestRate: t.interestRate, penaltyRate: t.penaltyRate, serviceFeeRate: t.serviceFeeRate, minCoMakers: t.minCoMakers, requireCollateral: t.requireCollateral,
  priority: t.priority, // the old system's list order: kept as stored or copied, not asked (nothing here sorts by it)
  yearDays: t.yearDays, disabled: t.disabled, reason: '', dayCount: t.dayCount, missingLinks: t.missingLinks, netProceeds: t.netProceeds,
})

/** The units a loan type's term is counted in: Months and Years of the old term list (LoanSetupController.TERM_UNITS). */
const TERM_UNITS = [4, 7]

/** A titled group of fields inside the loan type form. Two columns of fields keep the whole form on one screen. */
function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="fieldset" sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}>
      <Typography variant="caption" component="legend" color="text.secondary" sx={{ fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', mb: 0.75, p: 0 }}>{title}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25 }}>{children}</Box>
    </Box>
  )
}

const LINK_KINDS: { event: number; status: number | null; label: string }[] = [
  { event: 11, status: 11, label: 'Principal · Current' }, { event: 11, status: 12, label: 'Principal · Past due' },
  { event: 11, status: 13, label: 'Principal · In litigation' }, { event: 11, status: 14, label: 'Principal · Restructured' },
  { event: 21, status: null, label: 'Accrued interest receivable' }, { event: 22, status: null, label: 'Unearned interest' },
  { event: 23, status: null, label: 'Interest paid (income)' }, { event: 24, status: null, label: 'Interest earned' },
  { event: 25, status: null, label: 'Interest waived' }, { event: 26, status: null, label: 'Interest rebate' },
  { event: 31, status: null, label: 'Service fee' }, { event: 36, status: null, label: 'Collection fee' }, { event: 37, status: null, label: 'Insurance' },
  { event: 41, status: null, label: 'Penalty / fines' }, { event: 42, status: null, label: 'Penalty waived' },
]

/** The kind of chart account a new link's posting usually takes (1 assets, 2 liabilities, 4 revenues); null where it varies, so every posting account is offered. */
const kindOfEvent = (event: number): number | null =>
  event === 11 || event === 21 ? 1 : event === 22 ? 2 : [23, 24, 31, 36, 41].includes(event) ? 4 : null

interface Ask { title: string; intro: string; confirm: string; danger?: boolean; job: (reason: string) => Promise<WiredAccount[]> }

/** Where this loan type posts principal, interest, penalties, fees and the rest in the chart of accounts. An administrator can point a link at another account, add one that is missing or remove one that is not needed for posting. `given` is the reason while the type is still being added: only Remove then asks, and only to confirm. */
function WiredAccounts({ code, given }: { code: number; given?: string }) {
  const qc = useQueryClient()
  const { data, error, isLoading } = useQuery({ queryKey: ['loan-type-accounts', code], queryFn: () => getLoanTypeAccounts(code), staleTime: 60_000 })
  // Save, Remove and Add ask for the reason in a dialog of their own, saying what will change, so the press always shows something (a reason field at the foot
  // of the step was easy to miss, and Save then seemed to do nothing).
  const [asking, setAsking] = useState<Ask | null>(null)
  const [editKey, setEditKey] = useState<string | null>(null)
  const [account, setAccount] = useState('')
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  const keyOf = (e: number, s: number | null) => `${e}-${s ?? 0}`
  // the list offers accounts of the same kind as the one linked now (or, for a new link, the kind its posting takes)
  const chart = useQuery({ queryKey: ['chart'], queryFn: getChart, staleTime: 300_000 })
  const kindOfAccount = (code: string) => chart.data?.find((c) => c.code === code)?.type ?? null
  const run = async (job: (reason: string) => Promise<WiredAccount[]>, reason: string, done: string) => {
    setBusy(true)
    try {
      qc.setQueryData(['loan-type-accounts', code], await job(reason))
      void qc.invalidateQueries({ queryKey: ['loan-setup-types'] }) // the steps above say whether every needed link is set
      void qc.invalidateQueries({ queryKey: ['loan-type-account-plan', code] })
      setEditKey(null); setAccount(''); setAdding(''); setAsking(null)
      notify(done)
    } catch (e) { notifyError((e as Error).message) } finally { setBusy(false) }
  }
  const ask = (a: Ask) => { if (given && !a.danger) void run(a.job, given, `${a.title}: saved`); else setAsking(a) }
  const nameOf = (c: string) => { const a = chart.data?.find((x) => x.code === c); return a ? `${a.code} ${a.name ?? ''}`.trim() : c }
  const missing = LINK_KINDS.filter((k) => !data?.some((a) => keyOf(a.event, a.status) === keyOf(k.event, k.status)))
  // Accounts the copy brought from the type copied that no other type posts to: that type's own, so this one usually needs its own (marked Check, in amber).
  const toCheck = (data ?? []).filter((a) => a.copiedFromAlone)
  return (
    <Box sx={{ mt: 1 }}>
      {toCheck.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {toCheck.length} {toCheck.length === 1 ? 'account was' : 'accounts were'} copied from {toCheck[0].copiedFromAlone}, which alone posts there, marked{' '}
          <Box component="span" sx={{ color: 'warning.main', fontWeight: 600 }}>Check</Box>: a new loan type usually gets its own. Change {toCheck.length === 1 ? 'it' : 'them'}, or keep {toCheck.length === 1 ? 'it' : 'them'} if both types should post together.
        </Typography>
      )}
      {error && <Alert severity="error" sx={{ py: 0 }}>{(error as Error).message}</Alert>}
      {isLoading && <Loading what="the ledger links" />}
      {data && data.length === 0 && <Typography color="text.secondary">No ledger accounts are set for this loan type, so nothing can be posted for it.</Typography>}
      {data && data.length > 0 && (
        <Table size="small" aria-label="Ledger accounts of this loan type" sx={{ '& td, & th': { py: 0.4 } }}>
          <TableHead><TableRow><TableCell>Posts</TableCell><TableCell>Account no.</TableCell><TableCell>Account</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>
            {data.map((a) => {
              const k = keyOf(a.event, a.status)
              const check = !!a.copiedFromAlone
              return (
                <TableRow key={k} data-check={check || undefined}
                  sx={(t) => check ? { bgcolor: alpha(t.palette.warning.main, 0.08), '& > td:first-of-type': { boxShadow: `inset 3px 0 0 ${t.palette.warning.main}` } } : {}}>
                  <TableCell>{a.what}{a.statusName ? ` · ${a.statusName}` : ''}</TableCell>
                  <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {editKey === k
                      ? <ChartAccountField autoFocus label="New account" value={account} onChange={setAccount} kind={kindOfAccount(a.account) ?? kindOfEvent(a.event)} />
                      : a.account}
                  </TableCell>
                  <TableCell sx={{ color: a.accountActive && a.accountName ? undefined : 'error.main' }}>
                    {a.accountName ?? 'Not in the chart of accounts'}{a.accountName && !a.accountActive ? ' (switched off)' : ''}
                    {check
                      ? <Typography variant="caption" component="p" sx={{ color: 'warning.main', display: 'flex', alignItems: 'center', gap: 0.5 }}><FiAlertTriangle aria-hidden /> Check: only {a.copiedFromAlone} also posts here</Typography>
                      : (a.sharedWith ?? 0) > 0 && <Typography variant="caption" component="p" color="text.secondary">Shared with {a.sharedWith} other loan type{a.sharedWith === 1 ? '' : 's'}</Typography>}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {editKey === k ? (
                      <>
                        <Explained id={`link-why-${k}`} why={!account.trim() ? 'Choose the account first.' : account === a.account ? 'Choose a different account: this is the one it posts to now.' : ''}>
                          <Button size="small" variant="contained" disabled={busy || !account.trim() || account === a.account}
                            aria-describedby={!account.trim() || account === a.account ? `link-why-${k}` : undefined}
                            onClick={() => ask({
                              title: `Change ${a.what}${a.statusName ? ` · ${a.statusName}` : ''}`, confirm: 'Save',
                              intro: `New postings go to ${nameOf(account)} instead of ${nameOf(a.account)}. Entries already posted stay where they are.`,
                              job: (r) => changeLoanTypeLink(code, { event: a.event, status: a.status, account, reason: r }),
                            })}>Save</Button>
                        </Explained>
                        <Button size="small" color="inherit" onClick={() => setEditKey(null)}>Cancel</Button>
                      </>
                    ) : (
                      <>
                        <Button size="small" disabled={busy} variant={check ? 'outlined' : 'text'} color={check ? 'warning' : 'primary'} onClick={() => { setEditKey(k); setAccount(a.account) }}
                          aria-label={check ? `Change ${a.what}${a.statusName ? ` · ${a.statusName}` : ''}, only ${a.copiedFromAlone} also posts there` : undefined}>Change</Button>
                        {a.removable && <Button size="small" color="error" disabled={busy} onClick={() => ask({
                          title: `Remove ${a.what}${a.statusName ? ` · ${a.statusName}` : ''}`, confirm: 'Remove', danger: true,
                          intro: `This loan type will no longer post ${a.what.toLowerCase()} to ${nameOf(a.account)}.`,
                          job: (r) => removeLoanTypeLink(code, a.event, a.status, r),
                        })}>Remove</Button>}
                      </>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
      {missing.length > 0 && (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mt: 1.25 }}>
          <TextField select size="small" label="Add a link" value={adding} onChange={(e) => setAdding(e.target.value)} sx={{ minWidth: 230 }}>
            {missing.map((k) => <MenuItem key={keyOf(k.event, k.status)} value={keyOf(k.event, k.status)}>{k.label}</MenuItem>)}
          </TextField>
          {adding && <ChartAccountField label="Account" value={account} onChange={setAccount} kind={kindOfEvent(LINK_KINDS.find((m) => keyOf(m.event, m.status) === adding)?.event ?? 0)} />}
          {adding && (
            <Button size="small" variant="outlined" disabled={busy || !account.trim()} onClick={() => {
              const k = missing.find((m) => keyOf(m.event, m.status) === adding)!
              ask({ title: `Add ${k.label}`, confirm: 'Add', intro: `${k.label} will post to ${nameOf(account)}.`, job: (r) => addLoanTypeLink(code, { event: k.event, status: k.status, account, reason: r }) })
            }}>Add</Button>
          )}
        </Box>
      )}
      <ReasonDialog open={asking != null} noReason={!!given} title={asking?.title ?? ''} intro={asking?.intro} confirm={asking?.confirm ?? 'Save'} danger={asking?.danger} busy={busy} error={null}
        onCancel={() => setAsking(null)} onConfirm={(r) => { if (asking) void run(asking.job, given ?? r, `${asking.title}: saved`) }} />
    </Box>
  )
}

/**
 * A loan type's term as one field: the number, and inside the field at its right end the unit it counts, Months | Years, as a compact pair set off by a
 * thin line (the server refuses other units; a type already counted in another unit shows it as a third choice). Typing a term with no unit yet counts it
 * in months; emptying it clears the unit too, as the server takes both or neither. Switching the unit does not convert the number: it says what it counts.
 */
function TermField({ terms, unit, units, onChange }: {
  terms: number | null; unit: number | null; units?: { id: number; name: string }[]; onChange: (terms: number | null, unit: number | null) => void
}) {
  const choices = (units ?? [{ id: 4, name: 'Months' }, { id: 7, name: 'Years' }]).filter((u) => TERM_UNITS.includes(u.id) || u.id === unit)
  const shown = unit ?? 4
  return (
    <TextField type="number" fullWidth size="small" label="Term" value={terms ?? ''}
      onChange={(e) => { const n = e.target.value.trim() === '' ? null : Number(e.target.value); onChange(n, n == null ? null : unit ?? 4) }}
      sx={{
        // no up/down arrows: the term is typed
        '& input[type=number]': { MozAppearance: 'textfield' },
        '& input[type=number]::-webkit-outer-spin-button, & input[type=number]::-webkit-inner-spin-button': { WebkitAppearance: 'none', margin: 0 },
      }}
      slotProps={{
        htmlInput: { min: 1, max: 600, 'aria-label': 'Term' },
        input: {
          endAdornment: (
            <InputAdornment position="end" sx={{ ml: 0.5, mr: -0.5, height: 'auto', maxHeight: 'none' }}>
              {/* A small segmented switch, as macOS draws one inside a field: a soft track, the chosen unit lifted on a light chip. */}
              <ToggleButtonGroup exclusive size="small" value={shown} onChange={(_, v: number | null) => { if (v != null) onChange(terms, v) }} aria-label="Term counted in"
                sx={(t) => {
                  const dark = t.palette.mode === 'dark'
                  return {
                    flexWrap: 'nowrap', p: '2px', gap: '2px', borderRadius: '6px', bgcolor: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
                    '& .MuiToggleButtonGroup-grouped': {
                      border: 0, borderRadius: '4px !important', height: 20, minWidth: 0, px: 1, py: 0, fontSize: 11, fontWeight: 600, letterSpacing: '0.01em',
                      textTransform: 'none', whiteSpace: 'nowrap', color: t.palette.text.secondary, transition: 'background-color 160ms ease, color 160ms ease, box-shadow 160ms ease',
                      '&:hover': { bgcolor: 'transparent', color: t.palette.text.primary },
                    },
                    '& .Mui-selected': {
                      bgcolor: `${dark ? 'rgba(255,255,255,0.18)' : t.day.paper} !important`, color: `${t.palette.text.primary} !important`,
                      boxShadow: dark ? '0 1px 2px rgba(0,0,0,0.45)' : '0 1px 2px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.06)',
                    },
                  }
                }}>
                {choices.map((u) => <ToggleButton key={u.id} value={u.id} disableRipple>{u.name}</ToggleButton>)}
              </ToggleButtonGroup>
            </InputAdornment>
          ),
        },
      }} />
  )
}

/** Kept in the audit log for what is set while a new type is being added: adding asks no reason, only changing a type opened from the list does. */
const WHILE_ADDING = 'Set up while adding the loan type'

type Pane = 'setup' | 'coa' | 'deductions'

/** The step a loan type still needs: Ledger accounts while a needed link is missing, then Deductions while the net proceeds line is, else none. */
const stepNeeded = (t: LoanSetupType): Pane | null => (t.missingLinks.length > 0 ? 'coa' : !t.netProceeds ? 'deductions' : null)

/** What a loan type still needs, in a few words, or null when it is complete. */
const stillNeeded = (t: LoanSetupType): string | null => {
  const parts = [
    t.missingLinks.length > 0 ? `ledger accounts for ${t.missingLinks.join(', ').toLowerCase()}` : null,
    !t.netProceeds ? 'the net proceeds line' : null,
  ].filter(Boolean)
  return parts.length ? `Needs ${parts.join(' and ')}.` : null
}

/** A step's heading: what it is for, and the needed things it still lacks (or that it has them all), with an action where one helps. */
function StepIntro({ title, text, needed, action }: { title: string; text: string; needed: string[]; action?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2, mt: 1.5, mb: 1 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{text}</Typography>
        {needed.length > 0 && (
          <Typography variant="body2" sx={{ mt: 0.5, color: 'warning.main' }}>Still needed: {needed.join(', ')}.</Typography>
        )}
      </Box>
      {action}
    </Box>
  )
}

/** One way a new loan type can start, as a card with a radio: what it brings and what is left to set. */
function StartCard({ value, selected, icon, title, text, onPick, children }: {
  value: 'blank' | 'copy'; selected: boolean; icon: ReactNode; title: string; text: string; onPick: () => void; children?: ReactNode
}) {
  return (
    <Box sx={(t) => ({
      border: 1, borderColor: selected ? 'primary.main' : 'divider', borderRadius: `${SURFACE_RADIUS}px`, bgcolor: selected ? alpha(t.palette.primary.main, 0.06) : 'background.paper',
      transition: 'border-color 150ms ease, background-color 150ms ease', '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
    })}>
      <Box component="label" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, p: 1.5, cursor: 'pointer' }}>
        <Radio size="small" checked={selected} onChange={onPick} value={value} name="loan-type-start" autoFocus={selected} slotProps={{ input: { 'aria-label': title } }} sx={{ p: 0.25, mt: 0.25 }} />
        <Box sx={{ color: selected ? 'primary.main' : 'text.secondary', mt: 0.5, display: 'flex' }}>{icon}</Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle2" component="p">{title}</Typography>
          <Typography variant="body2" color="text.secondary">{text}</Typography>
        </Box>
      </Box>
      {children && <Box sx={{ px: 1.5, pb: 1.5, pl: 7 }}>{children}</Box>}
    </Box>
  )
}

/** The first thing a new loan type asks, before any field: start blank, or copy an existing loan type (and which). */
function StartChoice({ types, mode, copyFrom, onMode, onCopyFrom }: {
  types: LoanSetupType[]; mode: 'blank' | 'copy'; copyFrom: number | ''; onMode: (m: 'blank' | 'copy') => void; onCopyFrom: (c: number) => void
}) {
  return (
    <Box role="radiogroup" aria-label="How it starts" sx={{ mt: 2, mb: 1, display: 'grid', gap: 1.25 }}>
      <Typography variant="subtitle2" component="h3">How should the new loan type start?</Typography>
      <StartCard value="blank" selected={mode === 'blank'} icon={<FiFile />} title="Start blank" onPick={() => onMode('blank')}
        text="Empty fields to fill in. Its ledger accounts and deductions are set in the next two steps." />
      <StartCard value="copy" selected={mode === 'copy'} icon={<FiCopy />} title="Copy an existing loan type" onPick={() => onMode('copy')}
        text="Starts with that type's term, rates and rules, its ledger accounts and its deductions. Change anything after.">
        {mode === 'copy' && (
          <TextField select fullWidth size="small" label="Copy from" value={copyFrom} onChange={(e) => onCopyFrom(Number(e.target.value))} sx={{ maxWidth: 420 }}>
            {types.map((t) => <MenuItem key={t.code} value={t.code}>{t.name}{t.disabled ? ' (not available)' : ''}</MenuItem>)}
          </TextField>
        )}
      </StartCard>
    </Box>
  )
}

/**
 * Create or edit one loan type, as three steps shown at the top (SetupSteps): 1 Setup (name, term, rates, rules), 2 Ledger accounts (where it posts), 3
 * Deductions (the lines an application starts with, ending with net proceeds). A new type is created on step 1 and the window then moves on to step 2, so
 * nothing is left for later by accident; each step is ticked when it is complete and marked in amber with what is missing when it is not. Done closes
 * when all three are complete; until then the button says Finish later, and the list marks the type Needs setup.
 * `adding`: the type is new and still being set up, so no step asks for a reason; only a type opened from the list does.
 * `own`: it fills a window of its own (NewLoanTypePage) instead of a pop-up over the list. A click outside the pop-up does not close it: what was typed would be lost.
 */
function TypeDialog({ own = false, adding: fresh, editing, creating, startPane, types, lists, onClose, onDone, onCreated }: {
  own?: boolean; adding: boolean
  editing: LoanSetupType | null; creating: boolean; startPane: Pane; types: LoanSetupType[]; lists: LoanSetupLists | undefined
  onClose: () => void; onDone: (message: string) => void; onCreated: (made: LoanSetupType) => void
}) {
  const open = creating || editing != null
  const [form, setForm] = useState<LoanSetupForm>(blank)
  // How a new type starts: first the choice alone (Start blank, or Copy an existing loan type and which), then the fields. A cooperative's first type can only start
  // blank, so it opens on the fields. `applied` is the start the form holds now, so coming back to the choice and keeping it does not undo typing.
  const [phase, setPhase] = useState<'choose' | 'fields'>('choose')
  const [mode, setMode] = useState<'blank' | 'copy'>('copy')
  const [copyFrom, setCopyFrom] = useState<number | ''>('')
  const [applied, setApplied] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [seeded, setSeeded] = useState<string>('')
  const [pane, setPane] = useState<Pane>('setup')
  // Fill the form once per opening (not on every render, which would undo typing).
  const key = editing ? `e${editing.code}` : creating ? 'new' : ''
  if (open && seeded !== key) {
    setSeeded(key)
    setForm(editing ? toForm(editing) : blank)
    const firstUsable = types.find((t) => !t.disabled) ?? types[0]
    setMode(types.length === 0 ? 'blank' : 'copy')
    setCopyFrom(firstUsable ? firstUsable.code : '')
    setApplied('')
    setPhase(editing || types.length === 0 ? 'fields' : 'choose')
    setPane(editing ? startPane : 'setup')
  }
  if (!open && seeded !== '') setSeeded('')
  const set = <K extends keyof LoanSetupForm>(k: K, v: LoanSetupForm[K]) => setForm((f) => ({ ...f, [k]: v }))
  const numberOrNull = (s: string) => (s.trim() === '' ? null : Number(s))
  const first = types.length === 0
  const copying = !editing && !first && mode === 'copy' && copyFrom !== ''
  const source = copying ? types.find((t) => t.code === copyFrom) ?? null : null
  const choice = copying ? `c${copyFrom}` : 'blank'
  // Closing the window it is in asks first while something typed is not saved (what the steps still need is not typed here).
  const start: LoanSetupForm = editing ? toForm(editing) : source ? { ...toForm(source), fullName: '', name: '', disabled: false } : blank
  const typed = (f: LoanSetupForm) => JSON.stringify({ ...f, missingLinks: null, netProceeds: null })
  const dirty = open && seeded === key && (editing != null || phase === 'fields') && typed(form) !== typed(start)
  useLeaveGuard(dirty ? (editing ? `The changes to ${editing.name} have not been saved.` : 'The new loan type has not been created yet.') : null)
  // Continue from the choice: fill the form from the type copied, or empty it for a blank start (the name and reason typed so far stay).
  const startFields = () => {
    if (applied !== choice) {
      setForm((f) => (source ? { ...toForm(source), name: f.name, fullName: '', disabled: false, reason: f.reason } : { ...blank, name: f.name, reason: f.reason }))
      setApplied(choice)
    }
    setPhase('fields')
  }
  const askReason = editing != null && !fresh
  const given = fresh ? WHILE_ADDING : undefined
  const submit = async () => {
    setBusy(true)
    try {
      // a unit chosen with no term is not sent: the server takes both or neither
      const out = { ...form, termUnit: form.terms == null ? null : form.termUnit, reason: askReason || !editing ? form.reason : WHILE_ADDING }
      if (editing) { await updateLoanType(editing.code, out); onDone(`${form.name} was saved`) }
      else { onCreated(await createLoanType(copying ? Number(copyFrom) : null, out)) }
    } catch (e) {
      notifyError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  // What is still missing before Create or Save can be pressed, said on the greyed-out button.
  const missing = [
    form.name.trim() === '' ? 'give the name' : null,
    askReason && form.reason.trim() === '' ? 'give the reason for this change (beside the buttons)' : null,
  ].filter((m): m is string => m != null)
  const ready = missing.length === 0
  // Guiding a new type: the cursor starts on Name, the first empty required field says it is next, and Enter with something missing moves the cursor to it.
  const nameRef = useRef<HTMLInputElement>(null)
  const reasonRef = useRef<HTMLInputElement>(null)
  const nextField = form.name.trim() === '' ? 'name' : askReason && form.reason.trim() === '' ? 'reason' : null
  const goToMissing = () => (nextField === 'name' ? nameRef : nextField === 'reason' ? reasonRef : null)?.current?.focus()
  const whyNot = ready ? '' : `To ${editing ? 'save' : 'create'} it, ${missing.join(', ')}.`

  // The three steps and where each stands. Before the type exists only step 1 can be opened.
  const linksDone = editing != null && editing.missingLinks.length === 0
  const deductionsDone = editing != null && editing.netProceeds
  const steps: Step<Pane>[] = [
    { key: 'setup', label: 'Setup', detail: 'Name, term and rates', state: editing ? 'done' : 'open' },
    {
      key: 'coa', label: 'Ledger accounts', state: !editing ? 'locked' : linksDone ? 'done' : 'attention',
      detail: !editing ? 'After it is created' : linksDone ? 'All needed accounts set' : `${editing.missingLinks.length} of 4 still needed`,
    },
    {
      key: 'deductions', label: 'Deductions', state: !editing ? 'locked' : deductionsDone ? 'done' : 'attention',
      detail: !editing ? 'After it is created' : deductionsDone ? 'Ends with net proceeds' : 'Net proceeds line missing',
    },
  ]
  const complete = editing != null && linksDone && deductionsDone
  const order: Pane[] = ['setup', 'coa', 'deductions']
  const next = order[order.indexOf(pane) + 1]
  const back = order[order.indexOf(pane) - 1]
  const [adding, setAdding] = useState(false)
  const addNet = async () => {
    if (!editing) return
    setAdding(true)
    try { await addNetProceedsLine(editing.code); onDone('') } catch (e) { notifyError((e as Error).message) } finally { setAdding(false) }
  }

  const select = (label: string, k: 'termUnit' | 'principalMode' | 'interestMode' | 'amortization', options: { id: number; name: string }[] = []) => (
    <TextField select size="small" label={label} value={form[k] ?? ''} onChange={(e) => set(k, e.target.value === '' ? null : Number(e.target.value))}>
      <MenuItem value="">—</MenuItem>
      {options.map((o) => <MenuItem key={o.id} value={o.id}>{o.name}</MenuItem>)}
    </TextField>
  )
  const rate = (label: string, k: 'interestRate' | 'penaltyRate' | 'serviceFeeRate') => (
    <TextField type="number" size="small" label={label} value={form[k] ?? ''} onChange={(e) => set(k, numberOrNull(e.target.value))}
      slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 }, input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }} />
  )

  const used = editing && (editing.loans > 0 || editing.applications > 0)

  const body = (
      <form style={own ? { display: 'flex', flexDirection: 'column', height: '100%' } : undefined} onSubmit={(e) => { e.preventDefault(); if (!editing && phase === 'choose') { if (mode === 'blank' || copyFrom !== '') startFields() } else if (ready) void submit(); else goToMissing() }}>
        <DialogTitle id="type-title" component={own ? 'h1' : 'h2'} sx={{ pb: 0.25 }}>{editing ? editing.name : 'New loan type'}</DialogTitle>
        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <SetupSteps label="Loan type setup" steps={steps} current={pane} onSelect={setPane} />
        </Box>
        <DialogContent sx={{ pt: 0.5, pb: 1, overflow: own ? 'auto' : 'visible' }}>
          {!editing && phase === 'choose' && (
            <StartChoice types={types} mode={mode} copyFrom={copyFrom} onMode={setMode} onCopyFrom={setCopyFrom} />
          )}
          {(editing || phase === 'fields') && (
          <Box sx={{ display: pane !== 'setup' ? 'none' : undefined }}>
          {used && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, mb: 1.5 }}>
              {editing!.loans.toLocaleString()} loans and {editing!.applications.toLocaleString()} applications use this type. Changes apply to new applications only.
            </Typography>
          )}
          {!editing && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2, mb: 1.75, flexWrap: 'wrap' }}>
              {first ? (
                <Typography variant="body2" color="text.secondary">
                  This is the cooperative&apos;s first loan type, so there is none to copy: it starts blank. Its ledger accounts and deductions are the next two steps.
                </Typography>
              ) : (
                <>
                  <Chip size="small" icon={copying ? <FiCopy /> : <FiFile />} label={source ? `Copy of ${source.name}` : 'Started blank'} />
                  <Button size="small" onClick={() => setPhase('choose')}>Change how it starts</Button>
                </>
              )}
            </Box>
          )}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, columnGap: 4, rowGap: 1.75, alignItems: 'start' }}>
            <Box sx={{ display: 'grid', gap: 1.75 }}>
              <FormSection title="Name">
                {/* The name takes the whole half: up to 100 characters, and most names are long (SALARY LOAN - REGULAR, 36 MONTHS). */}
                <Box sx={{ gridColumn: '1 / -1', minWidth: 0 }}>
                  <Hinted tip="Up to 100 characters. This is the name shown everywhere: lists, loan applications, the teller window, receipts, the amortization schedule and reports.">
                    <TextField required fullWidth size="small" label="Name" autoFocus={!editing} inputRef={nameRef} value={form.name} onChange={(e) => set('name', e.target.value)} slotProps={{ htmlInput: { maxLength: 100 } }}
                      helperText={!editing && nextField === 'name' ? 'Next: type the name of the loan type' : undefined} />
                  </Hinted>
                </Box>
              </FormSection>
              <FormSection title="Term">
                {/* One field, half the section's width: the number, and inside it the unit it counts (see TermField). */}
                <Box sx={{ minWidth: 0 }}>
                  <TermField terms={form.terms} unit={form.termUnit} units={lists?.termUnits}
                    onChange={(terms, termUnit) => setForm((f) => ({ ...f, terms, termUnit }))} />
                </Box>
                {select('Amortization', 'amortization', lists?.amortizations)}
                <Hinted tip="Annuity: 30 days a month, or the real days"><TextField select fullWidth size="small" label="Interest days" value={form.dayCount ?? ''} onChange={(e) => set('dayCount', e.target.value === '' ? null : Number(e.target.value))}
                 >
                  <MenuItem value="">As it is</MenuItem><MenuItem value={1}>30 days a month</MenuItem><MenuItem value={2}>Real days</MenuItem>
                </TextField></Hinted>
              </FormSection>
              <FormSection title="Payment">
                {select('Principal paid', 'principalMode', lists?.paymentModes)}
                {select('Interest paid', 'interestMode', lists?.paymentModes)}
              </FormSection>
            </Box>
            <Box sx={{ display: 'grid', gap: 1.75 }}>
              <FormSection title="Rates">
                {rate('Interest (a year)', 'interestRate')}
                {rate('Penalty', 'penaltyRate')}
                {rate('Service fee', 'serviceFeeRate')}
                <TextField select size="small" label="Days in a year" value={form.yearDays ?? ''} onChange={(e) => set('yearDays', e.target.value === '' ? null : Number(e.target.value))}>
                  <MenuItem value="">—</MenuItem><MenuItem value={365}>365</MenuItem><MenuItem value={360}>360</MenuItem>
                </TextField>
              </FormSection>
              <FormSection title="Rules">
                <TextField type="number" size="small" label="Minimum co-makers" value={form.minCoMakers ?? ''} onChange={(e) => set('minCoMakers', numberOrNull(e.target.value))} slotProps={{ htmlInput: { min: 0, max: 20 } }} />
                <Box sx={{ gridColumn: 'span 2', display: 'flex', flexWrap: 'wrap', columnGap: 3 }}>
                  <FormControlLabel control={<Switch size="small" checked={form.requireCollateral} onChange={(e) => set('requireCollateral', e.target.checked)} />} label={<Typography>Collateral required</Typography>} />
                  {editing && <FormControlLabel control={<Switch size="small" checked={!form.disabled} onChange={(e) => set('disabled', !e.target.checked)} />} label={<Typography>Available for new applications</Typography>} />}
                </Box>
              </FormSection>
            </Box>
          </Box>
          </Box>
          )}
          {editing && pane === 'coa' && (
            <>
              <StepIntro title="Where this loan type posts" needed={editing.missingLinks}
                text="Principal, interest paid, service fee and penalty each need an account in the chart before a loan of this type can be released or paid." />
              <AccountPlan code={editing.code} given={given} />
              <WiredAccounts code={editing.code} given={given} />
            </>
          )}
          {editing && pane === 'deductions' && (
            <>
              <StepIntro title="What an application starts with" needed={editing.netProceeds ? [] : ['Net proceeds']}
                text="The lines taken from the loan when it is released. The last is always net proceeds: what the member receives, credited to their vouchers payable."
                action={editing.netProceeds ? undefined : <Button size="small" variant="outlined" disabled={adding} onClick={() => void addNet()}>Add the net proceeds line</Button>} />
              <LoanDeductions code={editing.code} given={given} />
            </>
          )}
        </DialogContent>
        {pane !== 'setup' && editing ? (
          <DialogActions sx={{ px: 3, pb: 2, pt: 1.25, gap: 1, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="body2" sx={{ flex: 1, minWidth: 0, color: complete ? 'success.main' : 'text.secondary' }}>
              {complete ? 'Every step is complete: this loan type is ready for applications.' : stillNeeded(editing)}
            </Typography>
            {back && <Button color="inherit" onClick={() => setPane(back)}>Back</Button>}
            {next
              ? <Button variant="contained" onClick={() => setPane(next)}>Continue</Button>
              : complete ? <Button variant="contained" onClick={onClose}>Done</Button> : <Button color="inherit" onClick={onClose}>Finish later</Button>}
          </DialogActions>
        ) : !editing && phase === 'choose' ? (
          <DialogActions sx={{ px: 3, pb: 2, pt: 1.25, gap: 1, borderTop: 1, borderColor: 'divider' }}>
            <Box sx={{ flex: 1 }} />
            <Button onClick={onClose} color="inherit">Cancel</Button>
            <Button type="submit" variant="contained" disabled={mode === 'copy' && copyFrom === ''}>Continue</Button>
          </DialogActions>
        ) : (
        <DialogActions sx={{ px: 3, pb: 2, pt: 1.25, gap: 1.5, alignItems: 'flex-start', borderTop: 1, borderColor: 'divider' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            {/* a new type asks no reason: nothing existing changes, and the audit log says it was added; a change to a saved type does */}
            {askReason && <Hinted tip="Kept in the audit log with the values before and after"><TextField required fullWidth size="small" label="Reason for this change" inputRef={reasonRef} value={form.reason} onChange={(e) => set('reason', e.target.value)} slotProps={{ htmlInput: { maxLength: 255 } }}
              helperText={nextField === 'reason' ? 'Next: say why, then press Enter or Save' : undefined}
              /></Hinted>}
          </Box>
          <Button onClick={onClose} disabled={busy} color="inherit" sx={{ mt: 0.25 }}>Cancel</Button>
          <Explained id="loan-type-why-not" why={whyNot}>
            <Button type="submit" variant="contained" disabled={busy || !ready} aria-describedby={whyNot ? 'loan-type-why-not' : undefined} sx={{ mt: 0.25 }}>{editing ? 'Save' : 'Create and continue'}</Button>
          </Explained>
        </DialogActions>
        )}
      </form>
  )
  if (own) return <Box component="main" aria-labelledby="type-title" sx={{ height: '100%' }}>{body}</Box>
  return (
    <Dialog open={open} onClose={(_, why) => { if (!busy && why !== 'backdropClick') onClose() }} fullWidth maxWidth="md" aria-labelledby="type-title">{body}</Dialog>
  )
}

/**
 * New loan type in a window of its own, opened from the list in Loan Setup: the same three steps, staying open from the first to the last. The list there
 * refreshes as the type is created and its steps are completed.
 */
export function NewLoanTypePage() {
  const me = useMe()
  const qc = useQueryClient()
  const types = useQuery({ queryKey: ['loan-setup-types'], queryFn: getLoanSetupTypes, enabled: me.admin })
  const lists = useQuery({ queryKey: ['loan-setup-lists'], queryFn: getLoanSetupLists, enabled: me.admin, staleTime: 5 * 60_000 })
  const [madeCode, setMadeCode] = useState<number | null>(null)
  const [saves, setSaves] = useState(0) // a save opens the form afresh on what was saved
  const made = madeCode == null ? null : types.data?.find((t) => t.code === madeCode) ?? null
  const title = made ? `Loan type: ${made.name}` : 'New loan type'
  useEffect(() => { document.title = title }, [title])
  useEffect(() => { if (made) announceLoanTypesSaved() }, [made])
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['loan-type-deductions'] }); return qc.invalidateQueries({ queryKey: ['loan-setup-types'] }) }
  if (!me.admin) return <Box component="main" sx={{ p: 2 }}><Alert severity="info">Only administrators can change the loan setup.</Alert></Box>
  // the first question depends on which types there are to copy, so it waits for them
  if (!types.data) return <Box component="main" sx={{ p: 2 }}>{types.error ? <Alert severity="error">{(types.error as Error).message}</Alert> : <Loading what="the loan types" />}</Box>
  return (
    <TypeDialog key={saves} own adding editing={made} creating={made == null} startPane={saves === 0 ? 'coa' : (made && stepNeeded(made)) ?? 'setup'} types={types.data} lists={lists.data}
      onClose={() => { void closeThisWindow() }}
      onDone={(m) => { void refresh().then(() => { if (m) { notify(m); setSaves((n) => n + 1) } }) }}
      onCreated={(t) => {
        qc.setQueryData<LoanSetupType[]>(['loan-setup-types'], (all) => [...(all ?? []), t])
        setMadeCode(t.code)
        void refresh()
        notify(`${t.name} was created. Now set where it posts, then its deductions.`)
      }} />
  )
}

function TypesTab({ lists, onNotice }: { lists: LoanSetupLists | undefined; onNotice: (m: string) => void }) {
  const qc = useQueryClient()
  const { data, error, isLoading } = useQuery({ queryKey: ['loan-setup-types'], queryFn: getLoanSetupTypes })
  const [editingCode, setEditingCode] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [justMade, setJustMade] = useState(false) // the type open was created in this pop-up and is still being set up
  const [startPane, setStartPane] = useState<Pane>('setup')
  // the open type as the list has it now, so its steps follow every change made on them
  const editing = editingCode == null ? null : (data ?? []).find((t) => t.code === editingCode) ?? null
  // a type opens on the step it still needs
  const open = (t: LoanSetupType) => { setStartPane(stepNeeded(t) ?? 'setup'); setEditingCode(t.code) }
  const [q, setQ] = useState('')
  const [showOff, setShowOff] = useState(true)
  const unit = (id: number | null) => lists?.termUnits.find((u) => u.id === id)?.name ?? ''
  const close = () => { setEditingCode(null); setCreating(false); setJustMade(false); void qc.invalidateQueries({ queryKey: ['loan-types'] }) }

  // a type made in the New loan type window shows in this list at once
  useEffect(() => onLoanTypesSaved(() => { for (const k of ['loan-setup-types', 'loan-types', 'audit-log']) void qc.invalidateQueries({ queryKey: [k] }) }), [qc])

  const rows = useMemo(() => {
    const f = q.trim().toLowerCase()
    return (data ?? []).filter((t) => (showOff || !t.disabled) && (!f || t.name.toLowerCase().includes(f)))
  }, [data, q, showOff])
  const counts = useMemo(() => {
    const all = data ?? []
    const setup = all.filter((t) => !t.disabled && stillNeeded(t) != null)
    return {
      active: all.filter((t) => !t.disabled && !t.unavailable && stillNeeded(t) == null).length, setup: setup.length,
      pending: all.filter((t) => !t.disabled && t.unavailable && stillNeeded(t) == null).length, off: all.filter((t) => t.disabled).length,
    }
  }, [data])
  const onKey = (e: KeyboardEvent, t: LoanSetupType) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(t) }

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <SearchField value={q} onChange={setQ} placeholder="Search loan types" />
        <FormControlLabel control={<Switch size="small" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} />} label={<Typography>Show disabled</Typography>} />
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<FiPlus />} onClick={() => { if (!openNewLoanTypeWindow()) setCreating(true) }}>New loan type</Button>
      </Box>
      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{(error as Error).message}</Alert>}
      <Surface>
        <Box sx={(t) => ({ overflow: 'auto', ...listTable(t) })}>
          <Table size="small" aria-label="Loan types">
            <TableHead><TableRow>
              <TableCell>Loan type</TableCell><TableCell>Term</TableCell><TableCell align="right">Interest</TableCell><TableCell align="right">Penalty</TableCell><TableCell align="right">Service fee</TableCell>
              <TableCell align="right">Co-makers</TableCell><TableCell align="right">Loans</TableCell><TableCell>Status</TableCell><TableCell width={32} />
            </TableRow></TableHead>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={9} sx={{ borderBottom: 0 }}><Loading what="the loan types" /></TableCell></TableRow>}
              {rows.map((t) => (
                <TableRow key={t.code} hover tabIndex={0} onClick={() => open(t)} onKeyDown={(e) => onKey(e, t)} aria-label={`Edit ${t.name}`}
                  sx={{ cursor: 'pointer', '& .MuiTableCell-root': { color: t.disabled ? 'text.secondary' : undefined }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
                  <TableCell>
                    <Typography variant="subtitle2" component="p" sx={{ lineHeight: 1.3 }}>{t.name}</Typography>
                  </TableCell>
                  <TableCell sx={num}>{t.terms == null ? '—' : `${t.terms} ${unit(t.termUnit).toLowerCase()}`}</TableCell>
                  <TableCell align="right" sx={num}>{pct(t.interestRate)}</TableCell>
                  <TableCell align="right" sx={num}>{pct(t.penaltyRate)}</TableCell>
                  <TableCell align="right" sx={num}>{pct(t.serviceFeeRate)}</TableCell>
                  <TableCell align="right" sx={num}>{t.minCoMakers ?? '—'}</TableCell>
                  <TableCell align="right" sx={num}>{t.loans.toLocaleString()}</TableCell>
                  <TableCell>
                    {t.disabled ? <Dot color="grey">Disabled</Dot>
                      : stillNeeded(t) ? <Tooltip title={stillNeeded(t)}><span><Dot color="warning">Needs setup</Dot></span></Tooltip>
                      : t.unavailable ? <Tooltip title={t.unavailable}><span><Dot color="warning">Not in application screen</Dot></span></Tooltip>
                      : <Dot color="success">Active</Dot>}
                  </TableCell>
                  <TableCell sx={{ color: 'text.disabled' }}><FiChevronRight aria-hidden /></TableCell>
                </TableRow>
              ))}
              {!isLoading && rows.length === 0 && <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4, color: 'text.secondary' }}>No loan type matches.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </Box>
      </Surface>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.25, px: 0.5 }}>
        {counts.active} active{counts.setup > 0 ? ` · ${counts.setup} need setup` : ''} · {counts.pending} not yet in the application screen · {counts.off} disabled. A change applies to new applications; loans already made keep the setup they were made with.
      </Typography>
      <TypeDialog adding={creating || justMade} editing={editing} creating={creating} startPane={startPane} types={data ?? []} lists={lists} onClose={close}
        onDone={(m) => {
          // '' refreshes the open type's steps without closing (the net proceeds line was added)
          if (m) { close(); onNotice(m) }
          void qc.invalidateQueries({ queryKey: ['loan-setup-types'] }); void qc.invalidateQueries({ queryKey: ['loan-type-deductions'] }); void qc.invalidateQueries({ queryKey: ['audit-log'] })
        }}
        onCreated={(made) => {
          // the new type stays open and moves on to its ledger accounts
          qc.setQueryData<LoanSetupType[]>(['loan-setup-types'], (all) => [...(all ?? []), made])
          void qc.invalidateQueries({ queryKey: ['loan-setup-types'] }); void qc.invalidateQueries({ queryKey: ['audit-log'] })
          setCreating(false); setJustMade(true); setStartPane('coa'); setEditingCode(made.code)
          onNotice(`${made.name} was created. Now set where it posts, then its deductions.`)
        }} />
    </>
  )
}

/** Loan purposes and collateral types: a name each (purposes also belong to a loan class). Unused entries can be deleted. */
/** What a collateral type is: it decides whether a loan counts as secured and the most it may be of the collateral's value (CDA MC 2024-07). */
const COLLATERAL_KINDS: { id: CollateralKind; name: string }[] = [
  { id: 'REAL_ESTATE', name: 'Real estate (loan up to 80% of value)' },
  { id: 'CHATTEL', name: 'Chattel, vehicle or other property (up to 50%)' },
  { id: 'DEPOSIT', name: 'Deposit or share capital (hold-out)' },
  { id: 'OTHER', name: 'Other security' },
  { id: 'SALARY', name: 'Salary (not security)' },
  { id: 'NONE', name: 'None (not security)' },
]
const kindName = (k: CollateralKind | null) => COLLATERAL_KINDS.find((c) => c.id === k)?.name.replace(/ \(.*\)$/, '') ?? ''

function NamedTab({ kind, noun, lists, onNotice }: { kind: 'purposes' | 'collateral-types'; noun: string; lists: LoanSetupLists | undefined; onNotice: (m: string) => void }) {
  const qc = useQueryClient()
  const { data, error, isLoading } = useQuery({ queryKey: ['loan-setup', kind], queryFn: kind === 'purposes' ? getSetupPurposes : getSetupCollateral })
  const [row, setRow] = useState<SetupNamed | 'new' | null>(null)
  const [deleting, setDeleting] = useState<SetupNamed | null>(null)
  const [name, setName] = useState('')
  const [cls, setCls] = useState<number>(1)
  const [what, setWhat] = useState<CollateralKind | ''>('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const className = (id: number | null) => lists?.loanClasses.find((c) => c.id === id)?.name ?? ''
  const open = (r: SetupNamed | 'new') => { setRow(r); setName(r === 'new' ? '' : r.name); setCls(r === 'new' ? 1 : r.loanClass ?? 1); setWhat(r === 'new' ? '' : r.kind ?? '') }
  const done = (m: string) => { setRow(null); setDeleting(null); onNotice(m); void qc.invalidateQueries({ queryKey: ['loan-setup', kind] }); void qc.invalidateQueries({ queryKey: ['audit-log'] }) }
  const run = async (f: () => Promise<unknown>, message: string) => {
    setBusy(true)
    try { await f(); done(message) } catch (e) { notifyError((e as Error).message) } finally { setBusy(false) }
  }
  const rows = (data ?? []).filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <SearchField value={q} onChange={setQ} placeholder={`Search ${noun}s`} />
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<FiPlus />} onClick={() => open('new')}>Add {noun}</Button>
      </Box>
      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{(error as Error).message}</Alert>}
      <Surface>
        <Box sx={(t) => ({ overflow: 'auto', ...listTable(t) })}>
          <Table size="small" aria-label={noun}>
            <TableHead><TableRow><TableCell>Name</TableCell>{kind === 'purposes' ? <TableCell>Loan class</TableCell> : <TableCell>Kind</TableCell>}<TableCell align="right">Used by loans</TableCell><TableCell /></TableRow></TableHead>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={4} sx={{ borderBottom: 0 }}><Loading what="the list" /></TableCell></TableRow>}
              {rows.map((r) => (
                <TableRow key={r.id} hover>
                  <TableCell sx={{ fontWeight: 500 }}>{r.name}</TableCell>
                  {kind === 'purposes' ? <TableCell>{className(r.loanClass)}</TableCell> : <TableCell>{kindName(r.kind)}</TableCell>}
                  <TableCell align="right" sx={num}>{r.uses.toLocaleString()}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <Button size="small" onClick={() => open(r)}>{kind === 'purposes' ? 'Rename' : 'Change'}</Button>
                    <Tooltip title={r.uses > 0 ? 'Loans use this, so it cannot be deleted' : ''}>
                      <span><Button size="small" color="error" disabled={r.uses > 0} onClick={() => { setDeleting(r) }}>Delete</Button></span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              {!isLoading && rows.length === 0 && <TableRow><TableCell colSpan={4} align="center" sx={{ py: 4, color: 'text.secondary' }}>Nothing matches.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </Box>
      </Surface>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.25, px: 0.5 }}>Entries that loans use can be renamed but not deleted.</Typography>
      <ReasonDialog
        open={row != null} noReason={row === 'new'} title={row === 'new' ? `Add ${noun}` : `${kind === 'purposes' ? 'Rename' : 'Change'} ${noun}`} confirm="Save" busy={busy} error={null} canSubmit={name.trim() !== '' && (kind === 'purposes' || what !== '')}
        onCancel={() => setRow(null)}
        onConfirm={(reason) => void run(() => saveSetupNamed(kind, row === 'new' || row == null ? null : row.id, { name, loanClass: kind === 'purposes' ? cls : null, reason, kind: kind === 'purposes' || what === '' ? null : what }), `${name} was saved`)}
      >
        <TextField autoFocus required label="Name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 45 } }} />
        {kind === 'purposes' && (
          <TextField select label="Loan class" value={cls} onChange={(e) => setCls(Number(e.target.value))}>
            {lists?.loanClasses.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </TextField>
        )}
        {kind === 'collateral-types' && (
          <TextField select required label="Kind" value={what} onChange={(e) => setWhat(e.target.value as CollateralKind)}>
            {COLLATERAL_KINDS.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </TextField>
        )}
      </ReasonDialog>
      <ReasonDialog
        open={deleting != null} title={`Delete ${deleting?.name ?? ''}?`} intro="This cannot be undone." confirm="Delete" danger busy={busy} error={null}
        onCancel={() => setDeleting(null)} onConfirm={(reason) => deleting && void run(() => deleteSetupNamed(kind, deleting.id, reason), `${deleting.name} was deleted`)}
      />
    </>
  )
}

/**
 * Which savings, time deposit and share capital types a co-maker's agreed amount may be held on, and which one the loan application suggests first. A type
 * switched off is not offered for new holds; holds already placed stay.
 */
function HoldsTab({ onNotice }: { onNotice: (m: string) => void }) {
  const qc = useQueryClient()
  const { data, error, isLoading } = useQuery({ queryKey: ['hold-setup'], queryFn: getHoldSetup })
  const [ask, setAsk] = useState<{ row: HoldSetupRow; what: 'allow' | 'forbid' | 'default' } | null>(null)
  const [busy, setBusy] = useState(false)
  const open = (row: HoldSetupRow, what: 'allow' | 'forbid' | 'default') => { setAsk({ row, what }) }
  const submit = async (reason: string) => {
    if (!ask) return
    setBusy(true)
    try {
      if (ask.what === 'default') await setHoldDefault(ask.row.slc, ask.row.slt, reason)
      else await setHoldable(ask.row.slc, ask.row.slt, ask.what === 'allow', reason)
      onNotice(ask.what === 'default' ? `${ask.row.name} is now suggested first` : `${ask.row.name} ${ask.what === 'allow' ? 'can now' : 'can no longer'} take holds`)
      setAsk(null)
      void qc.invalidateQueries({ queryKey: ['hold-setup'] })
      void qc.invalidateQueries({ queryKey: ['comaker-accounts'] })
      void qc.invalidateQueries({ queryKey: ['audit-log'] })
    } catch (e) {
      notifyError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const groups = useMemo(() => {
    const m = new Map<string, HoldSetupRow[]>()
    for (const r of data ?? []) m.set(r.group, [...(m.get(r.group) ?? []), r])
    return [...m.entries()]
  }, [data])
  return (
    <>
      <AboutNote sx={{ mb: 2, px: 0.5 }}>
        When a co-maker agrees to cover an amount, it is held on one of their accounts and cannot be withdrawn. Choose the deposit types that can take such a hold, and the one suggested first.
        Holds already placed on a type stay when it is switched off.
      </AboutNote>
      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{(error as Error).message}</Alert>}
      {isLoading && <Loading what="the hold settings" />}
      {groups.map(([group, rows]) => (
        <Box key={group} sx={{ mb: 2.5 }}>
          <SectionLabel>{group}</SectionLabel>
          <Surface label={group}>
            {rows.map((r, i) => (
              <Box key={`${r.slc}-${r.slt}`} sx={(t) => ({ display: 'flex', alignItems: 'center', gap: 2, px: 2, py: 1.25, borderTop: i ? `0.5px solid ${t.palette.divider}` : 0 })}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="h6" component="p" sx={{ fontWeight: 500 }}>{r.name}</Typography>
                  <Typography variant="body2" color="text.secondary">{r.holds.toLocaleString()} {r.holds === 1 ? 'hold' : 'holds'} now</Typography>
                </Box>
                {r.isDefault ? (
                  <Box sx={(t) => ({ px: 1.25, py: 0.4, borderRadius: '999px', fontSize: 12, fontWeight: 600, color: t.palette.primary.main, bgcolor: alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.22 : 0.12) })}>Suggested first</Box>
                ) : (
                  <Button size="small" disabled={!r.holdable} onClick={() => open(r, 'default')}>Suggest first</Button>
                )}
                <Switch checked={r.holdable} onChange={() => open(r, r.holdable ? 'forbid' : 'allow')} slotProps={{ input: { 'aria-label': `${r.name} can be held` } }} />
              </Box>
            ))}
          </Surface>
        </Box>
      ))}
      <ReasonDialog
        open={ask != null} busy={busy} error={null} confirm="Save" onCancel={() => setAsk(null)} onConfirm={(r) => void submit(r)}
        title={ask?.what === 'default' ? `Suggest ${ask.row.name} first` : ask?.what === 'allow' ? `Allow holds on ${ask?.row.name}` : `Stop holds on ${ask?.row.name ?? ''}`}
      />
    </>
  )
}

const TABS = [
  { value: 'types', label: 'Loan types' },
  { value: 'amortization', label: 'Amortization' },
  { value: 'purposes', label: 'Purposes' },
  { value: 'collateral', label: 'Collateral' },
  { value: 'holds', label: 'Co-maker holds' },
] as const
type Tab = (typeof TABS)[number]['value']

/** Loan setup for administrators: loan types and the lists clerks choose from. Every change is audited. */
export default function LoanSetupPage({ initialTab = 'types', fullHeight = false }: { initialTab?: Tab; fullHeight?: boolean }) {
  const me = useMe()
  const [tab, setTab] = useState<Tab>(initialTab)
  const lists = useQuery({ queryKey: ['loan-setup-lists'], queryFn: getLoanSetupLists, enabled: me.admin, staleTime: 5 * 60_000 })
  return (
    <Box component="main" sx={(t) => ({ minHeight: fullHeight ? '100%' : 'calc(100dvh - 44px)', p: { xs: 2, md: 3 }, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
        {!fullHeight && (<PageTitle title="Loan Setup">The loan products and the lists behind the loan application. Each change asks for a reason and is kept in the audit log.</PageTitle>)}
        {!me.admin ? <Alert severity="info">Only administrators can change the loan setup.</Alert> : (
          <>
            <Box sx={{ mb: 2.5 }}><Segmented label="Loan setup sections" value={tab} onChange={setTab} options={[...TABS]} /></Box>
            <Box key={tab} sx={{
              animation: 'loanSetupIn 240ms cubic-bezier(.2,.8,.2,1) both', '@keyframes loanSetupIn': { from: { opacity: 0, transform: 'translateY(5px)' }, to: { opacity: 1, transform: 'none' } },
              ...REDUCED_MOTION,
            }}>
              {tab === 'types' && <TypesTab lists={lists.data} onNotice={notify} />}
              {tab === 'amortization' && <AmortizationTab lists={lists.data} />}
              {tab === 'purposes' && <NamedTab kind="purposes" noun="loan purpose" lists={lists.data} onNotice={notify} />}
              {tab === 'collateral' && <NamedTab kind="collateral-types" noun="collateral type" lists={lists.data} onNotice={notify} />}
              {tab === 'holds' && <HoldsTab onNotice={notify} />}
            </Box>
          </>
        )}
      </Box>
    </Box>
  )
}

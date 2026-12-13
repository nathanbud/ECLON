import { Box, Button, MenuItem, TextField, Typography } from '@mui/material'
import { Alert } from './ui/Alert'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { getAmortKinds, previewAmortization, type AmortKind, type AmortTry, type LoanSetupLists } from './api'
import { workedExample } from './amortExample'
import { AboutNote, Dot, listTable, SectionLabel, Surface } from './appleUi'
import MoneyField from './MoneyField'
import { money } from './ui/format'
import { RADIUS, SURFACE_RADIUS } from './theme'
import { BusyArea, Loading } from './ui/Loading'

const day = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
const today = () => new Date().toLocaleDateString('en-CA')

// the payment modes each kind can schedule so far (paymentmode ids)
const MODES: Record<number, number[]> = { 1: [4, 5, 9], 3: [4, 5, 6, 9] }

/**
 * The formulas of the kinds the program works out, written as LoanSchedule computes them (DIMINISHING 1, ANNUITY 3), with what each term means.
 * Amounts are rounded to the centavo on every row; the last payment clears whatever balance is left.
 */
const FORMULAS: Record<number, { summary: string; code: string; terms: [string, string][] }> = {
  1: {
    summary: 'The same principal every payment; interest is on what is still owed, so each payment is smaller than the one before.',
    code: [
      'principal = amount ÷ n                      (the last payment: whatever is left)',
      'interest  = balance × rate × days ÷ 36,500',
      'payment   = principal + interest',
    ].join('\n'),
    terms: [
      ['amount', 'the loan released'],
      ['n', 'the number of payments (the term ÷ months per payment)'],
      ['balance', 'the principal still owed before this payment'],
      ['rate', 'the yearly interest rate in percent, for example 12'],
      ['days', 'the real days from the last due date (or the release) to this one'],
      ['36,500', '365 days × 100, because the rate is a percent'],
    ],
  },
  3: {
    summary: 'The same total payment every time; the interest part shrinks as the balance falls, so the principal part grows.',
    code: [
      'r         = rate × 30 × months per payment ÷ 36,500',
      'payment   = amount × r ÷ (1 − (1 + r)^−n)',
      'interest  = balance × r                     (Interest days: 30 days a month)',
      '          = balance × rate × days ÷ 36,500  (Interest days: real days)',
      'principal = payment − interest              (the last payment: whatever is left)',
    ].join('\n'),
    terms: [
      ['amount', 'the loan released'],
      ['n', 'the number of payments (the term ÷ months per payment)'],
      ['r', 'the interest rate for one payment period, counting 30 days a month'],
      ['rate', 'the yearly interest rate in percent, for example 12'],
      ['balance', 'the principal still owed before this payment'],
      ['days', 'the real days from the last due date (or the release) to this one'],
      ['36,500', '365 days × 100, because the rate is a percent'],
    ],
  },
}

const MONO = 'ui-monospace, Consolas, monospace'
/** A formula, set in a monospaced block so its parts line up, and the meaning of each term under it. */
function Formula({ f, name }: { f: (typeof FORMULAS)[number]; name: string }) {
  return (
    <Box sx={{ mt: 1 }}>
      <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.45 }}>{f.summary}</Typography>
      <Box component="pre" aria-label={`${name} formula`} sx={(t) => ({
        m: 0, mt: 1, p: 1.25, overflowX: 'auto', typography: 'caption', lineHeight: 1.6, whiteSpace: 'pre', fontFamily: MONO,
        border: '1px solid', borderColor: 'divider', borderRadius: `${RADIUS}px`, bgcolor: t.palette.action.hover, color: 'text.primary',
      })}><code>{f.code}</code></Box>
      <Box component="dl" aria-label={`What the terms of the ${name} formula mean`} sx={{ m: 0, mt: 1, display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 1.5, rowGap: 0.25 }}>
        {f.terms.map(([term, meaning]) => (
          <Box key={term} sx={{ display: 'contents' }}>
            <Typography component="dt" variant="body2" sx={{ fontFamily: MONO }}>{term}</Typography>
            <Typography component="dd" variant="body2" color="text.secondary" sx={{ m: 0 }}>{meaning}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

function KindRow({ k, first }: { k: AmortKind; first: boolean }) {
  const f = k.supported ? FORMULAS[k.id] : undefined
  return (
    <Box sx={(t) => ({ px: 2, py: 1.5, borderTop: first ? 0 : `0.5px solid ${t.palette.divider}` })}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 0.5 }}>
        <Typography variant="h6" component="p" sx={{ flex: 1 }}>{k.name}</Typography>
        {k.supported ? <Dot color="success">Mapped</Dot> : <Dot color="grey">Not mapped</Dot>}
      </Box>
      {f ? <Formula f={f} name={k.name} /> : <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.45 }}>{k.formula}</Typography>}
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
        {k.loans.toLocaleString()} {k.loans === 1 ? 'loan' : 'loans'}
        {k.types.length > 0 ? ` · loan types: ${k.types.join(', ')}` : ' · no loan type uses it'}
      </Typography>
    </Box>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={(t) => ({ p: 1.25, borderRadius: `${SURFACE_RADIUS}px`, bgcolor: t.palette.mode === 'dark' ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.04)' })}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="h5" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  )
}

/** The amortization kinds explained, and a calculator that gives the schedule the loan application would. Nothing is saved. */
export default function AmortizationTab({ lists }: { lists: LoanSetupLists | undefined }) {
  const kinds = useQuery({ queryKey: ['amort-kinds'], queryFn: getAmortKinds, staleTime: 60_000 })
  const mapped = useMemo(() => (kinds.data ?? []).filter((k) => k.supported), [kinds.data])

  const [kind, setKind] = useState(3)
  const [amount, setAmount] = useState('100000.00')
  const [term, setTerm] = useState('12')
  const [unit, setUnit] = useState<'months' | 'years'>('months')
  const [mode, setMode] = useState(4)
  const [rate, setRate] = useState('10')
  const [dayCount, setDayCount] = useState(1)
  const [release, setRelease] = useState(today())
  const [all, setAll] = useState(false)

  const modes = (lists?.paymentModes ?? []).filter((m) => (MODES[kind] ?? []).includes(m.id))
  const termMonths = Number(term) * (unit === 'years' ? 12 : 1)
  const valid = Number(amount) > 0 && Number.isInteger(Number(term)) && termMonths >= 1 && termMonths <= 600 && rate !== '' && Number(rate) >= 0 && Number(rate) <= 100 && (MODES[kind] ?? []).includes(mode)
  const wanted: AmortTry = { kind, amount: Number(amount), termMonths, paymentMode: mode, ratePercent: Number(rate), release: release || null, dayCount: kind === 3 ? dayCount : null }

  // wait a moment after typing so the server is asked once, not on every key
  const [asked, setAsked] = useState(wanted)
  const signature = JSON.stringify(wanted)
  useEffect(() => { const h = window.setTimeout(() => setAsked(JSON.parse(signature) as AmortTry), 300); return () => window.clearTimeout(h) }, [signature])

  const preview = useQuery({ queryKey: ['amort-preview', asked], queryFn: () => previewAmortization(asked), enabled: valid, placeholderData: keepPreviousData, retry: false })
  const rows = preview.data?.rows.slice(1) ?? []
  const example = preview.data ? workedExample(asked, preview.data) : null
  const shown = all || rows.length <= 7 ? rows : [...rows.slice(0, 5), ...rows.slice(-1)]

  return (
    <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1.05fr)' }, alignItems: 'start' }}>
      <Box>
        <SectionLabel>Kinds</SectionLabel>
        <Surface label="Amortization kinds">
          {kinds.isLoading && <Loading what="the amortization methods" />}
          {kinds.data?.map((k, i) => <KindRow key={k.id} k={k} first={i === 0} />)}
        </Surface>
        <AboutNote sx={{ mt: 1.25, px: 0.5 }}>
          The formulas are part of the program and are checked against thousands of real schedules, so they cannot be edited here. Pick the kind for a loan type in its Term section.
        </AboutNote>
      </Box>

      <Box>
        <SectionLabel>Try a schedule</SectionLabel>
        <Surface label="Schedule calculator">
          <Box sx={{ p: 2 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1.25 }}>
              <TextField select size="small" label="Kind" value={kind} onChange={(e) => { const k = Number(e.target.value); setKind(k); if (!(MODES[k] ?? []).includes(mode)) setMode(4) }}>
                {mapped.map((k) => <MenuItem key={k.id} value={k.id}>{k.name}</MenuItem>)}
              </TextField>
              <MoneyField size="small" label="Amount" value={amount} onValueChange={setAmount} sx={{ gridColumn: 'span 2' }} />
              <TextField size="small" type="number" label="Term" value={term} onChange={(e) => setTerm(e.target.value)} slotProps={{ htmlInput: { min: 1 } }} />
              <TextField select size="small" label="Counted in" value={unit} onChange={(e) => setUnit(e.target.value as 'months' | 'years')}>
                <MenuItem value="months">Months</MenuItem><MenuItem value="years">Years</MenuItem>
              </TextField>
              <TextField select size="small" label="Paid" value={mode} onChange={(e) => setMode(Number(e.target.value))}>
                {modes.map((m) => <MenuItem key={m.id} value={m.id}>{m.name}</MenuItem>)}
              </TextField>
              <TextField size="small" type="number" label="Interest (a year)" value={rate} onChange={(e) => setRate(e.target.value)} slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 }, input: { endAdornment: <Typography color="text.secondary">%</Typography> } }} />
              <TextField select size="small" label="Interest days" value={dayCount} disabled={kind !== 3} onChange={(e) => setDayCount(Number(e.target.value))}>
                <MenuItem value={1}>30 days a month</MenuItem><MenuItem value={2}>Real days</MenuItem>
              </TextField>
              <TextField size="small" type="date" label="Released" value={release} onChange={(e) => setRelease(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            </Box>

            {preview.error && <Alert severity="warning" sx={{ mt: 1.5, py: 0 }}>{(preview.error as Error).message}</Alert>}
            {valid && preview.data && (
              <BusyArea busy={preview.isFetching} label="Working out the schedule" sx={{ mt: 2 }}><Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 1, mb: 1.5 }}>
                  <Stat label={kind === 3 ? 'Payment' : 'First payment'} value={money(preview.data.payment)} />
                  <Stat label="Payments" value={String(preview.data.payments)} />
                  <Stat label="Total interest" value={money(preview.data.totalInterest)} />
                  <Stat label="Total paid" value={money(preview.data.totalPaid)} />
                </Box>
                {example && (
                  <Box sx={{ mb: 1.5 }}>
                    <Typography variant="overline" component="h3" color="text.secondary">The formula with these values, first payment</Typography>
                    <Box component="pre" aria-label="The formula with these values" sx={(t) => ({
                      m: 0, mt: 0.5, p: 1.25, overflowX: 'auto', typography: 'caption', lineHeight: 1.6, whiteSpace: 'pre', fontFamily: MONO,
                      border: '1px solid', borderColor: 'divider', borderRadius: `${RADIUS}px`, bgcolor: t.palette.action.hover, color: 'text.primary',
                    })}><code>{example}</code></Box>
                  </Box>
                )}
                <Box sx={(t) => ({ ...listTable(t), maxHeight: all ? 260 : 'none', overflow: 'auto', '& table': { width: '100%', borderCollapse: 'collapse' }, '& td, & th': { px: 1, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontSize: 12 }, '& th': { py: 0.6, fontSize: 11, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: t.palette.text.secondary, borderBottom: `0.5px solid ${t.palette.divider}` }, '& td': { py: 0.4 } })}>
                  <table>
                    <thead><tr><Box component="th" sx={{ textAlign: 'left !important' }}>Due</Box><th>Principal</th><th>Interest</th><th>Balance</th></tr></thead>
                    <tbody>
                      {shown.map((r, i) => (
                        <tr key={r.dueDate + i}>
                          <Box component="td" sx={{ textAlign: 'left !important', py: 0.4 }}>{day(r.dueDate)}</Box>
                          <td>{money(r.principalDue)}</td><td>{money(r.interestDue)}</td><td>{money(r.principalBalance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Box>
                {rows.length > 7 && <Button size="small" onClick={() => setAll((a) => !a)} sx={{ mt: 0.5 }}>{all ? 'Show fewer' : `Show all ${rows.length} payments`}</Button>}
              </Box></BusyArea>
            )}
            {!valid && <Typography color="text.secondary" sx={{ mt: 2 }}>Fill in the amount, term, how it is paid and the rate to see the schedule.</Typography>}
          </Box>
        </Surface>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.25, px: 0.5 }}>This is the schedule the loan application would build. Nothing is saved.</Typography>
      </Box>
    </Box>
  )
}

import { alpha, Autocomplete, Box, Button, Chip, InputAdornment, MenuItem, TextField, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, Typography } from '@mui/material'
import { FiInfo, FiSearch } from 'react-icons/fi'
import { Alert } from './ui/Alert'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { getCoMakerAccounts, getLoans, getMember, getSavings, getShares, getTimeDeposits, searchMembers, type Member } from './api'
import { displayName, memberNo, statusOf } from './clients'
import { money } from './FoTransactionForm'
import MoneyField from './MoneyField'
import { useReceivables } from './profile/Receivables'
import { Loading } from './ui/Loading'
import { SURFACE_RADIUS } from './theme'
import { featureOn, useFeaturesOff } from './ui/features'
import { tabular } from './ui/format'

const num = tabular

/** What the member has on hold on their share capital, savings and time deposits, and what is left free. */
function HoldsTab({ branchCode, clientId }: { branchCode: number; clientId: number }) {
  const off = useFeaturesOff()
  const shares = useQuery({ queryKey: ['member-shares', branchCode, clientId], queryFn: () => getShares(branchCode, clientId), staleTime: 60_000 })
  const savings = useQuery({ queryKey: ['member-savings', branchCode, clientId], queryFn: () => getSavings(branchCode, clientId), staleTime: 60_000, enabled: featureOn(off, 'savings') })
  const deposits = useQuery({ queryKey: ['member-time-deposits', branchCode, clientId, false], queryFn: () => getTimeDeposits(branchCode, clientId, false), staleTime: 60_000, enabled: featureOn(off, 'timedeposits') })
  if (shares.isLoading || savings.isLoading || deposits.isLoading) return <Loading what="what is on hold" />
  // a total that leaves out the accounts that did not load would read as less on hold than there is
  const error = shares.error ?? savings.error ?? deposits.error
  if (error) return <Alert severity="info">{(error as Error).message}</Alert>
  const free = (balance: number, held: number) => Math.max(0, balance - held)
  const groups = [
    { name: 'Share capital', rows: (shares.data?.accounts ?? []).filter((a) => a.statusName !== 'Closed')
      .map((a) => ({ key: `${a.typeCode}-${a.refNo}`, label: `${a.type ?? a.typeCode} · ${a.refNoText ?? a.refNo}`, balance: a.balance, held: a.held, available: free(a.balance, a.held) })) },
    { name: 'Savings', rows: (savings.data?.accounts ?? []).filter((a) => a.statusName !== 'Closed')
      .map((a) => ({ key: `${a.typeCode}-${a.refNo}`, label: `${a.type ?? a.typeCode} · ${a.refNoText ?? a.refNo}`, balance: a.balance, held: a.held, available: a.available })) },
    { name: 'Time deposits', rows: (deposits.data?.deposits ?? []).filter((d) => d.status === 'ACTIVE' || d.status === 'MATURED')
      .map((d) => ({ key: `${d.typeCode}-${d.refNo}`, label: `${d.type ?? d.typeCode} · ${d.certificate ?? d.refNo}`, balance: d.balance, held: d.held, available: free(d.balance, d.held) })) },
  ].filter((g) => g.rows.length > 0)
  if (groups.length === 0) return <Typography color="text.secondary">This member has no open share capital, savings or time deposits.</Typography>
  const total = groups.flatMap((g) => g.rows).reduce((sum, r) => sum + r.held, 0)
  return (
    <>
      <Typography sx={{ mb: 1, ...num }}>Total on hold <strong>{money(total)}</strong></Typography>
      <Table size="small" aria-label="Accounts and what is on hold">
        <TableHead><TableRow><TableCell>Account</TableCell><TableCell align="right">Balance</TableCell><TableCell align="right">On hold</TableCell><TableCell align="right">Available</TableCell></TableRow></TableHead>
        {groups.map((g) => (
          <TableBody key={g.name}>
            <TableRow><TableCell component="th" scope="rowgroup" colSpan={4}><Typography variant="overline" component="span" color="text.secondary">{g.name}</Typography></TableCell></TableRow>
            {g.rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell>{r.label}</TableCell>
                <TableCell align="right" sx={num}>{money(r.balance)}</TableCell>
                <TableCell align="right" sx={num}>{money(r.held)}</TableCell>
                <TableCell align="right" sx={num}>{money(r.available)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        ))}
      </Table>
    </>
  )
}

/** The member's other loans with a balance and what they owe apart from loans (the canteen), so the clerk sees what they already owe. */
function ExistingLoansTab({ branchCode, clientId }: { branchCode: number; clientId: number }) {
  return <><OtherDebt branchCode={branchCode} clientId={clientId} /><ExistingLoans branchCode={branchCode} clientId={clientId} /></>
}

function OtherDebt({ branchCode, clientId }: { branchCode: number; clientId: number }) {
  const { data, error } = useReceivables({ branchCode, clientId })
  // said, not hidden: a clerk who sees nothing here would read it as nothing owed
  if (error) return <Alert severity="info" sx={{ mb: 1 }}>What this member owes apart from loans could not be read: {(error as Error).message}</Alert>
  const owing = (data?.accounts ?? []).filter((a) => a.balance > 0)
  if (owing.length === 0) return null
  return <Typography sx={{ mb: 1, ...num }}>Also owes {owing.map((a, i) => <span key={`${a.typeCode}-${a.refNo}`}>{i > 0 && ', '}<strong>{money(a.balance)}</strong> on {a.type ?? `type ${a.typeCode}`}</span>)}</Typography>
}

function ExistingLoans({ branchCode, clientId }: { branchCode: number; clientId: number }) {
  const { data, error, isLoading } = useQuery({ queryKey: ['member-loans', branchCode, clientId, false], queryFn: () => getLoans(branchCode, clientId, false), staleTime: 60_000 })
  if (isLoading) return <Loading what="the collateral" />
  if (error) return <Alert severity="info">{(error as Error).message}</Alert>
  if (!data || data.loans.length === 0) return <Typography color="text.secondary">This member has no loans with a balance.</Typography>
  return (
    <>
      <Typography sx={{ mb: 1, ...num }}>Outstanding <strong>{money(data.totalOutstanding)}</strong>{data.totalPastDue > 0 && <> · past due <strong>{money(data.totalPastDue)}</strong></>}</Typography>
      <Table size="small" aria-label="Existing loans">
        <TableHead><TableRow><TableCell>Loan</TableCell><TableCell align="right">Outstanding</TableCell><TableCell align="right">Days late</TableCell></TableRow></TableHead>
        <TableBody>
          {data.loans.map((l) => (
            <TableRow key={`${l.typeCode}-${l.refNo}`}>
              <TableCell>{l.type ?? l.typeCode} #{l.refNo}</TableCell>
              <TableCell align="right" sx={num}>{money(l.outstanding)}</TableCell>
              <TableCell align="right" sx={num}>{l.daysPastDue > 0 ? l.daysPastDue : '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  )
}

export interface CoMakerHoldInput { amount: string; account: string } // account is "class/type/ref"

/**
 * The co-makers added so far, one row each: who they are, the account of theirs the agreed amount is held on, and the amount. An empty amount
 * means the co-maker signs without a hold. The hold is placed when the loan release is posted.
 */
export function CoMakerRows({ branchCode, applicant, ids, holds, onChange, onRemove }: {
  branchCode: number; applicant: number; ids: number[]; holds: Record<number, CoMakerHoldInput>
  onChange: (id: number, v: CoMakerHoldInput) => void; onRemove: (id: number) => void
}) {
  const members = useQueries({ queries: ids.map((id) => ({ queryKey: ['member', branchCode, id], queryFn: () => getMember(branchCode, id), staleTime: 60_000, retry: false })) })
  const accounts = useQueries({ queries: ids.map((id) => ({ queryKey: ['comaker-accounts', branchCode, id], queryFn: () => getCoMakerAccounts(branchCode, applicant, id), staleTime: 30_000, retry: false })) })
  if (ids.length === 0) return <Typography sx={{ mt: 1.25, display: 'flex', alignItems: 'center', gap: 1 }} color="text.secondary"><FiInfo size={16} aria-hidden />No co-makers yet. Search above to add one.</Typography>
  return (
    <Box sx={{ display: 'grid', gap: 1.25, mt: 1.25 }}>
      {ids.map((id, i) => {
        const m = members[i]?.data
        const list = accounts[i]?.data ?? []
        const st = m ? statusOf(m) : null
        const h = holds[id] ?? { amount: '', account: '' }
        // the type the administrator chose to suggest first (share capital to begin with) is where the hold goes unless the clerk picks another
        const def = list.find((x) => x.preferred) ?? list.find((x) => x.slc === 31) ?? list[0]
        const key = h.account || (def ? `${def.slc}/${def.slt}/${def.refNo}` : '')
        const acct = list.find((x) => `${x.slc}/${x.slt}/${x.refNo}` === key)
        const over = acct != null && Number(h.amount) > acct.available
        return (
          <Box key={id} sx={{ border: 1, borderColor: 'divider', borderRadius: `${SURFACE_RADIUS - 2}px`, p: 1.25 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="subtitle2" component="p" sx={{ flex: 1 }}>
                {members[i]?.isLoading ? `${id} …` : m ? `${displayName(m)} · ${id}` : `${id} · not a member`}
              </Typography>
              {st?.kind === 'default' && <Chip size="small" color="warning" variant="outlined" label="Not active" />}
              <Button size="small" color="inherit" onClick={() => onRemove(id)}>Remove</Button>
            </Box>
            {m && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 1, mt: 1 }}>
                <TextField size="small" select label="Hold on account" value={key} disabled={list.length === 0}
                  onChange={(e) => onChange(id, { ...h, account: e.target.value })}
                  helperText={list.length === 0 ? 'No active account that can take a hold' : acct ? `Free to hold: ${money(acct.available)}` : undefined}>
                  {list.map((x) => <MenuItem key={`${x.slc}/${x.slt}/${x.refNo}`} value={`${x.slc}/${x.slt}/${x.refNo}`}>{x.type ?? x.slt} · {x.refNo} · free {money(x.available)}</MenuItem>)}
                </TextField>
                <MoneyField size="small" label="Amount agreed" value={h.amount} disabled={list.length === 0} error={over}
                  helperText={over ? 'More than is free' : undefined} onValueChange={(v) => onChange(id, { ...h, account: key, amount: v })} />
              </Box>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

/** Search for a member by name or number and add them as a co-maker. The applicant and anyone already added are left out of the results. */
export function CoMakerPicker({ applicant, ids, onAdd }: { applicant: number; ids: number[]; onAdd: (id: number) => void }) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const h = setTimeout(() => setQ(text.trim()), 300)
    return () => clearTimeout(h)
  }, [text])
  const found = useQuery({ queryKey: ['comaker-search', q], queryFn: () => searchMembers(q, 0, 10), enabled: q.length >= 2 })
  const options = (found.data?.content ?? []).filter((m) => m.id.clientId !== applicant && !ids.includes(m.id.clientId))
  return (
    <Autocomplete<Member> size="small" fullWidth options={options} value={null} inputValue={text} filterOptions={(o) => o} loading={found.isFetching}
      getOptionLabel={(m) => `${displayName(m)} · ${memberNo(m.id)}`} isOptionEqualToValue={(a, b) => a.id.clientId === b.id.clientId}
      noOptionsText={q.length < 2 ? 'Type at least 2 letters of the name, or the member number' : 'No member found'}
      onInputChange={(_, v, reason) => { if (reason !== 'reset') setText(v) }}
      onChange={(_, m) => { if (m) { onAdd(m.id.clientId); setText(''); setQ('') } }}
      renderOption={({ key, ...props }, m) => (
        <li key={key} {...props}>
          <Box><Typography>{displayName(m)}</Typography>
            <Typography variant="body2" color="text.secondary">{memberNo(m.id)}{m.city ? ` · ${m.city}` : ''}</Typography></Box>
        </li>
      )}
      renderInput={(params) => (
        <TextField {...params} label="Search a member to add as co-maker"
          slotProps={{ ...params.slotProps, input: { ...params.slotProps.input, startAdornment: <InputAdornment position="start" sx={{ ml: 0.5 }}><FiSearch aria-hidden /></InputAdornment> } }} />
      )} />
  )
}

/** The right half of the loan profile: everything about the loan that is not its amount and term, one tab each. */
/**
 * tab / onTab let the form open a tab itself (the Collateral tab when it points at a missing collateral field); collateralRequired marks that
 * tab with *, and collateralMissing adds a red dot while something on it is still to be filled in.
 */
export default function LoanRelatedTabs({ branchCode, clientId, coMakers, collateral, tab: shown, onTab, collateralRequired, collateralMissing }: {
  branchCode: number; clientId: number; coMakers: ReactNode; collateral: ReactNode
  tab?: number; onTab?: (t: number) => void; collateralRequired?: boolean; collateralMissing?: boolean
}) {
  const [own, setOwn] = useState(0)
  const tab = shown ?? own
  const setTab = (t: number) => { setOwn(t); onTab?.(t) }
  const tabs: [string, ReactNode][] = [
    ['Co-makers', coMakers],
    ['Collateral', collateral],
    ['On hold', <HoldsTab key="h" branchCode={branchCode} clientId={clientId} />],
    ['Existing loans', <ExistingLoansTab key="l" branchCode={branchCode} clientId={clientId} />],
  ]
  return (
    <Box component="section" aria-label="Related to the loan" sx={{ minWidth: 0, pl: { md: 2 }, borderLeft: { md: 1 }, borderColor: { md: 'divider' }, minHeight: 240 }}>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons={false}
        // a pill whose open part is filled with the accent, as Segmented; still tabs to the keyboard and screen readers
        slotProps={{ indicator: { sx: { display: 'none' } } }}
        sx={(t) => ({ minHeight: 0, p: '3px', width: 'fit-content', maxWidth: '100%', borderRadius: `${SURFACE_RADIUS}px`, border: 1, borderColor: 'divider', bgcolor: alpha(t.palette.primary.main, 0.08),
          '& .MuiTab-root': { minHeight: 32, minWidth: 0, px: 1.75, py: 0, textTransform: 'none', borderRadius: `${SURFACE_RADIUS - 3}px` },
          '& .MuiTab-root.Mui-selected': { bgcolor: 'primary.main', color: 'primary.contrastText' } })}>
        {tabs.map(([label]) => (
          <Tab key={label} label={label === 'Collateral' && collateralRequired
            ? <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>Collateral *{collateralMissing && <Box component="span" aria-label="needs filling in" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'error.main' }} />}</Box>
            : label} />
        ))}
      </Tabs>
      <Box role="tabpanel" sx={{ pt: 1.75 }}>{tabs[tab][1]}</Box>
    </Box>
  )
}

import {
  Box, Button, Checkbox, Divider, IconButton, InputAdornment, ListSubheader, Menu, MenuItem, Switch, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Typography,
} from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import {
  FiArrowDownLeft, FiArrowUpRight, FiBook, FiBriefcase, FiCheck, FiChevronDown, FiChevronLeft, FiChevronRight, FiCreditCard, FiFilter, FiGlobe, FiGrid, FiInfo,
  FiMoreHorizontal, FiPercent, FiPieChart, FiRepeat, FiRotateCcw, FiSave, FiSearch,
} from 'react-icons/fi'
import { getUserTransactionTypes, type TransactionPermissions } from './api'
import { InfoTip } from './appleUi'
import { glass } from './glass'
import { RADIUS, SURFACE_RADIUS, tileFill, type Tint } from './theme'
import { Alert } from './ui/Alert'
import { Explained } from './ui/Explained'
import { LoadingBlock } from './ui/Loading'

type Row = TransactionPermissions['rows'][number]
const FIND = 'CAN_FIND', NEW = 'CAN_NEW'
const PAGE = 15

/** Each group of types (the old module number) has an icon and a colour, so a long list can be scanned by kind. */
const GROUP_LOOK: Record<string, { icon: ReactNode; tint: Tint }> = {
  Journals: { icon: <FiBook />, tint: 'indigo' },
  Vouchers: { icon: <FiArrowUpRight />, tint: 'orange' },
  Receipts: { icon: <FiArrowDownLeft />, tint: 'green' },
  'Cash transfers': { icon: <FiRepeat />, tint: 'teal' },
  Bank: { icon: <FiBriefcase />, tint: 'blue' },
  Dividends: { icon: <FiPieChart />, tint: 'purple' },
  'Refunds and rebates': { icon: <FiRotateCcw />, tint: 'purple' },
  'Interest and tax': { icon: <FiPercent />, tint: 'blue' },
  ATM: { icon: <FiCreditCard />, tint: 'blue' },
  Online: { icon: <FiGlobe />, tint: 'teal' },
}
const lookOf = (group: string) => GROUP_LOOK[group] ?? { icon: <FiGrid />, tint: 'gray' as Tint }

type Show = 'all' | 'used' | 'given' | 'none'
const SHOW_WORDS: Record<Show, string> = { all: 'All types', used: 'Used in this app', given: 'Given Find or New', none: 'Given neither' }

/** What a bulk or row action sets: both rights, Find alone, or neither. */
type Give = 'both' | 'find' | 'neither'
const GIVE_WORDS: Record<Give, string> = { both: 'Give Find and New', find: 'Give Find only', neither: 'Take away Find and New' }

/**
 * Settings > Users, a person's Transaction types tab (pics/design/transtype.png): what they may look up (Find) and make (New) of each type of
 * transaction, with search, a filter, bulk changes to the ticked rows, and where this application uses each type. Changes are kept with the window's
 * other edits (`change`) and saved together, audited.
 */
export default function TransactionTypesPanel({ username, changes, change, onSave, saving, pending }: {
  username: string
  /** Unsaved changes, keyed "code|column". */
  changes: Record<string, { allowed: boolean }>
  change: (code: number, column: string, from: boolean, allowed: boolean) => void
  onSave: () => void
  saving: boolean
  /** How many changes in the whole window wait to be saved. */
  pending: number
}) {
  const q = useQuery({ queryKey: ['user-transaction-types', username], queryFn: () => getUserTransactionTypes(username), staleTime: 60_000 })
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<Show>('all')
  const [group, setGroup] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [filterAt, setFilterAt] = useState<HTMLElement | null>(null)
  const [bulkAt, setBulkAt] = useState<HTMLElement | null>(null)
  const [rowMenu, setRowMenu] = useState<{ at: HTMLElement; row: Row } | null>(null)

  const data = q.data
  const fi = data ? data.keys.indexOf(FIND) : -1, ni = data ? data.keys.indexOf(NEW) : -1
  const was = (r: Row, i: number) => i >= 0 && r.allowed[i]
  const now = (r: Row, column: string, i: number) => changes[`${r.code}|${column}`]?.allowed ?? was(r, i)
  const groups = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.group))].sort(), [data])

  const shown = useMemo(() => {
    const words = search.trim().toLowerCase()
    return (data?.rows ?? []).filter((r) => {
      if (group && r.group !== group) return false
      if (words && !`${r.name} ${r.shortCode} ${r.code}`.toLowerCase().includes(words)) return false
      const given = now(r, FIND, fi) || now(r, NEW, ni)
      return show === 'all' || (show === 'used' ? !!r.usedIn : show === 'given' ? given : !given)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` reads changes and the column indexes, listed here
  }, [data, search, show, group, changes, fi, ni])

  if (q.isLoading || q.isError || !data) return <LoadingBlock q={q} what="the transaction type permissions" />
  if (data.rows.length === 0) return <Alert severity="info">This database has no transaction types.</Alert>

  const pages = Math.max(1, Math.ceil(shown.length / PAGE))
  const at = Math.min(page, pages - 1)
  const visible = shown.slice(at * PAGE, at * PAGE + PAGE)
  const live = data.canEdit
  const why = live ? '' : data.editNote ?? 'You cannot change this account.'
  const allPicked = visible.length > 0 && visible.every((r) => picked.has(r.code))
  const somePicked = visible.some((r) => picked.has(r.code))
  const filters = (show !== 'all' ? 1 : 0) + (group ? 1 : 0)

  const give = (rows: Row[], how: Give) => {
    for (const r of rows) {
      change(r.code, FIND, was(r, fi), how !== 'neither')
      change(r.code, NEW, was(r, ni), how === 'both')
    }
  }
  const togglePick = (code: number) => setPicked((p) => { const n = new Set(p); if (n.has(code)) n.delete(code); else n.add(code); return n })
  const pickPage = () => setPicked((p) => { const n = new Set(p); visible.forEach((r) => (allPicked ? n.delete(r.code) : n.add(r.code))); return n })
  const filterTo = (s: Show, g: string | null) => { setShow(s); setGroup(g); setPage(0); setFilterAt(null) }

  const rightCell = (r: Row, column: string, i: number, label: string) => {
    const changed = `${r.code}|${column}` in changes
    const id = `tt-${r.code}-${column}`
    return (
      <TableCell align="center" sx={{ bgcolor: changed ? 'action.selected' : undefined }}>
        <Explained id={id} why={why}>
          <Switch checked={now(r, column, i)} disabled={!live} onChange={(e) => change(r.code, column, was(r, i), e.target.checked)}
            slotProps={{ input: { 'aria-label': `${label}, ${r.name}`, 'aria-describedby': why ? id : undefined } }} />
        </Explained>
      </TableCell>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0 }}>
      {/* Title, with what the tab is for behind its ⓘ */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box aria-hidden sx={(t) => ({ width: 40, height: 40, borderRadius: `${SURFACE_RADIUS}px`, display: 'grid', placeItems: 'center', color: t.palette.primary.contrastText, bgcolor: 'primary.main', fontSize: 20 })}>
          <FiRepeat />
        </Box>
        <Typography variant="h5" component="h3">Transaction types</Typography>
        <InfoTip label="About transaction types">
          Which types of transaction this person may look up (Find) and make (New). The Front Office shows a tab only to those with Find on one of its
          types: Disbursements needs Find on Loan, Cash, Check Voucher or Misc Disbursement. A type marked “Not used by this app” has no effect here yet.
        </InfoTip>
      </Box>

      {/* Search, filter, bulk changes and save */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <TextField placeholder="Search transaction types" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} sx={{ flex: 1, minWidth: 220, maxWidth: 420 }}
          slotProps={{ htmlInput: { 'aria-label': 'Search transaction types' }, input: { startAdornment: <InputAdornment position="start"><FiSearch aria-hidden /></InputAdornment> } }} />
        <Button variant="outlined" startIcon={<FiFilter />} endIcon={<FiChevronDown />} onClick={(e) => setFilterAt(e.currentTarget)} aria-haspopup="menu">
          {filters ? `Filter · ${filters}` : 'Filter'}
        </Button>
        <Menu anchorEl={filterAt} open={!!filterAt} onClose={() => setFilterAt(null)}>
          <ListSubheader>Show</ListSubheader>
          {(Object.keys(SHOW_WORDS) as Show[]).map((s) => (
            <MenuItem key={s} selected={show === s} onClick={() => filterTo(s, group)}>
              <Box component="span" sx={{ width: 22, display: 'flex' }}>{show === s && <FiCheck aria-hidden />}</Box>{SHOW_WORDS[s]}
            </MenuItem>
          ))}
          <ListSubheader>Group</ListSubheader>
          {[null, ...groups].map((g) => (
            <MenuItem key={g ?? 'all'} selected={group === g} onClick={() => filterTo(show, g)}>
              <Box component="span" sx={{ width: 22, display: 'flex' }}>{group === g && <FiCheck aria-hidden />}</Box>{g ?? 'All groups'}
            </MenuItem>
          ))}
        </Menu>
        <Button variant="outlined" startIcon={<FiGrid />} endIcon={<FiChevronDown />} disabled={!live || picked.size === 0} onClick={(e) => setBulkAt(e.currentTarget)} aria-haspopup="menu">
          {picked.size ? `Bulk actions · ${picked.size}` : 'Bulk actions'}
        </Button>
        <Menu anchorEl={bulkAt} open={!!bulkAt} onClose={() => setBulkAt(null)}>
          {(Object.keys(GIVE_WORDS) as Give[]).map((g) => (
            <MenuItem key={g} onClick={() => { give(data.rows.filter((r) => picked.has(r.code)), g); setPicked(new Set()); setBulkAt(null) }}>{GIVE_WORDS[g]}</MenuItem>
          ))}
        </Menu>
        <Box sx={{ flex: 1 }} />
        {!live && <Typography variant="body2" color="text.secondary" role="status">{why}</Typography>}
        {live && <Button variant="contained" startIcon={<FiSave />} disabled={pending === 0 || saving} onClick={onSave}>{saving ? 'Saving…' : 'Save changes'}</Button>}
      </Box>

      <Box sx={(t) => ({ ...glass(t), overflow: 'hidden' })}>
        <Table size="small" aria-label="Transaction type permissions">
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <Checkbox checked={allPicked} indeterminate={somePicked && !allPicked} disabled={!live || visible.length === 0} onChange={pickPage}
                  slotProps={{ input: { 'aria-label': 'Select every type on this page' } }} />
              </TableCell>
              <TableCell>Transaction type</TableCell>
              <TableCell>Used in</TableCell>
              <TableCell align="center" sx={{ width: 96 }}>
                <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>Find<InfoTip label="About Find">May look up this type’s transactions, and see the Front Office tab that holds them.</InfoTip></Box>
              </TableCell>
              <TableCell align="center" sx={{ width: 96 }}>
                <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>New<InfoTip label="About New">May make this type of transaction, and approve or post its vouchers where the screen allows.</InfoTip></Box>
              </TableCell>
              <TableCell align="center" sx={{ width: 72 }}>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {visible.length === 0 && (
              <TableRow><TableCell colSpan={6} sx={{ py: 4, textAlign: 'center' }}><Typography color="text.secondary">No transaction types match.</Typography></TableCell></TableRow>
            )}
            {visible.map((r) => {
              const look = lookOf(r.group)
              return (
                <TableRow key={r.code} hover selected={picked.has(r.code)}>
                  <TableCell padding="checkbox">
                    <Checkbox checked={picked.has(r.code)} disabled={!live} onChange={() => togglePick(r.code)} slotProps={{ input: { 'aria-label': `Select ${r.name}` } }} />
                  </TableCell>
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                      <Box aria-hidden sx={{ width: 26, height: 26, flexShrink: 0, borderRadius: `${RADIUS}px`, display: 'grid', placeItems: 'center', color: 'common.white', bgcolor: tileFill[look.tint], fontSize: 15 }}>{look.icon}</Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle2" component="p" noWrap>{r.name}</Typography>
                        <Typography variant="caption" color="text.secondary" noWrap component="p">{r.shortCode ? `${r.shortCode} · ` : ''}{r.group} · type {r.code}</Typography>
                      </Box>
                    </Box>
                  </TableCell>
                  <TableCell>
                    {r.usedIn ? <Typography variant="body2">{r.usedIn}</Typography> : <Typography variant="body2" color="text.secondary">Not used by this app</Typography>}
                  </TableCell>
                  {rightCell(r, FIND, fi, 'Find')}
                  {rightCell(r, NEW, ni, 'New')}
                  <TableCell align="center">
                    <IconButton size="small" disabled={!live} aria-label={`More for ${r.name}`} aria-haspopup="menu" onClick={(e) => setRowMenu({ at: e.currentTarget, row: r })}><FiMoreHorizontal /></IconButton>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        <Menu anchorEl={rowMenu?.at} open={!!rowMenu} onClose={() => setRowMenu(null)}>
          {(Object.keys(GIVE_WORDS) as Give[]).map((g) => (
            <MenuItem key={g} onClick={() => { if (rowMenu) give([rowMenu.row], g); setRowMenu(null) }}>{GIVE_WORDS[g]}</MenuItem>
          ))}
        </Menu>
        <Divider />
        {/* Footer: the audit note, how many are shown and the pages */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1, flexWrap: 'wrap' }}>
          <Box aria-hidden sx={{ display: 'flex', color: 'primary.main' }}><FiInfo /></Box>
          <Typography variant="body2" sx={{ flex: 1 }}>Changes saved here are recorded in the audit log.</Typography>
          <Typography variant="body2" color="text.secondary" role="status">
            {shown.length === 0 ? 'None shown' : `Showing ${at * PAGE + 1}–${at * PAGE + visible.length} of ${shown.length}`}
          </Typography>
          <IconButton size="small" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}><FiChevronLeft /></IconButton>
          <Typography variant="body2" aria-label={`Page ${at + 1} of ${pages}`} sx={{ minWidth: 40, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{at + 1} / {pages}</Typography>
          <IconButton size="small" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><FiChevronRight /></IconButton>
        </Box>
      </Box>
    </Box>
  )
}

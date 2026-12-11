import { Box, Button, ButtonBase, Divider, IconButton, Link, List, ListItemButton, ListItemIcon, ListItemText, ListSubheader, Stack, TextField, Tooltip, Typography, alpha, type Theme } from '@mui/material'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { FiBarChart2, FiChevronRight, FiChevronsLeft, FiChevronsRight, FiPieChart } from 'react-icons/fi'
import { listReports, logExport, runReport, type ReportColumn, type ReportResult } from './api'
import type { View } from './Dashboard'
import { appBackground, glass } from './glass'
import { useMe } from './session'
import ReceivablesAging from './reports/ReceivablesAging'
import SlReconciliation from './reports/SlReconciliation'
import PortfolioAtRisk from './reports/PortfolioAtRisk'
import { AGING, byGroup, catalog, CATEGORIES, filterCatalog, OWN, PAR, RECONCILIATION, type Category, type Entry } from './reports/catalog'
import { notifyError } from './ui/notices'
import { DataGrid } from './ui/DataGrid'
import type { GridColumn } from './ui/gridRules'
import { Loading, LoadingBlock } from './ui/Loading'
import { EASE, ScreenTitle, SearchField, Segmented } from './appleUi'
import { REDUCED_MOTION } from './motion'
import { RADIUS, SURFACE_RADIUS, tileFill } from './theme'

type Row = (string | number | null)[]

/** A report's table in the app's data grid: sort, search, choose and resize columns, CSV of what is on screen, header and totals in view while it scrolls. */
function ResultTable({ r }: { r: ReportResult }) {
  const { columns: cols, rows, totals } = r.table
  const columns = useMemo<GridColumn<Row>[]>(() => cols.map((c: ReportColumn, j) => ({ key: c.key, label: c.label, type: c.type, value: (row: Row) => row[j] })), [cols])
  const footer = useMemo(() => (totals ? Object.fromEntries(cols.map((c, j) => [c.key, totals[j]])) : null), [cols, totals])
  return (
    <Box id="report-result">
      <DataGrid rows={rows} columns={columns} rowKey={(_, i) => String(i)} label={r.info.title} maxHeight={560} totals={footer} storageKey={`report:${r.info.id}`}
        exportName={r.info.id} exportTitle={[r.info.title, `Run by ${r.ranBy} on ${r.ranAt.replace('T', ' ').slice(0, 19)}`]} onExport={(_, n) => { void logExport('REPORT', r.info.id, n) }} emptyText="Nothing to show for these choices." />
      {r.table.note && <Typography sx={{ mt: 1.5 }} color="text.secondary">{r.table.note}</Typography>}
      <Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">Run by {r.ranBy} on {r.ranAt.replace('T', ' ')}</Typography>
    </Box>
  )
}

/** A server report: the form its parameters make, Run and Print, then the table. */
function ServerReport({ entry }: { entry: Entry }) {
  const info = entry.info!
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(info.params.map((p) => [p.name, p.defaultValue])))
  const run = useMutation({ mutationFn: () => runReport(info.id, values), onError: notifyError })
  return (
    <>
      <ScreenTitle title={info.title} sx={{ mb: 1.5 }}>{info.description}</ScreenTitle>
      <Stack direction="row" spacing={1.5} sx={{ mb: 1.5, flexWrap: 'wrap', rowGap: 1.5, alignItems: 'flex-start' }} className="no-print">
        {info.params.map((p) => (
          <TextField key={p.name} size="small" label={p.label} type={p.type === 'date' ? 'date' : 'text'} value={values[p.name] ?? ''} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })}
            slotProps={p.type === 'date' ? { inputLabel: { shrink: true } } : undefined} sx={{ width: p.type === 'date' ? 170 : 220 }} />
        ))}
        <Button variant="contained" sx={{ mt: 0.25 }} disabled={run.isPending} onClick={() => { run.mutate() }}>Run</Button>
        {run.data && <Button sx={{ mt: 0.25 }} onClick={() => window.print()}>Print</Button>}
      </Stack>
      {run.isPending && <><Loading what="the report" /><Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">Loan reports read the whole loan ledger and can take 10 to 30 seconds.</Typography></>}
      {run.data && <ResultTable r={run.data} />}
    </>
  )
}

/** The Reports area's square, as on the home screen: the area's colour with its icon in white. */
function AreaTile() {
  return (
    <Box aria-hidden sx={{ flex: '0 0 auto', width: 44, height: 44, borderRadius: `${SURFACE_RADIUS}px`, display: 'grid', placeItems: 'center', color: 'common.white', fontSize: 22,
      bgcolor: tileFill.indigo, boxShadow: (t) => `0 6px 14px -6px ${alpha(tileFill.indigo, t.palette.mode === 'dark' ? 0.8 : 0.55)}` }}>
      <FiBarChart2 />
    </Box>
  )
}

/** A quiet drawing for the top of the list: a page of bars with a pie beside it, in the accent, drawn with the theme (no picture to load). */
function Drawing() {
  return (
    <Box aria-hidden sx={(t) => {
      const p = t.palette.primary.main
      return {
        position: 'relative', flex: '0 0 auto', width: 148, height: 108,
        '& .page': {
          position: 'absolute', left: 22, top: 6, width: 82, height: 96, borderRadius: `${SURFACE_RADIUS}px`, transform: 'rotate(-6deg)',
          bgcolor: 'background.paper', border: 1, borderColor: 'divider', boxShadow: `0 12px 24px -12px ${alpha(p, 0.45)}`,
          display: 'flex', alignItems: 'flex-end', gap: '6px', px: '14px', pb: '16px',
          animation: 'coopReportsPage 520ms cubic-bezier(0.22, 1, 0.36, 1) both',
        },
        '& .bar': { flex: 1, borderRadius: `${RADIUS}px`, background: `linear-gradient(180deg, ${p}, ${alpha(p, 0.65)})` },
        '& .pie': {
          position: 'absolute', right: 6, bottom: 4, width: 46, height: 46, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 22, color: p,
          bgcolor: 'background.paper', border: 1, borderColor: 'divider', boxShadow: `0 8px 18px -10px ${alpha(p, 0.5)}`,
          animation: 'coopReportsPie 520ms 80ms cubic-bezier(0.22, 1, 0.36, 1) both',
        },
        '&::before': { content: '""', position: 'absolute', inset: '18px 0 0 0', borderRadius: '50%', bgcolor: alpha(p, 0.08), filter: 'blur(6px)' },
        '@keyframes coopReportsPage': { from: { opacity: 0, transform: 'translateY(8px) rotate(-2deg)' }, to: { opacity: 1, transform: 'rotate(-6deg)' } },
        '@keyframes coopReportsPie': { from: { opacity: 0, transform: 'scale(0.85)' }, to: { opacity: 1, transform: 'none' } },
        '& .page, & .pie': REDUCED_MOTION,
      }
    }}>
      <Box className="page">
        {[38, 56, 44, 70].map((h, i) => <Box key={i} className="bar" sx={{ height: `${h}%` }} />)}
      </Box>
      <Box className="pie"><FiPieChart /></Box>
    </Box>
  )
}

const FOLD_KEY = 'reports.menu.folded'
function readFolded(): boolean { try { return localStorage.getItem(FOLD_KEY) === '1' } catch { return false } }
function writeFolded(v: boolean) { try { localStorage.setItem(FOLD_KEY, v ? '1' : '0') } catch { /* storage unavailable */ } }

/** A row of the side menu: icon and name, or (folded) the icon alone with the name in a tooltip and as its accessible name. */
function MenuRow({ folded, label, icon, selected, onClick, strong = false }: { folded: boolean; label: string; icon: ReactNode; selected: boolean; onClick: () => void; strong?: boolean }) {
  const row = (
    <ListItemButton selected={selected} aria-current={selected ? 'page' : undefined} aria-label={folded ? label : undefined} onClick={onClick}
      sx={{ py: 0.5, flex: folded ? '0 0 auto' : 1, width: folded ? 40 : undefined, justifyContent: folded ? 'center' : undefined, px: folded ? 0 : undefined }}>
      <ListItemIcon sx={{ minWidth: folded ? 0 : 30, color: selected || strong ? 'primary.main' : 'text.secondary', fontSize: 15 }}>{icon}</ListItemIcon>
      {!folded && <ListItemText primary={label} slotProps={strong ? { primary: { sx: { fontWeight: 600 } } } : undefined} />}
    </ListItemButton>
  )
  return folded ? <Tooltip title={label} placement="right">{row}</Tooltip> : row
}

/** One report in the list: its icon, title and what it shows; opens it. */
function ReportCard({ e, onOpen }: { e: Entry; onOpen: () => void }) {
  return (
    <ButtonBase onClick={onOpen} aria-label={`Open ${e.title}`}
      sx={(t: Theme) => ({
        display: 'flex', alignItems: 'flex-start', gap: 1.25, textAlign: 'left', p: 1.5, borderRadius: `${SURFACE_RADIUS}px`, width: '100%', height: '100%',
        bgcolor: 'background.paper', border: 1, borderColor: 'divider', transition: 'border-color 160ms, box-shadow 160ms, transform 160ms',
        '&:hover': { borderColor: alpha(t.palette.primary.main, 0.45), boxShadow: `0 6px 16px -10px ${alpha(t.palette.primary.main, 0.6)}`, transform: 'translateY(-1px)' },
        '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 2 },
        '@media (prefers-reduced-motion: reduce)': { '&:hover': { transform: 'none' } },
      })}>
      <Box aria-hidden sx={(t) => ({ flex: '0 0 auto', width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 15,
        color: 'primary.main', bgcolor: alpha(t.palette.primary.main, t.palette.mode === 'dark' ? 0.2 : 0.1) })}>{e.icon}</Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="subtitle2" component="span" sx={{ display: 'block' }}>{e.title}</Typography>
        <Typography variant="body2" component="span" color="text.secondary"
          sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{e.note}</Typography>
      </Box>
    </ButtonBase>
  )
}

/**
 * Reports (guide phase 20): the membership, loan, accounting, inventory and POS reports a person's roles allow, with the reports that have a screen of
 * their own (aging, Portfolio at Risk, SL reconciliation) for those who read the books. The side menu lists them by group; the page opens on the whole
 * list, searchable and filtered by category, and a report opens in place. Running a report is written to the audit log.
 */
export default function ReportsPage({ onOpen, initialTab }: { onOpen: (v: View) => void; initialTab?: string | null }) {
  const me = useMe()
  // the reports with a screen of their own read the books: accountants, administrators and auditors
  const books = me.admin || me.roles.some((r) => ['ACCOUNTANT', 'AUDITOR'].includes(r.replace('ROLE_', '')))
  const list = useQuery({ queryKey: ['reports'], queryFn: listReports })
  const entries = useMemo(() => catalog(list.data ?? [], books), [list.data, books])
  const [sel, setSel] = useState<string | null>(books && initialTab && OWN.includes(initialTab) ? initialTab : null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category | 'all'>('all')
  const shown = useMemo(() => filterCatalog(entries, query, category), [entries, query, category])
  const picked = entries.find((e) => e.id === sel) ?? null
  const pick = (id: string) => { setSel(id); setQuery(''); setCategory('all') }
  const [folded, setFolded] = useState(readFolded)
  const toggleFold = () => setFolded((f) => { writeFolded(!f); return !f })
  // \ folds or opens the list, unless the person is typing
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== '\\' || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return
      e.preventDefault()
      toggleFold()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1400, mx: 'auto', display: 'grid', gridTemplateColumns: { xs: '1fr', md: `${folded ? 56 : 272}px minmax(0, 1fr)` }, gap: 2, alignItems: 'start',
        transition: `grid-template-columns 220ms ${EASE}`, '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
        <Box component="nav" aria-label="Reports" className="no-print"
          sx={(t) => ({ ...glass(t), p: 1, position: { md: 'sticky' }, top: { md: 16 }, maxHeight: { md: 'calc(100dvh - 44px - 32px)' }, overflowY: 'auto', overflowX: 'hidden' })}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5, flexDirection: folded ? 'column' : 'row' }}>
            <MenuRow folded={folded} label="All reports" icon={<FiBarChart2 />} selected={!picked} onClick={() => setSel(null)} strong />
            <Tooltip title={folded ? 'Show the report list (\\)' : 'Fold the report list to icons (\\)'} placement="right">
              <IconButton size="small" aria-label={folded ? 'Show the report list' : 'Fold the report list'} aria-expanded={!folded} onClick={toggleFold}
                sx={{ display: { xs: 'none', md: 'inline-flex' }, flex: '0 0 auto' }}>
                {folded ? <FiChevronsRight /> : <FiChevronsLeft />}
              </IconButton>
            </Tooltip>
          </Box>
          {list.isLoading && !folded && <Loading what="the reports" />}
          <List dense disablePadding>
            {byGroup(entries).map(([g, items]) => (
              <Box key={g} component="li" sx={{ listStyle: 'none' }}>
                {folded
                  ? <Divider sx={{ my: 0.75 }} />
                  : <ListSubheader component="div" disableSticky sx={{ background: 'transparent', mt: 0.5 }}>{g}</ListSubheader>}
                <List dense disablePadding aria-label={g}>
                  {items.map((e) => <MenuRow key={e.id} folded={folded} label={e.title} icon={e.icon} selected={sel === e.id} onClick={() => pick(e.id)} />)}
                </List>
              </Box>
            ))}
          </List>
          {books && !folded && (
            <Box sx={{ borderTop: 1, borderColor: 'divider', mt: 1, pt: 1, px: 1 }}>
              <Link component="button" variant="body2" onClick={() => onOpen('accounting')}>Trial balance, statements, periods →</Link>
            </Box>
          )}
        </Box>

        <Box sx={(t) => ({ ...glass(t), p: 2.5, minHeight: 420, minWidth: 0 })}>
          {picked ? (
            <>
              <Box component="nav" aria-label="Where you are" className="no-print" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1.5, color: 'text.secondary' }}>
                <Link component="button" variant="body2" onClick={() => setSel(null)}>Reports</Link>
                <FiChevronRight aria-hidden />
                <Typography variant="body2" component="span" color="text.secondary" aria-current="page">{picked.title}</Typography>
              </Box>
              {picked.id === AGING && <ReceivablesAging />}
              {picked.id === PAR && <PortfolioAtRisk />}
              {picked.id === RECONCILIATION && <SlReconciliation />}
              {picked.info && <ServerReport key={picked.id} entry={picked} />}
            </>
          ) : (
            <>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2.5, flexWrap: 'wrap' }}>
                <AreaTile />
                <Box sx={{ flex: 1, minWidth: 200 }}>
                  <ScreenTitle title="Reports">
                    The reports your roles allow, by group. Search or pick a category to narrow the list, then open a report: it asks for its dates or
                    choices, shows the table and saves it as Excel or CSV. Every run is written to the audit log.
                  </ScreenTitle>
                  <Typography variant="body2" color="text.secondary">{entries.length} {entries.length === 1 ? 'report' : 'reports'} open to you</Typography>
                </Box>
                <Drawing />
              </Box>
              <Box className="no-print" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
                <Box sx={{ flex: '1 1 260px', '& .MuiTextField-root': { width: '100%' } }}>
                  <SearchField value={query} onChange={setQuery} placeholder="Search reports" />
                </Box>
                <Segmented label="Category" value={category} onChange={setCategory} options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} />
              </Box>
              <LoadingBlock q={list} what="the reports" />
              {list.isSuccess && entries.length === 0 && <Typography color="text.secondary">No reports are open to your roles.</Typography>}
              {entries.length > 0 && shown.length === 0 && (
                <Box role="status" sx={{ py: 4, textAlign: 'center' }}>
                  <Typography variant="subtitle2" component="p">No report matches</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Try other words, or another category.</Typography>
                  <Button onClick={() => { setQuery(''); setCategory('all') }}>Show all reports</Button>
                </Box>
              )}
              {byGroup(shown).map(([g, items]) => (
                <Box key={g} component="section" aria-label={g} sx={{ mb: 2.5 }}>
                  <Typography variant="overline" component="h2" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>{g}</Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1.25 }}>
                    {items.map((e) => <ReportCard key={e.id} e={e} onOpen={() => pick(e.id)} />)}
                  </Box>
                </Box>
              ))}
            </>
          )}
        </Box>
      </Box>
    </Box>
  )
}

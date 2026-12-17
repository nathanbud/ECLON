import { Box, Button, ButtonBase, Chip, Divider, Link, List, ListSubheader, TextField, Typography, alpha, type Theme } from '@mui/material'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { FiArrowLeft, FiBarChart2, FiChevronRight, FiClock, FiPieChart, FiPlay, FiPrinter } from 'react-icons/fi'
import { listReports, logExport, runReport, type ReportColumn, type ReportResult } from './api'
import type { View } from './Dashboard'
import { appBackground, glass } from './glass'
import { useMe } from './session'
import ReceivablesAging from './reports/ReceivablesAging'
import TransactionListing from './reports/TransactionListing'
import SlReconciliation from './reports/SlReconciliation'
import PortfolioAtRisk from './reports/PortfolioAtRisk'
import { AGING, byGroup, catalog, CATEGORIES, filterCatalog, LISTING, OWN, PAR, RECONCILIATION, type Category, type Entry } from './reports/catalog'
import { recentReports, rememberReport } from './reports/recent'
import { notifyError } from './ui/notices'
import { UserPicker } from './ui/UserPicker'
import { DataGrid } from './ui/DataGrid'
import type { GridColumn } from './ui/gridRules'
import { Loading, LoadingBlock } from './ui/Loading'
import { EASE, ScreenTitle, SearchField, Segmented } from './appleUi'
import { REDUCED_MOTION } from './motion'
import { RADIUS, SURFACE_RADIUS } from './theme'
import { AreaTile, FoldButton, MenuRow } from './ui/SideMenu'
import { useFoldedMenu } from './ui/foldedMenu'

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

/** A card on the report's page, with a small heading. */
function Card({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <Box component="section" aria-label={title} className={className} sx={(t) => ({ ...glass(t), p: 2 })}>
      <Typography variant="overline" component="h2" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{title}</Typography>
      {children}
    </Box>
  )
}

/** A server report: a Choices card with the form its parameters make (Enter runs it), then a Result card with the table. */
function ServerReport({ entry }: { entry: Entry }) {
  const info = entry.info!
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(info.params.map((p) => [p.name, p.defaultValue])))
  const run = useMutation({ mutationFn: () => runReport(info.id, values), onError: notifyError })
  const rows = run.data?.table.rows.length ?? 0
  return (
    <>
      <Card title="Choices" className="no-print">
        <Box component="form" onSubmit={(e) => { e.preventDefault(); if (!run.isPending) run.mutate() }}
          sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', rowGap: 1.5, alignItems: 'flex-start' }}>
          {info.params.map((p) => p.type === 'user' ? (
            <UserPicker key={p.name} label={p.label} value={values[p.name] ?? ''} onChange={(v) => setValues((s) => ({ ...s, [p.name]: v }))} />
          ) : (
            <TextField key={p.name} size="small" label={p.label} type={p.type === 'date' ? 'date' : 'text'} value={values[p.name] ?? ''} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })}
              slotProps={p.type === 'date' ? { inputLabel: { shrink: true } } : undefined} sx={{ width: p.type === 'date' ? 170 : 220 }} />
          ))}
          {info.params.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center' }}>This report has no choices: it shows the figures as they are now.</Typography>}
          <Button type="submit" variant="contained" startIcon={<FiPlay />} disabled={run.isPending}>{run.data ? 'Run again' : 'Run'}</Button>
          {run.data && <Button startIcon={<FiPrinter />} onClick={() => window.print()}>Print</Button>}
        </Box>
      </Card>
      <Card title={run.data ? `Result · ${rows} ${rows === 1 ? 'row' : 'rows'}` : 'Result'}>
        {run.isPending && <><Loading what="the report" /><Typography variant="body2" sx={{ mt: 1 }} color="text.secondary">Loan reports read the whole loan ledger and can take 10 to 30 seconds.</Typography></>}
        {!run.isPending && !run.data && (
          <Box role="status" sx={{ py: 3, textAlign: 'center' }}>
            <Typography variant="subtitle2" component="p">Not run yet</Typography>
            <Typography variant="body2" color="text.secondary">{info.params.length ? 'Check the choices above and press Run (or Enter).' : 'Press Run to see the figures.'}</Typography>
          </Box>
        )}
        {run.data && !run.isPending && <ResultTable r={run.data} />}
      </Card>
    </>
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
  // the reports with a screen of their own read the books: accountants, bookkeepers, administrators and auditors
  const books = me.admin || me.roles.some((r) => ['ACCOUNTANT', 'AUDITOR', 'BOOKKEEPER'].includes(r.replace('ROLE_', '')))
  const list = useQuery({ queryKey: ['reports'], queryFn: listReports })
  const entries = useMemo(() => catalog(list.data ?? [], books), [list.data, books])
  const [sel, setSel] = useState<string | null>(books && initialTab && OWN.includes(initialTab) ? initialTab : null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category | 'all'>('all')
  const shown = useMemo(() => filterCatalog(entries, query, category), [entries, query, category])
  const picked = entries.find((e) => e.id === sel) ?? null
  const [recent, setRecent] = useState<string[]>(() => recentReports(me.username))
  const pick = (id: string) => { setSel(id); setQuery(''); setCategory('all'); setRecent(rememberReport(me.username, id)) }
  const recentEntries = recent.map((id) => entries.find((e) => e.id === id)).filter((e): e is Entry => !!e)
  const browsing = !query.trim() && category === 'all'
  const categoryOf = (c: Category) => CATEGORIES.find((x) => x.id === c)?.label ?? c
  const [folded, toggleFold] = useFoldedMenu('reports.menu.folded')

  return (
    <Box component="main" sx={(t) => ({ minHeight: 'calc(100dvh - 44px)', p: 2, background: appBackground(t) })}>
      <Box sx={{ maxWidth: 1400, mx: 'auto', display: 'grid', gridTemplateColumns: { xs: '1fr', md: `${folded ? 56 : 272}px minmax(0, 1fr)` }, gap: 2, alignItems: 'start',
        transition: `grid-template-columns 220ms ${EASE}`, '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
        <Box component="nav" aria-label="Reports" className="no-print"
          sx={(t) => ({ ...glass(t), p: 1, position: { md: 'sticky' }, top: { md: 16 }, maxHeight: { md: 'calc(100dvh - 44px - 32px)' }, overflowY: 'auto', overflowX: 'hidden' })}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5, flexDirection: folded ? 'column' : 'row' }}>
            <MenuRow folded={folded} label="All reports" icon={<FiBarChart2 />} selected={!picked} onClick={() => setSel(null)} strong />
            <FoldButton folded={folded} onToggle={toggleFold} what="report list" />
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

        <Box sx={{ minWidth: 0, display: 'grid', gap: 2 }}>
          <Box component="nav" aria-label="Where you are" className="no-print" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: 'text.secondary', px: 0.5, flexWrap: 'wrap' }}>
            {picked
              ? <Link component="button" variant="body2" onClick={() => setSel(null)}>Reports</Link>
              : <Typography variant="body2" component="span">Reports</Typography>}
            <FiChevronRight aria-hidden />
            {picked && <><Typography variant="body2" component="span">{picked.group}</Typography><FiChevronRight aria-hidden /></>}
            <Typography variant="body2" component="span" color="text.primary" sx={{ fontWeight: 600 }} aria-current="page">{picked ? picked.title : 'All reports'}</Typography>
          </Box>

          {picked ? (
            <>
              {picked.info && (
                <Box sx={(t) => ({ ...glass(t), p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' })}>
                  <AreaTile color="indigo">{picked.icon}</AreaTile>
                  <Box sx={{ flex: 1, minWidth: 220 }}>
                    <ScreenTitle title={picked.title}>{picked.info.description}</ScreenTitle>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.5, flexWrap: 'wrap' }}>
                      <Typography variant="body2" color="text.secondary">{picked.note}</Typography>
                      <Chip size="small" variant="outlined" label={categoryOf(picked.category)} />
                    </Box>
                  </Box>
                  <Button className="no-print" startIcon={<FiArrowLeft />} onClick={() => setSel(null)}>Back to reports</Button>
                </Box>
              )}
              {picked.info
                ? <ServerReport key={picked.id} entry={picked} />
                : (
                  <Box sx={(t) => ({ ...glass(t), p: 2.5, minWidth: 0 })}>
                    {picked.id === AGING && <ReceivablesAging />}
                    {picked.id === PAR && <PortfolioAtRisk />}
                    {picked.id === RECONCILIATION && <SlReconciliation />}
                    {picked.id === LISTING && <TransactionListing />}
                  </Box>
                )}
            </>
          ) : (
            <>
              <Box sx={(t) => ({ ...glass(t), p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' })}>
                <AreaTile color="indigo"><FiBarChart2 /></AreaTile>
                <Box sx={{ flex: 1, minWidth: 200 }}>
                  <ScreenTitle title="Reports">
                    The reports your roles allow, by group. Search or pick a category to narrow the list, then open a report: it asks for its dates or
                    choices, shows the table and saves it as Excel or CSV. Every run is written to the audit log. Press \ to fold the report list.
                  </ScreenTitle>
                  <Typography variant="body2" color="text.secondary">{entries.length} {entries.length === 1 ? 'report' : 'reports'} open to you</Typography>
                </Box>
                <Drawing />
              </Box>

              <Box className="no-print" sx={(t) => ({ ...glass(t), p: 1.5, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' })}>
                <Box sx={{ flex: '1 1 260px', '& .MuiTextField-root': { width: '100%' } }}>
                  <SearchField value={query} onChange={setQuery} placeholder="Search reports" />
                </Box>
                <Segmented label="Category" value={category} onChange={setCategory} options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} />
              </Box>

              <Box sx={(t) => ({ ...glass(t), p: 2.5, minHeight: 300 })}>
                <LoadingBlock q={list} what="the reports" />
                {list.isSuccess && entries.length === 0 && <Typography color="text.secondary">No reports are open to your roles.</Typography>}
                {entries.length > 0 && shown.length === 0 && (
                  <Box role="status" sx={{ py: 4, textAlign: 'center' }}>
                    <Typography variant="subtitle2" component="p">No report matches</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Try other words, or another category.</Typography>
                    <Button onClick={() => { setQuery(''); setCategory('all') }}>Show all reports</Button>
                  </Box>
                )}
                {browsing && recentEntries.length > 0 && (
                  <Box component="section" aria-label="Recently opened" sx={{ mb: 2.5 }}>
                    <Typography variant="overline" component="h2" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.75 }}><FiClock aria-hidden />Recently opened</Typography>
                    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1.25 }}>
                      {recentEntries.map((e) => <ReportCard key={e.id} e={e} onOpen={() => pick(e.id)} />)}
                    </Box>
                  </Box>
                )}
                {!browsing && shown.length > 0 && (
                  <Typography variant="body2" color="text.secondary" role="status" sx={{ mb: 1.5 }}>
                    {shown.length} of {entries.length} {entries.length === 1 ? 'report' : 'reports'}
                  </Typography>
                )}
                {byGroup(shown).map(([g, items]) => (
                  <Box key={g} component="section" aria-label={g} sx={{ mb: 2.5, '&:last-of-type': { mb: 0 } }}>
                    <Typography variant="overline" component="h2" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>{g}</Typography>
                    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1.25 }}>
                      {items.map((e) => <ReportCard key={e.id} e={e} onOpen={() => pick(e.id)} />)}
                    </Box>
                  </Box>
                ))}
              </Box>
            </>
          )}
        </Box>
      </Box>
    </Box>
  )
}

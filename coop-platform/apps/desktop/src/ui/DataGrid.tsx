import { Box, Button, Checkbox, Divider, IconButton, InputAdornment, ListItemIcon, ListItemText, Menu, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TableSortLabel, TextField, Typography } from '@mui/material'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { FiColumns, FiDownload, FiGrid, FiRotateCcw, FiSearch, FiX } from 'react-icons/fi'
import { RADIUS } from '../theme'
import {
  defaultWidth, filterRows, formatValue, gridCsv, gridSheet, isNumeric, MIN_WIDTH, nextSort, readPrefs, sortRows, sumRow, windowRange, writePrefs,
  type GridColumn, type GridSort, type GridValue,
} from './gridRules'
import { XLSX_TYPE, xlsxBytes } from './xlsx'

/** From this many rows on, only the rows in view are drawn (printing still draws them all). */
const WINDOW_FROM = 150
/** A body row's height before the first one is measured (the theme's 6 px cell padding around 13 px text, and its divider). */
const ROW_GUESS = 31

const nowrap = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const

function save(name: string, content: string | Uint8Array, type: string) {
  try {
    const url = URL.createObjectURL(new Blob([content as BlobPart], { type }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch {
    // the download was refused; the grid is still on screen
  }
}

/** True while the page is being printed, so a windowed grid draws every row on paper. */
function usePrinting() {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    const on = () => setPrinting(true), off = () => setPrinting(false)
    window.addEventListener('beforeprint', on)
    window.addEventListener('afterprint', off)
    return () => { window.removeEventListener('beforeprint', on); window.removeEventListener('afterprint', off) }
  }, [])
  return printing
}

export interface DataGridProps<R> {
  rows: R[]
  /** Keep it stable (useMemo), so scrolling a long list does not sort it again. */
  columns: GridColumn<R>[]
  /** A key that stays with the row when it is sorted or searched. */
  rowKey: (row: R, index: number) => string
  /** The table's name for screen readers, e.g. "Past-due loans". */
  label: string
  /** Most the grid grows before it scrolls, in px (its header and totals stay in view). */
  maxHeight?: number
  /** The search box over the rows. Default on. */
  search?: boolean
  /** File name without its extension for the Excel and CSV buttons (the rows searched and sorted as on screen, in the columns shown); no buttons without it. */
  exportName?: string
  /** Lines above the table in the Excel file: the report's name first, then its date or choices. */
  exportTitle?: string[]
  /** Called after a file is saved, with its kind and the number of rows (for the export log). */
  onExport?: (kind: 'xlsx' | 'csv', rows: number) => void
  /** Opens something for a row: the row is then focusable and opens on click or Enter. */
  onRowClick?: (row: R) => void
  /** What a clickable row opens, for screen readers ("Open loan 103 of Ana Cruz"). */
  rowLabel?: (row: R) => string
  initialSort?: GridSort | null
  /** Shown when there are no rows at all. */
  emptyText?: string
  /** A totals row given by the server, shown while nothing is searched. Columns with `sum` are added up instead, over the rows shown. */
  totals?: Record<string, GridValue> | null
  /** Remembers column widths and hidden columns on this computer under this name. */
  storageKey?: string
  /** Extra controls at the start of the toolbar. */
  toolbar?: ReactNode
}

/**
 * The app's own data grid for reports and long lists: sort by a header (numbers largest first), search every shown column, choose and resize
 * columns (dragging the header's edge, or its arrow keys), a header and totals row that stay in view while the rows scroll, only the rows in view drawn
 * for long lists, Excel and CSV of what is on screen, and every row on paper when printed. Built on the theme's table, so it looks like every other table.
 */
export function DataGrid<R>({
  rows, columns, rowKey, label, maxHeight = 480, search = true, exportName, exportTitle, onExport, onRowClick, rowLabel, initialSort = null, emptyText = 'Nothing to show.',
  totals, storageKey, toolbar,
}: DataGridProps<R>) {
  const saved = useMemo(() => readPrefs(storageKey), [storageKey])
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(saved?.hidden ?? columns.filter((c) => c.hidden).map((c) => c.key)))
  const [widths, setWidths] = useState<Record<string, number>>(() => saved?.widths ?? {})
  const [sort, setSort] = useState<GridSort | null>(initialSort)
  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [rowHeight, setRowHeight] = useState(ROW_GUESS)
  const [viewHeight, setViewHeight] = useState(maxHeight)
  const scroller = useRef<HTMLDivElement>(null)
  const firstRow = useRef<HTMLTableRowElement>(null)
  const headCells = useRef<Record<string, HTMLTableCellElement | null>>({})
  const printing = usePrinting()

  useEffect(() => { writePrefs(storageKey, { widths, hidden: [...hidden] }) }, [storageKey, widths, hidden])

  const shown = useMemo(() => columns.filter((c) => !hidden.has(c.key)), [columns, hidden])
  const filtered = useMemo(() => filterRows(rows, shown, query), [rows, shown, query])
  const sorted = useMemo(() => sortRows(filtered, columns, sort), [filtered, columns, sort])
  const summed = useMemo(() => sumRow(sorted, shown), [sorted, shown])
  const footer: Record<string, GridValue> | null = summed ?? (query.trim() === '' ? totals ?? null : null)

  const windowed = sorted.length >= WINDOW_FROM && !printing
  const range = windowed ? windowRange(sorted.length, rowHeight, scrollTop, viewHeight) : { start: 0, end: sorted.length, before: 0, after: 0 }
  const drawn = sorted.slice(range.start, range.end)

  // the real row height, once a row is on screen, so the scroll bar matches the list
  useLayoutEffect(() => {
    const h = firstRow.current?.offsetHeight
    if (h && Math.abs(h - rowHeight) > 0.5) setRowHeight(h)
    const v = scroller.current?.clientHeight
    if (v && v !== viewHeight) setViewHeight(v)
  })
  // a new search or sort starts from the top
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 0; setScrollTop(0) }, [query, sort])

  const widthOf = (c: GridColumn<R>) => widths[c.key] ?? c.width ?? defaultWidth(c.type)
  const fixedWidth = shown.reduce((s, c) => s + (widthOf(c) ?? 180), 0)

  const resize = (key: string, w: number) => setWidths((cur) => ({ ...cur, [key]: Math.max(MIN_WIDTH, Math.round(w)) }))
  const startDrag = (c: GridColumn<R>) => (e: PointerEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const from = e.clientX
    const start = headCells.current[c.key]?.getBoundingClientRect().width ?? widthOf(c) ?? 180
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (ev: globalThis.PointerEvent) => resize(c.key, start + ev.clientX - from)
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up) }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }
  const keyResize = (c: GridColumn<R>) => (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const now = headCells.current[c.key]?.getBoundingClientRect().width || widthOf(c) || 180
    resize(c.key, now + (e.key === 'ArrowRight' ? 16 : -16))
  }

  const toggleColumn = (key: string) => setHidden((cur) => {
    const next = new Set(cur)
    if (next.has(key)) next.delete(key)
    else if (columns.length - next.size > 1) next.add(key) // keep at least one column
    return next
  })
  const resetColumns = () => {
    setWidths({})
    setHidden(new Set(columns.filter((c) => c.hidden).map((c) => c.key)))
    setMenu(null)
  }

  const align = (c: GridColumn<R>) => (isNumeric(c.type) ? 'right' : 'left')
  const cellSx = (c: GridColumn<R>) => ({ ...nowrap, ...(isNumeric(c.type) ? { fontVariantNumeric: 'tabular-nums' } : {}) })
  const countText = query.trim() === '' ? `${rows.length.toLocaleString()} row${rows.length === 1 ? '' : 's'}` : `${sorted.length.toLocaleString()} of ${rows.length.toLocaleString()} rows`

  return (
    <Box>
      <Box className="no-print" sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
        {toolbar}
        {search && (
          <TextField size="small" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} sx={{ width: 240 }}
            onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery('') } }}
            slotProps={{
              htmlInput: { 'aria-label': `Search ${label}` },
              input: {
                startAdornment: <InputAdornment position="start"><FiSearch aria-hidden /></InputAdornment>,
                endAdornment: query ? <InputAdornment position="end"><IconButton size="small" edge="end" aria-label="Clear the search" onClick={() => setQuery('')}><FiX aria-hidden /></IconButton></InputAdornment> : undefined,
              },
            }} />
        )}
        <Typography variant="body2" color="text.secondary" role="status" aria-live="polite" sx={{ fontVariantNumeric: 'tabular-nums' }}>{countText}</Typography>
        <Box sx={{ flex: 1 }} />
        <Button startIcon={<FiColumns />} onClick={(e) => setMenu(e.currentTarget)} aria-haspopup="menu" aria-expanded={menu ? true : undefined}>Columns</Button>
        {exportName && (
          <>
            <Button startIcon={<FiGrid />} disabled={sorted.length === 0}
              onClick={() => { save(`${exportName}.xlsx`, xlsxBytes(gridSheet(label, sorted, shown, widthOf, footer, exportTitle)), XLSX_TYPE); onExport?.('xlsx', sorted.length) }}>Excel</Button>
            <Button startIcon={<FiDownload />} disabled={sorted.length === 0}
              onClick={() => { save(`${exportName}.csv`, '\uFEFF' + gridCsv(sorted, shown, footer), 'text/csv;charset=utf-8'); onExport?.('csv', sorted.length) }}>CSV</Button>
          </>
        )}
        <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)} slotProps={{ list: { 'aria-label': `Columns of ${label}`, dense: true } }}>
          {columns.map((c) => (
            <MenuItem key={c.key} onClick={() => toggleColumn(c.key)} role="menuitemcheckbox" aria-checked={!hidden.has(c.key)}>
              <ListItemIcon><Checkbox edge="start" size="small" checked={!hidden.has(c.key)} tabIndex={-1} disableRipple slotProps={{ input: { 'aria-hidden': true } }} /></ListItemIcon>
              <ListItemText primary={c.label} />
            </MenuItem>
          ))}
          <Divider />
          <MenuItem onClick={resetColumns}><ListItemIcon><FiRotateCcw aria-hidden /></ListItemIcon><ListItemText primary="Reset columns" /></MenuItem>
        </Menu>
      </Box>

      <Box ref={scroller} tabIndex={0} role="region" aria-label={`${label}, scrollable`} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        sx={(t) => ({
          maxHeight, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: `${RADIUS}px`, bgcolor: t.palette.background.paper,
          '&:focus-visible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 2 },
          '@media print': { maxHeight: 'none', overflow: 'visible', border: 0 },
        })}>
        <Table size="small" stickyHeader aria-label={label} aria-rowcount={sorted.length + 1}
          sx={(t) => ({
            tableLayout: 'fixed', minWidth: fixedWidth, width: '100%',
            '& .MuiTableCell-stickyHeader': { bgcolor: t.palette.background.paper },
            '& .grid-total td': { position: 'sticky', bottom: 0, zIndex: 2, bgcolor: t.palette.background.paper, fontWeight: 700, borderTop: `2px solid ${t.palette.divider}`, borderBottom: 0 },
          })}>
          <colgroup>{shown.map((c) => <col key={c.key} style={{ width: widthOf(c) }} />)}</colgroup>
          <TableHead>
            <TableRow>
              {shown.map((c) => {
                const active = sort?.key === c.key
                const sortable = c.sortable !== false
                return (
                  <TableCell key={c.key} ref={(el: HTMLTableCellElement | null) => { headCells.current[c.key] = el }} align={align(c)}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined} sx={{ position: 'relative', ...nowrap }}>
                    {sortable ? (
                      <TableSortLabel active={active} direction={active ? sort.dir : isNumeric(c.type) ? 'desc' : 'asc'} onClick={() => setSort(nextSort(sort, c.key, c.type))}
                        sx={{ maxWidth: '100%', ...(isNumeric(c.type) ? { flexDirection: 'row-reverse' } : {}) }}>
                        <Box component="span" sx={nowrap}>{c.label}</Box>
                      </TableSortLabel>
                    ) : c.label}
                    <Box role="separator" aria-orientation="vertical" aria-label={`Width of ${c.label}`} tabIndex={0} className="no-print"
                      aria-valuenow={Math.round(widthOf(c) ?? 0) || undefined} aria-valuemin={MIN_WIDTH}
                      onPointerDown={startDrag(c)} onKeyDown={keyResize(c)} onDoubleClick={() => setWidths((cur) => { const n = { ...cur }; delete n[c.key]; return n })}
                      sx={(t) => ({
                        position: 'absolute', top: 0, right: 0, width: 8, height: '100%', cursor: 'col-resize', touchAction: 'none',
                        '&::after': { content: '""', position: 'absolute', top: '25%', bottom: '25%', right: 3, width: '1px', bgcolor: 'divider' },
                        '&:hover::after, &:focus-visible::after': { bgcolor: t.palette.primary.main, width: '2px' },
                        '&:focus-visible': { outline: 'none' },
                      })} />
                  </TableCell>
                )
              })}
            </TableRow>
          </TableHead>
          <TableBody>
            {range.before > 0 && <TableRow aria-hidden><TableCell colSpan={shown.length} sx={{ height: range.before, p: 0, border: 0 }} /></TableRow>}
            {drawn.map((r, i) => {
              const index = range.start + i
              const open = onRowClick ? () => onRowClick(r) : undefined
              return (
                <TableRow key={rowKey(r, index)} ref={i === 0 ? firstRow : undefined} hover aria-rowindex={index + 2}
                  {...(open ? {
                    tabIndex: 0, onClick: open, 'aria-label': rowLabel?.(r), sx: { cursor: 'pointer' },
                    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); open() } },
                  } : {})}>
                  {shown.map((c) => (
                    <TableCell key={c.key} align={align(c)} sx={cellSx(c)}>{c.render ? c.render(r) : formatValue(c.type, c.value(r))}</TableCell>
                  ))}
                </TableRow>
              )
            })}
            {range.after > 0 && <TableRow aria-hidden><TableCell colSpan={shown.length} sx={{ height: range.after, p: 0, border: 0 }} /></TableRow>}
            {sorted.length === 0 && (
              <TableRow>
                <TableCell colSpan={shown.length} sx={{ borderBottom: 0 }}>
                  <Typography color="text.secondary">{rows.length === 0 ? emptyText : `No row matches “${query.trim()}”.`}</Typography>
                </TableCell>
              </TableRow>
            )}
            {footer && sorted.length > 0 && (
              <TableRow className="grid-total">
                {shown.map((c, i) => (
                  <TableCell key={c.key} align={align(c)} sx={cellSx(c)}>
                    {footer[c.key] !== undefined ? formatValue(c.type, footer[c.key]) : i === 0 ? 'Total' : ''}
                  </TableCell>
                ))}
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Box>
    </Box>
  )
}

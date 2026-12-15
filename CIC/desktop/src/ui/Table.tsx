import { Box, Table as MuiTable, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { SURFACE_RADIUS } from '../theme'

export interface Column<T> { key: string; label: string; value: (r: T) => ReactNode; align?: 'right' | 'left'; width?: number }

/** A plain table for lists: header on a mint wash, rows that can be opened by click or Enter. */
export function Table<T>({ rows, columns, rowKey, label, onRowClick, selected, empty, maxHeight = 360 }: {
  rows: T[]; columns: Column<T>[]; rowKey: (r: T, i: number) => string; label: string; onRowClick?: (r: T) => void; selected?: string | null; empty: string; maxHeight?: number
}) {
  return (
    <TableContainer sx={{ maxHeight, border: 1, borderColor: 'divider', borderRadius: `${SURFACE_RADIUS}px` }}>
      <MuiTable stickyHeader size="small" aria-label={label}>
        <TableHead>
          <TableRow>{columns.map((c) => <TableCell key={c.key} align={c.align} sx={{ width: c.width }}>{c.label}</TableCell>)}</TableRow>
        </TableHead>
        <TableBody>
          {rows.length === 0 && (
            <TableRow><TableCell colSpan={columns.length}><Typography variant="body2" color="text.secondary">{empty}</Typography></TableCell></TableRow>
          )}
          {rows.map((r, i) => {
            const k = rowKey(r, i)
            return (
              <TableRow key={k} hover={!!onRowClick} selected={selected === k} tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(r) : undefined} onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(r) } : undefined}
                sx={onRowClick ? { cursor: 'pointer' } : undefined}>
                {columns.map((c) => <TableCell key={c.key} align={c.align}>{c.value(r)}</TableCell>)}
              </TableRow>
            )
          })}
        </TableBody>
      </MuiTable>
    </TableContainer>
  )
}

/** A figure with its label, for counts at the head of a batch. */
export function Figure({ label, value, tone }: { label: string; value: ReactNode; tone?: 'error' | 'warning' }) {
  return (
    <Box sx={{ minWidth: 110 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="h5" component="p" sx={{ color: tone ? `${tone}.main` : undefined, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  )
}

/** Previous / next for a paged list. */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {total > 0 ? `${(page * size + 1).toLocaleString()}–${Math.min((page + 1) * size, total).toLocaleString()} of ${total.toLocaleString()}` : 'None'}
      </Typography>
      <Box component="button" type="button" disabled={page === 0} onClick={() => onPage(page - 1)} sx={pagerButton}>Previous</Box>
      <Box component="button" type="button" disabled={(page + 1) * size >= total} onClick={() => onPage(page + 1)} sx={pagerButton}>Next</Box>
    </Box>
  )
}
const pagerButton = { border: 1, borderColor: 'divider', bgcolor: 'background.paper', borderRadius: 1, px: 1.25, height: 30, cursor: 'pointer', font: 'inherit', '&:disabled': { opacity: 0.45, cursor: 'default' } } as const

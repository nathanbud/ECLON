import { alpha, Box, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { LIGHT } from '../glass'
import { SURFACE_RADIUS } from '../theme'
import { tabular } from './format'

/**
 * The member's account lists on the profile (Loans, Savings) as cards instead of wide tables: a row of summary figures above, one full-width card per account
 * below. The whole card opens the account's detail (click, Enter or Space).
 */

/** One summary figure above an account list: a small label and the amount; red when it is something to act on. */
export function Figure({ label, value, tone }: { label: string; value: string; tone?: 'error' | 'warning' }) {
  return (
    <Box sx={(t) => ({
      px: 1.5, py: 1, minWidth: 150, borderRadius: `${SURFACE_RADIUS}px`, border: 1,
      borderColor: tone ? alpha(t.palette[tone].main, 0.4) : 'divider', bgcolor: tone ? alpha(t.palette[tone].main, 0.06) : 'transparent',
    })}>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ fontWeight: 600 }}>{label}</Typography>
      <Typography variant="h6" component="p" color={tone ? `${tone}.main` : 'text.primary'} sx={tabular}>{value}</Typography>
    </Box>
  )
}

/** The row of figures and, on the right, the list's own switch (Show paid loans, Show closed accounts). */
export function FigureRow({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
      {children}
      {end && <Box sx={{ ml: 'auto', alignSelf: 'center' }}>{end}</Box>}
    </Box>
  )
}

/** The list the cards sit in. */
export function CardList({ label, children }: { label: string; children: ReactNode }) {
  return <Box component="ul" aria-label={label} sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 0.75 }}>{children}</Box>
}

/**
 * One account as a full-width card. `columns` is the grid of its parts on a wide window (they stack below `md`); `attention` gives it a faint red edge (a late loan).
 * The card is a button inside the list item, so the list still reads as a list.
 */
export function AccountCard({ name, selected, attention, columns, onOpen, children }: {
  name: string; selected: boolean; attention?: boolean; columns: string; onOpen: () => void; children: ReactNode
}) {
  return (
    <Box component="li">
      <Box role="button" tabIndex={0} aria-label={name} aria-pressed={selected}
        onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
        sx={(t) => ({
          display: 'grid', alignItems: 'center', columnGap: 2, rowGap: 1, px: 1.5, py: 1.25, cursor: 'pointer',
          gridTemplateColumns: { xs: '1fr', md: columns },
          borderRadius: `${SURFACE_RADIUS}px`, border: 1,
          borderColor: selected ? 'primary.main' : attention ? alpha(t.palette.error.main, 0.4) : 'divider',
          bgcolor: selected ? alpha(t.palette.primary.main, 0.08) : t.palette.mode === 'dark' ? 'rgba(255,255,255,0.03)' : LIGHT.paper,
          transition: 'border-color 120ms, background-color 120ms',
          '&:hover': { borderColor: selected ? 'primary.main' : 'text.disabled' },
          '&:focus-visible': { outline: `3px solid ${alpha(t.palette.primary.main, 0.5)}`, outlineOffset: 1 },
          '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
        })}>
        {children}
      </Box>
    </Box>
  )
}

/** A labelled figure inside a card (Outstanding, Available): a caption over the value, right-aligned on a wide window. */
export function CardFigure({ label, value, sub, subTone }: { label: string; value: ReactNode; sub?: ReactNode; subTone?: 'error' }) {
  return (
    <Box sx={{ textAlign: { md: 'right' }, minWidth: 0 }}>
      <Typography variant="caption" component="p" color="text.secondary">{label}</Typography>
      <Typography variant="subtitle2" component="p" sx={tabular}>{value}</Typography>
      {sub && <Typography variant="caption" component="p" color={subTone ?? 'text.secondary'} sx={tabular}>{sub}</Typography>}
    </Box>
  )
}

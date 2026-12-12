import { alpha, Box, LinearProgress, Typography } from '@mui/material'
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
 * One account as a full-width card. `columns` is the grid of its parts on a wide window (they stack below `md`); `attention` gives it a faint red edge (a late
 * loan). The clickable part is a button inside the list item, so the list still reads as a list; `actions` (the teller's own buttons on a time deposit) sit under
 * it in the same frame, outside the button, since a button may not hold another.
 */
export function AccountCard({ name, selected, attention, columns, onOpen, actions, children }: {
  name: string; selected: boolean; attention?: boolean; columns: string; onOpen: () => void; actions?: ReactNode; children: ReactNode
}) {
  return (
    <Box component="li"
      sx={(t) => ({
        borderRadius: `${SURFACE_RADIUS}px`, border: 1, overflow: 'hidden',
        borderColor: selected ? 'primary.main' : attention ? alpha(t.palette.error.main, 0.4) : 'divider',
        bgcolor: selected ? alpha(t.palette.primary.main, 0.08) : t.palette.mode === 'dark' ? 'rgba(255,255,255,0.03)' : LIGHT.paper,
        transition: 'border-color 120ms, background-color 120ms',
        '&:hover': { borderColor: selected ? 'primary.main' : 'text.disabled' },
        '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
      })}>
      <Box role="button" tabIndex={0} aria-label={name} aria-pressed={selected}
        onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
        sx={(t) => ({
          display: 'grid', alignItems: 'center', columnGap: 2, rowGap: 1, px: 1.5, py: 1.25, cursor: 'pointer',
          gridTemplateColumns: { xs: '1fr', md: columns }, borderRadius: `${SURFACE_RADIUS}px`,
          '&:focus-visible': { outline: `3px solid ${alpha(t.palette.primary.main, 0.5)}`, outlineOffset: -3 },
        })}>
        {children}
      </Box>
      {actions && <Box sx={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 0.75, px: 1.5, py: 0.75, borderTop: 1, borderColor: 'divider' }}>{actions}</Box>}
    </Box>
  )
}

/** A bar for how far along something is (principal repaid, a term run, a minimum reached), with one line under it. Colour is status: green, amber or red. */
export function CardBar({ value, label, tone, children }: { value: number; label: string; tone: 'success' | 'warning' | 'error' | 'primary'; children: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <LinearProgress variant="determinate" value={Math.min(100, Math.max(0, value))} color={tone} aria-label={label} sx={{ height: 6, borderRadius: 3, bgcolor: 'action.hover' }} />
      <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 0.5, ...tabular }}>{children}</Typography>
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

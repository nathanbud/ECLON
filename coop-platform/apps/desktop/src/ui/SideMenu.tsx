import { Box, IconButton, ListItem, ListItemButton, ListItemIcon, ListItemText, Tooltip, alpha } from '@mui/material'
import type { ReactNode } from 'react'
import { FiChevronsLeft, FiChevronsRight } from 'react-icons/fi'
import { SURFACE_RADIUS, tileFill, type Tint } from '../theme'

/**
 * The side menu of a screen with sections (Reports, Policies): a sticky glass column of rows with icons that folds to its icons, by its button or the
 * \ key outside a text field (useFoldedMenu, in foldedMenu.ts), remembered per screen on this computer.
 */

/** The fold button: {@code what} names the list ("report list", "policy list"). Hidden on narrow windows, where the menu sits above the page. */
export function FoldButton({ folded, onToggle, what }: { folded: boolean; onToggle: () => void; what: string }) {
  return (
    <Tooltip title={folded ? `Show the ${what} (\\)` : `Fold the ${what} to icons (\\)`} placement="right">
      <IconButton size="small" aria-label={folded ? `Show the ${what}` : `Fold the ${what}`} aria-expanded={!folded} onClick={onToggle}
        sx={{ display: { xs: 'none', md: 'inline-flex' }, flex: '0 0 auto' }}>
        {folded ? <FiChevronsRight /> : <FiChevronsLeft />}
      </IconButton>
    </Tooltip>
  )
}

/**
 * A row of the side menu: icon and name (and {@code end}, such as a count, after it), or (folded) the icon alone with the name in a tooltip and as its
 * accessible name. {@code note} is added to the row's accessible name ("Ledger accounts, 2 not chosen"): the end shows it to the eye only, and not at all when folded.
 */
export function MenuRow({ folded, label, icon, selected, onClick, strong = false, end, note }: {
  folded: boolean; label: string; icon: ReactNode; selected: boolean; onClick: () => void; strong?: boolean; end?: ReactNode; note?: string
}) {
  const name = note ? `${label}, ${note}` : label
  const row = (
    <ListItemButton selected={selected} aria-current={selected ? 'page' : undefined} aria-label={folded || note ? name : undefined} onClick={onClick}
      sx={{ py: 0.5, flex: folded ? '0 0 auto' : 1, width: folded ? 40 : undefined, justifyContent: folded ? 'center' : undefined, px: folded ? 0 : undefined, position: 'relative', borderRadius: `${SURFACE_RADIUS}px`,
        // the open section fills with the accent, as in the app's side menu
        '&.Mui-selected, &.Mui-selected:hover': { bgcolor: 'primary.main', color: 'primary.contrastText' }, '&.Mui-selected .MuiTypography-root, &.Mui-selected .MuiChip-root': { color: 'inherit', borderColor: 'currentColor' } }}>
      <ListItemIcon sx={{ minWidth: folded ? 0 : 30, color: selected ? 'inherit' : strong ? 'primary.main' : 'text.secondary', fontSize: 15 }}>{icon}</ListItemIcon>
      {!folded && <ListItemText primary={label} slotProps={strong ? { primary: { sx: { fontWeight: 600 } } } : undefined} />}
      {!folded && end}
    </ListItemButton>
  )
  // each row is a list item (an <li>), so a menu built from them is a proper list for screen readers
  return <ListItem disablePadding sx={{ display: 'flex' }}>{folded ? <Tooltip title={name} placement="right">{row}</Tooltip> : row}</ListItem>
}

/** An area's square, as on the home screen: the area's colour with its icon in white. */
export function AreaTile({ color, children, size = 44 }: { color: Tint; children: ReactNode; size?: number }) {
  return (
    <Box aria-hidden sx={{ flex: '0 0 auto', width: size, height: size, borderRadius: `${SURFACE_RADIUS}px`, display: 'grid', placeItems: 'center', color: 'common.white',
      fontSize: size / 2, bgcolor: tileFill[color], boxShadow: (t) => `0 6px 14px -6px ${alpha(tileFill[color], t.palette.mode === 'dark' ? 0.8 : 0.55)}` }}>
      {children}
    </Box>
  )
}

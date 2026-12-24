import { alpha, Avatar, Box, ButtonBase, Divider, ListItemIcon, Menu, MenuItem, Typography, useColorScheme, useTheme } from '@mui/material'
import { useState } from 'react'
import { FiChevronDown, FiCheck, FiKey, FiLogOut, FiMonitor, FiMoon, FiServer, FiSun } from 'react-icons/fi'
import { ROLE_WORDS, type Me } from '../api'
import { getServer } from '../http'
import { useColorway } from '../colorway'
import { COLORWAYS, MONO, type Colorway } from '../theme'

/** "Juana Dela Cruz" → "JC": the first and last word's first letters. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  return ((words[0][0] ?? '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
}

const THEMES = [['light', 'Light', FiSun], ['dark', 'Dark', FiMoon], ['system', 'Same as this computer', FiMonitor]] as const

/** The signed-in person at the header's right: avatar, name and role; opens a menu with who they are, the server, the colour theme, Change password and Sign out. */
export function UserMenu({ me, onPassword, onSignOut }: { me: Me; onPassword: () => void; onSignOut: () => void }) {
  const t = useTheme()
  const { mode, setMode } = useColorScheme()
  const { color, setColor } = useColorway()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const open = !!anchor
  const close = () => setAnchor(null)
  const server = getServer() || window.location.origin
  const avatar = (size: number) => (
    <Avatar sx={{ width: size, height: size, fontSize: size * 0.4, fontWeight: 600, bgcolor: alpha(t.palette.primary.main, 0.14), color: 'primary.main' }}>{initials(me.fullName)}</Avatar>
  )

  return (
    <>
      <ButtonBase id="user-button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? 'user-menu' : undefined} aria-label={`Account: ${me.fullName}, ${ROLE_WORDS[me.role]}`}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 0.5, pr: 1, py: 0.5, borderRadius: 999, transition: 'background-color 150ms',
          bgcolor: open ? 'mint' : 'transparent', '&:hover': { bgcolor: 'mint' }, '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 2 } }}>
        {avatar(30)}
        <Box sx={{ textAlign: 'left', display: { xs: 'none', md: 'block' }, lineHeight: 1.2 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.25 }}>{me.fullName}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2 }}>{ROLE_WORDS[me.role]}</Typography>
        </Box>
        <Box component={FiChevronDown} aria-hidden sx={{ color: 'text.secondary', transition: 'transform 200ms', transform: open ? 'rotate(180deg)' : 'none',
          '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }} />
      </ButtonBase>
      <Menu id="user-menu" anchorEl={anchor} open={open} onClose={close} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ list: { 'aria-labelledby': 'user-button', dense: true }, paper: { sx: { mt: 1, width: 280, borderRadius: '12px', border: 1, borderColor: 'divider',
          boxShadow: `0 12px 28px -10px ${alpha(t.palette.common.black, 0.25)}` } } }}>
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', px: 2, pt: 1, pb: 1.5 }}>
          {avatar(40)}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap>{me.fullName}</Typography>
            <Typography variant="body2" color="text.secondary" noWrap>{me.username} · {ROLE_WORDS[me.role]}</Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mx: 2, mb: 1, px: 1, py: 0.75, borderRadius: 1, bgcolor: 'background.default', color: 'text.secondary' }}>
          <FiServer aria-hidden />
          <Typography variant="caption" noWrap title={server} sx={MONO}>{server}</Typography>
        </Box>
        <Divider />
        <Typography variant="caption" color="text.secondary" component="p" sx={{ px: 2, pt: 1 }}>Colour theme</Typography>
        {THEMES.map(([value, label, Icon]) => (
          <MenuItem key={value} role="menuitemradio" aria-checked={mode === value} onClick={() => setMode(value)}>
            <ListItemIcon><Icon /></ListItemIcon><Box component="span" sx={{ flex: 1 }}>{label}</Box>{mode === value && <FiCheck aria-hidden />}
          </MenuItem>
        ))}
        <Typography variant="caption" color="text.secondary" component="p" sx={{ px: 2, pt: 1 }}>Main colour</Typography>
        {/* items of the menu itself, side by side, so the arrow keys reach them */}
        {(Object.keys(COLORWAYS) as Colorway[]).map((c, i) => (
          <MenuItem key={c} role="menuitemradio" aria-checked={color === c} aria-label={COLORWAYS[c].label} title={COLORWAYS[c].label} onClick={() => setColor(c)}
            sx={{ display: 'inline-flex', width: 48, height: 40, p: 0, ml: i === 0 ? 1 : 0, mb: 0.5, justifyContent: 'center', borderRadius: 1 }}>
            <Box component="span" sx={{ width: 24, height: 24, borderRadius: '50%', display: 'grid', placeItems: 'center', color: '#fff', bgcolor: COLORWAYS[c].light.main }}>{color === c && <FiCheck aria-hidden />}</Box>
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => { close(); onPassword() }}>
          <ListItemIcon><FiKey /></ListItemIcon>Change password
        </MenuItem>
        <MenuItem onClick={() => { close(); onSignOut() }} sx={{ color: 'error.main' }}>
          <ListItemIcon sx={{ color: 'inherit' }}><FiLogOut /></ListItemIcon>Sign out
        </MenuItem>
      </Menu>
    </>
  )
}

import { Box, Button, ButtonBase, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { FiMonitor, FiMoon, FiSun } from 'react-icons/fi'
import { RADIUS, useThemeMode, type AppLook, type ThemeMode } from '../theme'
import { ColourChoice } from './ColourChoice'
import { radioKeys } from './radioKeys'

const THEMES: { value: ThemeMode; label: string; icon: ReactNode }[] = [
  { value: 'light', label: 'Light', icon: <FiSun /> },
  { value: 'dark', label: 'Dark', icon: <FiMoon /> },
  { value: 'system', label: 'System', icon: <FiMonitor /> },
]
const LOOKS: { value: AppLook; label: string }[] = [{ value: 'classic', label: 'Classic' }, { value: 'minimal', label: 'Minimal' }, { value: 'modern', label: 'Modern' }]

/** Three choices side by side in one track, the chosen one raised. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <Box role="radiogroup" aria-label={label} onKeyDown={radioKeys} sx={{ display: 'grid', gridTemplateColumns: `repeat(${options.length}, 1fr)`, gap: '2px', p: '2px', borderRadius: `${RADIUS + 2}px`, bgcolor: 'action.hover' }}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <ButtonBase key={o.value} role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)}
            sx={{
              height: 28, gap: 0.5, borderRadius: `${RADIUS}px`, typography: 'body2', fontWeight: on ? 600 : 400, color: on ? 'primary.contrastText' : 'text.secondary', bgcolor: on ? 'primary.main' : 'transparent',
              transition: 'background-color 160ms, color 160ms', '&:hover': { bgcolor: on ? undefined : 'action.selected' },
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'text.primary', outlineOffset: 1 },
            }}
          >{o.icon && <Box aria-hidden sx={{ display: 'flex', fontSize: 13 }}>{o.icon}</Box>}{o.label}</ButtonBase>
        )
      })}
    </Box>
  )
}

/**
 * How the app looks, for this person on this computer, in the account menu: the theme (or the computer's own setting), the look and the colour. Each applies at once, and the menu stays
 * open, so they can be tried one after another. `onQuick` opens the choice of the home page's Quick Access.
 */
export function Appearance({ onQuick }: { onQuick: () => void }) {
  const { mode, setMode, look, setLook } = useThemeMode()
  const name = (text: string) => <Typography aria-hidden variant="body1" component="span" color="text.secondary">{text}</Typography>
  return (
    <Box component="section" aria-label="Appearance">
      <Typography variant="subtitle2" component="h2" sx={{ mb: 1 }}>Appearance</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'center', columnGap: 2, rowGap: 1.25 }}>
        {name('Theme')}<Choice label="Theme" value={mode} options={THEMES} onChange={setMode} />
        {name('Look')}<Choice label="Look" value={look} options={LOOKS} onChange={setLook} />
        {name('Colour')}<ColourChoice />
        {name('Quick Access')}<Button variant="outlined" size="small" aria-label="Choose the screens on Quick Access" onClick={onQuick}>Choose screens…</Button>
      </Box>
    </Box>
  )
}

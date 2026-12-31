import type { Theme } from '@mui/material'
import { LIGHT, NIGHT } from './glass'
import { RADIUS } from './theme'

/** The title bar's flat icon button, shared with the toolbars of windows that copy the title bar (the person's window in Settings > Users). */
export const flatIcon = { flexShrink: 0, borderRadius: `${RADIUS}px`, p: 0.5, fontSize: 15, color: 'inherit', opacity: 0.8, '&:hover': { opacity: 1 }, '&.Mui-disabled': { opacity: 0.4, color: 'inherit' } } as const

/** The title bar's look: height, colour of its text, blurred bar and hairline. Toolbars that copy the title bar use it too. */
export const titleBar = (t: Theme) => ({
  height: 44, userSelect: 'none' as const, color: t.palette.mode === 'dark' ? '#CCCCCC' : '#4D4D4D',
  backdropFilter: 'saturate(180%) blur(20px)',
  backgroundColor: t.palette.mode !== 'dark' ? LIGHT.bar : t.minimal ? 'rgba(28,28,30,0.72)' : NIGHT.bar,
  borderBottom: `1px solid ${t.palette.divider}`,
})

import { alpha, type Theme } from '@mui/material'
import { LIGHT, NIGHT } from '../glass'

/** Status colours only: green done or passed, amber to review or not today, red failed; grey for nothing yet. */
export type Tone = 'success' | 'warning' | 'error' | 'neutral'
export const toneColor = (t: Theme, tone: Tone) => (tone === 'neutral' ? t.palette.text.secondary : t.palette[tone].main)

/** The list the End Day checks and the end-of-day jobs sit in: one full-width card under another. */
export const tileGrid = { listStyle: 'none', m: 0, px: 1.5, pb: 1.5, pt: 0, display: 'grid', gap: 0.75, gridTemplateColumns: '1fr' } as const


/**
 * The background of a screen's status panel (Business Day's day and End Day, Starter setup's standing and Load): a wash of the status colour from the
 * left that fades out, over the glass panel. {@code strength} is the wash at the left in the light theme (the dark theme takes a little more).
 */
export const statusPanel = (t: Theme, tone: Tone, strength = 0.12, fade = 0.03, reach = 65) =>
  `linear-gradient(110deg, ${alpha(toneColor(t, tone), t.palette.mode === 'dark' ? strength + 0.08 : strength)} 0%, ${alpha(toneColor(t, tone), fade)} ${reach}%), ${t.palette.mode !== 'dark' ? LIGHT.panel : t.minimal ? 'rgba(40,40,46,0.6)' : NIGHT.panel}`

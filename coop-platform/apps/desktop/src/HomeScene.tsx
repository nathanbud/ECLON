import { Box, useTheme } from '@mui/material'

const W = 1400
const H = 280
const LINES = 18

/** Thin curves, each a step between a first and a last one, so together they read as one slow, twisting ribbon. */
const RIBBON = Array.from({ length: LINES }, (_, i) => {
  const p = i / (LINES - 1)
  const y = (first: number, last: number) => (first + (last - first) * p).toFixed(1)
  return `M300 ${y(250, 130)} C560 ${y(300, 40)} 720 ${y(20, 230)} 940 ${y(90, 190)} S1240 ${y(230, 60)} ${W} ${y(30, 170)}`
})

/** The backdrop behind the greeting: faint flowing lines in the person's colour, fading into the page at every side but the right. Decoration only; the Minimal look has none. */
export default function HomeScene() {
  const t = useTheme()
  if (t.minimal) return null
  const fade = 'linear-gradient(to right, transparent 30%, black 70%), linear-gradient(to bottom, transparent, black 25%, black 60%, transparent)'
  return (
    <Box
      component="svg" aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMin slice"
      sx={{
        position: 'absolute', top: 0, right: 0, width: '100%', maxWidth: W, height: H, pointerEvents: 'none', maskImage: fade, maskComposite: 'intersect',
        fill: 'none', stroke: t.palette.primary.main, strokeWidth: 1.2, opacity: t.palette.mode === 'dark' ? 0.32 : 0.28,
      }}
    >
      {RIBBON.map((d) => <path key={d} d={d} />)}
    </Box>
  )
}

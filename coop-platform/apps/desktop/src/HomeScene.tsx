import { Box, useTheme } from '@mui/material'
import { HOME } from './glass'

const W = 1400
const H = 280

/** A row of pines climbing to the right. Heights vary by a fixed pattern, so the drawing never changes between renders. */
const PINES = (() => {
  let d = `M760 ${H}`
  for (let x = 760, i = 0; x <= W; x += 9, i++) {
    const p = (x - 760) / (W - 760)
    const ground = 262 - 120 * p ** 1.3
    const tall = 9 + ((i * 7) % 11) + 9 * p
    d += ` L${x} ${ground.toFixed(1)} L${x + 4.5} ${(ground - tall).toFixed(1)}`
  }
  return `${d} L${W + 9} ${H} Z`
})()

/** The landscape behind the greeting: hills, a low sun and pines, drawn in the theme's colours and fading into the page at its left and bottom. Decoration only; the Minimal look has none. */
export default function HomeScene() {
  const t = useTheme()
  if (t.minimal) return null
  const c = HOME[t.palette.mode]
  const fade = 'linear-gradient(to right, transparent, black 45%), linear-gradient(to bottom, black 62%, transparent)'
  return (
    <Box
      component="svg" aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMin slice"
      sx={{ position: 'absolute', top: 0, right: 0, width: '100%', maxWidth: W, height: H, pointerEvents: 'none', maskImage: fade, maskComposite: 'intersect' }}
    >
      <defs>
        <linearGradient id="home-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c.sky} stopOpacity="0.35" /><stop offset="1" stopColor={c.sky} /></linearGradient>
        <radialGradient id="home-glow" cx="1130" cy="165" r="430" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={c.glow} /><stop offset="0.25" stopColor={c.glow} stopOpacity="0.5" /><stop offset="0.6" stopColor={c.glow} stopOpacity="0.13" /><stop offset="1" stopColor={c.glow} stopOpacity="0" /></radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#home-sky)" />
      <rect width={W} height={H} fill="url(#home-glow)" />
      <path fill={c.far} d={`M200 ${H} L200 190 C330 150 420 130 520 158 S700 190 800 170 S1000 175 1100 200 L${W} 190 L${W} ${H} Z`} />
      <path fill={c.hill} d={`M480 ${H} C600 215 700 195 780 150 C840 118 880 92 930 90 C985 90 1030 130 1100 155 C1190 185 1290 200 ${W} 205 L${W} ${H} Z`} />
      <path fill={c.near} d={`M300 ${H} C450 225 560 200 680 215 S900 190 1010 212 S1250 235 ${W} 215 L${W} ${H} Z`} />
      <path fill={c.trees} d={PINES} />
    </Box>
  )
}

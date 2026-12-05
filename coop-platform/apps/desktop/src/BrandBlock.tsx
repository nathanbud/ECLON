import { Box, keyframes, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { apiUrl, getBranding, type Branding } from './api'
import { brand } from './brand'
import { appVersion, versionLabel } from './version'
import { Logo } from './TopBar'
import { tileFill } from './theme'

const drift = keyframes`0% { transform: rotate(0deg) translateX(14%) rotate(0deg); } 100% { transform: rotate(360deg) translateX(14%) rotate(-360deg); }`
const turn = keyframes`to { transform: rotate(360deg); }`
const breathe = keyframes`0%, 100% { transform: scale(1); opacity: 0.55; } 50% { transform: scale(1.08); opacity: 0.8; }`

/** A soft, slowly moving glow behind the sign-in logo: three blurred colours drifting round it and a faint turning ring. Decorative only; still for people who ask for less motion. */
function Aura({ size }: { size: number }) {
  const blob = (color: string, seconds: number, delay: number, scale: number) => ({
    position: 'absolute', inset: `${(1 - scale) * 50}%`, borderRadius: '50%', bgcolor: color, filter: `blur(${Math.round(size * 0.16)}px)`, opacity: 0.38,
    animation: `${drift} ${seconds}s linear ${delay}s infinite`,
  }) as const
  return (
    <Box aria-hidden sx={{
      position: 'absolute', left: '50%', top: '50%', width: size * 1.7, height: size * 1.7, transform: 'translate(-50%, -50%)', pointerEvents: 'none', zIndex: 0,
      '& *': { '@media (prefers-reduced-motion: reduce)': { animation: 'none !important' } },
    }}>
      <Box sx={{ position: 'absolute', inset: 0, animation: `${breathe} 9s ease-in-out infinite` }}>
        <Box sx={blob(tileFill.indigo, 26, 0, 0.62)} />
        <Box sx={blob(tileFill.teal, 32, -11, 0.55)} />
        <Box sx={blob(tileFill.blue, 38, -23, 0.5)} />
      </Box>
      <Box sx={{
        position: 'absolute', inset: '14%', borderRadius: '50%', opacity: 0.22, animation: `${turn} 48s linear infinite`,
        background: `conic-gradient(from 0deg, transparent 0deg, ${tileFill.indigo} 70deg, transparent 150deg, ${tileFill.teal} 230deg, transparent 320deg)`,
        mask: 'radial-gradient(circle, transparent 64%, #000 65%, #000 66%, transparent 67%)',
        WebkitMask: 'radial-gradient(circle, transparent 64%, #000 65%, #000 66%, transparent 67%)',
      }} />
    </Box>
  )
}

/** The sign-in screen's wording: what the SUPERADMIN set, or the defaults in brand.ts where nothing is set (or the server cannot be asked). */
export function useBranding() {
  const q = useQuery({ queryKey: ['branding'], queryFn: getBranding, staleTime: 60_000, retry: false })
  const b: Branding | undefined = q.data
  return {
    name: b?.coopName || brand.product,
    custom: !!b?.coopName,
    tagline: b?.tagline || null,
    logo: b?.hasLogo ? apiUrl(`/api/public/branding/logo?v=${b.version}`) : null,
  }
}

/** The cooperative's mark: its own logo when one is set, otherwise the Coop Platform mark. */
export function Mark({ size, logo, alt }: { size: number; logo?: string | null; alt: string }) {
  if (logo) return <Box component="img" src={logo} alt={`${alt} logo`} sx={{ width: size, height: size, objectFit: 'contain' }} />
  return <Box sx={{ display: 'flex', '& svg': { width: size, height: size } }}><Logo /></Box>
}

/** The logo (2.5 inches, 240 px, on the sign-in screen), name and tagline as the sign-in screen shows them; the settings form shows the same block as a live preview. */
export function BrandBlock({ name, tagline, logo, custom, size = 240, scale = 1, aura = false }: { name: string; tagline: string | null; logo: string | null; custom: boolean; size?: number; scale?: number; aura?: boolean }) {
  // A long name is set a little smaller so it keeps to two or three lines.
  const fit = name.length > 56 ? 0.68 : name.length > 36 ? 0.82 : 1
  return (
    <Box sx={{ textAlign: 'center' }}>
      <Box sx={{ display: 'inline-flex', position: 'relative', mb: 3 * scale }}>{aura && <Aura size={size} />}<Box sx={{ position: 'relative', zIndex: 1, display: 'inline-flex' }}><Mark size={size} logo={logo} alt={name} /></Box></Box>
      <Typography component="h1" sx={{ fontSize: { xs: 44 * scale * fit, lg: 60 * scale * fit }, fontWeight: 700, letterSpacing: '-0.035em', lineHeight: 1.1, overflowWrap: 'anywhere' }}>{name}</Typography>
      {tagline
        ? <Typography sx={{ mt: 1.5 * scale, fontSize: 24 * scale, lineHeight: 1.4, maxWidth: 540, mx: 'auto' }} color="text.secondary">{tagline}</Typography>
        : !custom && <Typography sx={{ mt: 1.25, fontSize: 14 * scale, fontWeight: 600 }} color="text.secondary">{brand.coop}</Typography>}
    </Box>
  )
}

/** The line naming the system, set at the foot of the left side and aligned to its left edge. */
export function SystemLine({ custom, size = 15 }: { custom: boolean; size?: number }) {
  return (
    <>
      <Typography sx={{ fontSize: size }} color="text.secondary">{custom ? `${brand.product} · ${brand.system}` : brand.system}</Typography>
      {/* Below it, the build the person is running: useful to quote when asking for help. */}
      <Typography title={`Built ${appVersion.date}`} sx={{ fontSize: size - 1, mt: 0.25, fontVariantNumeric: 'tabular-nums' }} color="text.secondary">{versionLabel}</Typography>
      <Typography sx={{ fontSize: size - 1, mt: 0.25 }} color="text.secondary">Developed By: {brand.developer}</Typography>
    </>
  )
}

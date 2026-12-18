import { alpha, Box, keyframes, Typography } from '@mui/material'
import { useQuery } from '@tanstack/react-query'
import { apiUrl, getBranding, type Branding } from './api'
import { brand } from './brand'
import { appVersion, versionLabel } from './version'
import { Logo } from './TopBar'

// Each light crosses in the first part of its cycle, then rests unseen, so at most one or two are ever in view.
const streak = keyframes`0% { transform: translateX(-100%); opacity: 0; } 12% { opacity: 1; } 50% { opacity: 1; } 62% { transform: translateX(330%); opacity: 0; } 100% { transform: translateX(330%); opacity: 0; }`

/** A few faint hairlines drifting left to right behind the sign-in logo, slowly and at different times, fading at the edges. Decorative only; none for people who ask for less motion. */
const STREAKS: { top: number; len: number; seconds: number; delay: number; strength: number }[] = [
  { top: 30, len: 30, seconds: 9, delay: 0, strength: 0.45 },
  { top: 52, len: 22, seconds: 11, delay: -4.5, strength: 0.3 },
  { top: 71, len: 26, seconds: 10, delay: -7.5, strength: 0.38 },
]

function Aura({ size }: { size: number }) {
  return (
    <Box aria-hidden sx={{
      position: 'absolute', left: '50%', top: '50%', width: size * 2.4, height: size * 1.2, transform: 'translate(-50%, -50%)', pointerEvents: 'none', zIndex: 0, overflow: 'hidden',
      mask: 'radial-gradient(ellipse 50% 50% at center, #000 30%, transparent 100%)', WebkitMask: 'radial-gradient(ellipse 50% 50% at center, #000 30%, transparent 100%)',
      '@media (prefers-reduced-motion: reduce)': { display: 'none' },
    }}>
      {STREAKS.map((l, i) => (
        <Box key={i} sx={(t) => ({
          position: 'absolute', left: 0, top: `${l.top}%`, width: `${l.len}%`, height: '1px',
          background: `linear-gradient(90deg, transparent, ${alpha(t.palette.primary.main, l.strength)} 80%, transparent)`, opacity: 0,
          animation: `${streak} ${l.seconds}s cubic-bezier(.4,0,.6,1) ${l.delay}s infinite`,
        })} />
      ))}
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
    address: b?.address || null,
    tin: b?.tin || null,
    cdaRegNo: b?.cdaRegNo || null,
    logo: b?.hasLogo ? apiUrl(`/api/public/branding/logo?v=${b.version}`) : null,
  }
}

/** The cooperative's mark: its own logo when one is set, otherwise the Coop Platform mark. */
export function Mark({ size, logo, alt }: { size: number; logo?: string | null; alt: string }) {
  if (logo) return <Box component="img" src={logo} alt={`${alt} logo`} sx={{ width: size, height: size, objectFit: 'contain' }} />
  return <Box sx={{ display: 'flex', '& svg': { width: size, height: size } }}><Logo /></Box>
}

/** The logo (2.5 inches, 240 px, on the sign-in screen), name, tagline, address, TIN and CDA Registration No. as the sign-in screen shows them; the settings form shows the same block as a live preview. */
export function BrandBlock({ name, tagline, address = null, tin = null, cdaRegNo = null, logo, custom, size = 240, scale = 1, aura = false }: { name: string; tagline: string | null; address?: string | null; tin?: string | null; cdaRegNo?: string | null; logo: string | null; custom: boolean; size?: number; scale?: number; aura?: boolean }) {
  // A long name is set a little smaller so it keeps to two or three lines.
  const fit = name.length > 56 ? 0.68 : name.length > 36 ? 0.82 : 1
  return (
    <Box sx={{ textAlign: 'center' }}>
      <Box sx={{ display: 'inline-flex', position: 'relative', mb: 3 * scale }}>{aura && <Aura size={size} />}<Box sx={{ position: 'relative', zIndex: 1, display: 'inline-flex' }}><Mark size={size} logo={logo} alt={name} /></Box></Box>
      <Typography component="h1" sx={{ fontSize: { xs: 44 * scale * fit, lg: 60 * scale * fit }, fontWeight: 700, letterSpacing: '-0.035em', lineHeight: 1.1, overflowWrap: 'anywhere' }}>{name}</Typography>
      {tagline
        ? <Typography sx={{ mt: 1.5 * scale, fontSize: 24 * scale, lineHeight: 1.4, maxWidth: 540, mx: 'auto' }} color="text.secondary">{tagline}</Typography>
        : !custom && <Typography sx={{ mt: 1.25, fontSize: 14 * scale, fontWeight: 600 }} color="text.secondary">{brand.coop}</Typography>}
      {address && <Typography sx={{ mt: 1.5 * scale, fontSize: 16 * scale, lineHeight: 1.4, maxWidth: 540, mx: 'auto' }} color="text.secondary">{address}</Typography>}
      {tin && <Typography sx={{ mt: 0.5 * scale, fontSize: 16 * scale, fontVariantNumeric: 'tabular-nums' }} color="text.secondary">TIN {tin}</Typography>}
      {cdaRegNo && <Typography sx={{ mt: 0.5 * scale, fontSize: 16 * scale, fontVariantNumeric: 'tabular-nums' }} color="text.secondary">CDA Registration No. {cdaRegNo}</Typography>}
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

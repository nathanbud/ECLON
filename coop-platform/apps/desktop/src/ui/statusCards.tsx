import { alpha, Box, Chip, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { InfoTip } from '../appleUi'
import { SURFACE_RADIUS } from '../theme'
import { toneColor, type Tone } from './statusTone'

// The status cards of the Business Day and Starter setup screens: an icon square per subject, a card heading saying how it stands, and full-width
// rows that take their status colour only when they need attention.

/** A small rounded square with an icon, tinted in a status colour (or the accent, for the screen's own mark). */
export function Mark({ icon, tone, size }: { icon: ReactNode; tone: Tone | 'primary'; size: number }) {
  return (
    <Box aria-hidden sx={(t) => {
      const c = tone === 'primary' ? t.palette.primary.main : tone === 'neutral' ? t.palette.text.secondary : t.palette[tone].main
      return { width: size, height: size, flex: 'none', display: 'grid', placeItems: 'center', borderRadius: `${Math.round(size * 0.28)}px`, color: c, bgcolor: alpha(c, 0.13), fontSize: Math.round(size * 0.52), lineHeight: 0 }
    }}>{icon}</Box>
  )
}

/** The heading of a card: a small icon square, the title, a line saying how it stands, and its actions on the right. */
export function CardHead({ icon, tone = 'neutral', title, status, about, children }: { icon: ReactNode; tone?: Tone; title: string; status?: ReactNode; about?: ReactNode; children?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, pt: 1.25, pb: 1, flexWrap: 'wrap' }}>
      <Mark tone={tone} icon={icon} size={28} />
      <Box sx={{ flex: 1, minWidth: 140 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          <Typography variant="h6" component="h2">{title}</Typography>
          {about && <InfoTip label={`About ${title}`}>{about}</InfoTip>}
        </Box>
        {status && <Typography variant="body2" color="text.secondary">{status}</Typography>}
      </Box>
      {/* The card's actions keep to the right, even when they wrap under the title. */}
      {children && <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>{children}</Box>}
    </Box>
  )
}

/** One full-width card of a status list: what it is about, what was found, and a chip saying how it stands; the card takes its status colour only when it needs attention. */
export function StatusTile({ name, tone, calm, icon, label, detail, detailColor = 'text.secondary', chip, foot }: {
  name: string; tone: Tone; calm: boolean; icon: ReactNode; label: string; detail: ReactNode; detailColor?: string; chip: string; foot?: ReactNode
}) {
  return (
    <Box component="li" aria-label={name}
      sx={(t) => ({
        display: 'flex', alignItems: 'center', gap: 1.25, py: 0.75, px: 1.25, minWidth: 0, borderRadius: `${SURFACE_RADIUS}px`, border: 1,
        borderColor: calm ? 'divider' : alpha(toneColor(t, tone), 0.45), bgcolor: alpha(toneColor(t, tone), calm ? 0.05 : 0.08),
      })}>
      <Mark tone={tone} icon={icon} size={26} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" component="p">{label}</Typography>
        {detail && <Typography variant="body2" color={detailColor}>{detail}</Typography>}
      </Box>
      <Box sx={{ flex: 'none', textAlign: 'right' }}>
        <Chip size="small" variant="outlined" color={tone === 'neutral' ? 'default' : tone} label={chip} />
        {foot && <Typography variant="caption" component="p" color="text.secondary" sx={{ mt: 0.25 }}>{foot}</Typography>}
      </Box>
    </Box>
  )
}


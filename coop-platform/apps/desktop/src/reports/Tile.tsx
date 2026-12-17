import { Box, Typography, alpha } from '@mui/material'

const tabular = { fontVariantNumeric: 'tabular-nums' } as const

/** A headline figure of a report: its name, the figure and a line under it, tinted when it warns. */
export default function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'error' | 'warning' }) {
  return (
    <Box sx={(t) => ({ p: 1.5, borderRadius: 2, border: 1, borderColor: tone ? alpha(t.palette[tone].main, 0.4) : 'divider', bgcolor: tone ? alpha(t.palette[tone].main, 0.06) : 'transparent', minWidth: 0 })}>
      <Typography variant="body2" sx={{ fontWeight: 600 }} color="text.secondary">{label}</Typography>
      <Typography sx={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.01em', ...tabular, overflowWrap: 'anywhere' }} color={tone ? `${tone}.main` : 'text.primary'}>{value}</Typography>
      {sub && <Typography variant="body2" color="text.secondary">{sub}</Typography>}
    </Box>
  )
}

import type { Theme } from '@mui/material'

/** One colour per age bucket, from on time (green) to over a year late (dark red), from the theme's palette; shared by the aging and PAR reports. */
export function bucketColor(t: Theme, i: number): string {
  const p = t.palette
  return [p.success.main, p.info.main, p.warning.light, p.warning.main, p.error.light, p.error.main, p.error.dark][Math.min(i, 6)]
}

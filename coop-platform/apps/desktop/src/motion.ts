import { keyframes } from '@mui/material'

const rise = keyframes`from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; }`
const fade = keyframes`from { opacity: 0; } to { opacity: 1; }`
// A glass surface arriving: its blur and size settle together, so it reads as a material, not a plain fade (apple-design, Materials).
const materialize = keyframes`from { opacity: 0; transform: scale(0.96); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; }`

/**
 * Less motion, not none (apple-design, Reduced motion): when the system asks for less, an entrance becomes a short cross-fade, so what appeared is still
 * seen arriving, without movement. Spread into an entrance's sx after its animation.
 */
export const REDUCED_MOTION = { '@media (prefers-reduced-motion: reduce)': { animation: `${fade} 160ms ease-out both` } } as const

/** A short fade-and-rise for something that has just appeared; a cross-fade when the system asks for less motion. */
export const appear = {
  animation: `${rise} 260ms cubic-bezier(0.22, 1, 0.36, 1) both`,
  ...REDUCED_MOTION,
} as const

/** A dialog or other glass surface arriving: fade, scale and blur together; a cross-fade when the system asks for less motion. */
export const materializeIn = {
  animation: `${materialize} 260ms cubic-bezier(0.22, 1, 0.36, 1) both`,
  ...REDUCED_MOTION,
} as const

/**
 * The colour themes a person can pick in the account menu (Appearance > Colour). Each is one accent as [light theme, dark theme]: the light one carries white text at 5:1 or more and reads
 * as text on the canvas at 4.5:1 or more; the dark one is light and carries dark text. The cooperative's default is set by an administrator (green unless changed);
 * a person's own choice is kept on this computer, per user.
 */
export const ACCENTS = [
  { id: 'green', label: 'Green', light: '#2F7A4F', dark: '#6FCF97' },
  { id: 'blue', label: 'Blue', light: '#0A6CDC', dark: '#4DA3FF' },
  { id: 'teal', label: 'Teal', light: '#0F7A8C', dark: '#5AC8D8' },
  { id: 'purple', label: 'Purple', light: '#7A4BB5', dark: '#BFA0F0' },
  { id: 'rose', label: 'Rose', light: '#B0365A', dark: '#F28BA8' },
  { id: 'graphite', label: 'Graphite', light: '#4A4F57', dark: '#C2C7CE' },
] as const

export type AccentId = (typeof ACCENTS)[number]['id']
export const DEFAULT_ACCENT: AccentId = 'green'
/** Text on the dark theme's light accents. */
export const ON_DARK_ACCENT = '#0B1F14'

export const isAccent = (v: unknown): v is AccentId => typeof v === 'string' && ACCENTS.some((a) => a.id === v)
export const accentOf = (id: AccentId) => ACCENTS.find((a) => a.id === id) ?? ACCENTS[0]

type Hsl = [h: number, s: number, l: number]
function toHsl(r: number, g: number, b: number): Hsl {
  const [x, y, z] = [r / 255, g / 255, b / 255]
  const max = Math.max(x, y, z), min = Math.min(x, y, z), d = max - min, l = (max + min) / 2
  if (!d) return [0, 0, l]
  const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l]
}
function toRgb([h, s, l]: Hsl) {
  const a = s * Math.min(l, 1 - l)
  return [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))) })
}
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/**
 * The app's surfaces (page, cards, title bar, shadows) in the hue of a chosen accent: every colour in a CSS value keeps its lightness, so text on it reads as before, and greys
 * stay grey. Green, the default, has the surfaces as they were designed (faintly green in light, navy in dark); Graphite is nearly grey.
 */
export function inHueOf(id: AccentId, css: string): string {
  if (id === DEFAULT_ACCENT) return css
  const [hue] = toHsl(...rgbOf(accentOf(id).light))
  const turn = (r: number, g: number, b: number) => { const [, s, l] = toHsl(r, g, b); return toRgb([hue, id === 'graphite' ? s * 0.25 : s, l]) }
  return css
    .replace(/#[0-9A-Fa-f]{6}\b/g, (hex) => `#${turn(...rgbOf(hex)).map((v) => v.toString(16).padStart(2, '0')).join('')}`)
    .replace(/rgba\((\d+), ?(\d+), ?(\d+),/g, (_, r, g, b) => `rgba(${turn(+r, +g, +b).join(',')},`)
}
export const surfacesOf = <T extends Record<string, string>>(id: AccentId, tokens: T) =>
  Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, inHueOf(id, v)])) as Record<keyof T, string>

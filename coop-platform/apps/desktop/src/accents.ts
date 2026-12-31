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

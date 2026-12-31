import { describe, expect, it } from 'vitest'
import { ACCENTS, inHueOf, ON_DARK_ACCENT, surfacesOf } from './accents'
import { LIGHT, NIGHT } from './glass'

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }

describe('surfaces in the chosen colour', () => {
  it('leaves the default as designed and turns every other colour', () => {
    expect(surfacesOf('green', NIGHT)).toEqual(NIGHT)
    expect(surfacesOf('green', LIGHT)).toEqual(LIGHT)
    const canvases = ACCENTS.map((a) => surfacesOf(a.id, NIGHT).canvas)
    expect(new Set(canvases).size).toBe(ACCENTS.length)
    expect(inHueOf('rose', NIGHT.card)).toMatch(/^linear-gradient\(160deg, rgba\(\d+,\d+,\d+, ?0\.74\), rgba\(\d+,\d+,\d+, ?0\.74\)\)$/)
  })

  it('keeps black, white and greys as they are', () => {
    expect(inHueOf('purple', 'rgba(0,0,0,0.07)')).toBe('rgba(0,0,0,0.07)')
    expect(inHueOf('purple', '#FFFFFF')).toBe('#ffffff')
  })

  it.each(ACCENTS)('$label keeps text readable on its own surfaces (WCAG AA 4.5:1)', (a) => {
    const night = surfacesOf(a.id, NIGHT), day = surfacesOf(a.id, LIGHT)
    for (const [text, on] of [[night.secondary, night.paper], [a.dark, night.paper], [a.dark, night.canvas], [ON_DARK_ACCENT, a.dark], ['#F5F5F7', night.paper],
      [a.light, day.paper], [a.light, day.canvas], ['#FFFFFF', a.light], ['#636366', day.canvas], ['#A85800', day.canvas]])
      expect(contrast(text, on), `${text} on ${on}`).toBeGreaterThanOrEqual(4.5)
  })
})

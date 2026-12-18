import { describe, expect, it } from 'vitest'
import { cdaFits } from './cda'

describe('cdaFits', () => {
  it('lets each type take only its own CDA groups', () => {
    expect(cdaFits('11110', 1)).toBe(true)
    expect(cdaFits('11110', 2)).toBe(false)
    expect(cdaFits('21110', 2)).toBe(true)
    expect(cdaFits('30810', 3)).toBe(true)
    expect(cdaFits('40110', 4)).toBe(true)
    for (const c of ['51000', '61110', '73110', '91000']) expect(cdaFits(c, 5)).toBe(true)
    for (const t of [4, 5, 6]) expect(cdaFits('81300', t)).toBe(true)
    expect(cdaFits('81300', 1)).toBe(false)
    expect(cdaFits('', 1)).toBe(false)
  })
})

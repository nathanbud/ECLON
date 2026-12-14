import { describe, expect, it } from 'vitest'
import { FRESH_GROUPS, GROUPS, GROUP_KEYS, SECTION_KEYS, TABS, TAB_KEYS, groupForKey, sectionForKey } from './constants'

describe('profile tabs', () => {
  it('keeps one key for every tab, in the same order', () => {
    expect(TAB_KEYS.length).toBe(TABS.length)
    expect(TAB_KEYS[TABS.indexOf('Beneficiaries')]).toBe('beneficiaries')
    expect(TAB_KEYS[TABS.indexOf('Spouse Info')]).toBe('spouse')
  })

  it('puts Beneficiaries right after Spouse Info under Info', () => {
    const info = GROUPS[0].tabs.map((i) => TABS[i])
    expect(info[info.indexOf('Spouse Info') + 1]).toBe('Beneficiaries')
  })

  it('leaves Beneficiaries out for a member who is not registered yet', () => {
    expect(FRESH_GROUPS[0].tabs.map((i) => TABS[i])).not.toContain('Beneficiaries')
  })
})

describe('keys for the menu groups', () => {
  const press = (key: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat', boolean>> = {}) =>
    groupForKey({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...mods }, GROUPS)

  it('maps I, A and O to Member info, Accounts and Other, in either case', () => {
    expect(GROUPS[press('i')].label).toBe('Info')
    expect(GROUPS[press('A')].label).toBe('Accounts')
    expect(GROUPS[press('o')].label).toBe('Other')
  })

  it('ignores other keys and any press with a modifier or a held key', () => {
    expect(press('x')).toBe(-1)
    expect(press('a', { ctrlKey: true })).toBe(-1)
    expect(press('a', { metaKey: true })).toBe(-1)
    expect(press('i', { altKey: true })).toBe(-1)
    expect(press('o', { shiftKey: true })).toBe(-1)
    expect(press('a', { repeat: true })).toBe(-1)
  })

  it('has no Accounts key for a member who is not registered yet (that group is absent)', () => {
    expect(groupForKey({ key: 'a', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }, FRESH_GROUPS)).toBe(-1)
  })
})

describe('keys for the Accounts sections', () => {
  const press = (key: string, groups = GROUPS, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey', boolean>> = {}) =>
    sectionForKey({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...mods }, groups)

  it('opens each Accounts section by its key, in either case', () => {
    expect(TABS[press('c')]).toBe('Share Capital')
    expect(TABS[press('S')]).toBe('Savings')
    expect(TABS[press('t')]).toBe('Time Deposits')
    expect(TABS[press('l')]).toBe('Loans')
    expect(TABS[press('b')]).toBe('Billing')
    expect(TABS[press('p')]).toBe('Pledges / Insurances')
  })

  it('gives every Accounts section a key, none repeated and none taken by the group keys or H and M', () => {
    const accounts = GROUPS.find((g) => g.label === 'Accounts')!.tabs.map((i) => TABS[i])
    const keys = accounts.map((n) => SECTION_KEYS[n])
    expect(keys.every(Boolean)).toBe(true)
    expect(new Set(keys).size).toBe(keys.length)
    for (const k of keys) expect([...Object.values(GROUP_KEYS), 'H', 'M']).not.toContain(k)
  })

  it('ignores modifiers, and sections that are not shown', () => {
    expect(press('s', GROUPS, { ctrlKey: true })).toBe(-1)
    expect(press('l', GROUPS, { altKey: true })).toBe(-1)
    expect(press('s', FRESH_GROUPS)).toBe(-1)
  })
})


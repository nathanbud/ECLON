import { describe, expect, it } from 'vitest'
import { menuKey } from './menuKey'

const key = (over: Partial<Parameters<typeof menuKey>[0]> = {}) =>
  ({ key: 'm', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, target: document.body, ...over })

describe('M key and the menu of screens', () => {
  it('opens the closed menu', () => expect(menuKey(key(), false, () => false)).toBe('toggle'))
  it('closes the open menu, even though the menu itself counts as a dialog', () => expect(menuKey(key({ key: 'M' }), true, () => true)).toBe('toggle'))
  it('does not open the menu over another dialog', () => expect(menuKey(key(), false, () => true)).toBeNull())
  it('is ignored while typing, with a modifier, on a repeat or for another key', () => {
    expect(menuKey(key({ target: document.createElement('input') }), true, () => false)).toBeNull()
    expect(menuKey(key({ ctrlKey: true }), true, () => false)).toBeNull()
    expect(menuKey(key({ repeat: true }), false, () => false)).toBeNull()
    expect(menuKey(key({ key: 'h' }), false, () => false)).toBeNull()
  })
})

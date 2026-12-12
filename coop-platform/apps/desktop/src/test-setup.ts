import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())

// findBy/waitFor give up after 1 s by default; a Material UI dialog can take longer to appear when two test files run side by side on a busy
// machine (BusinessDayPage failed now and then for that alone). A wrong screen still fails, only later.
configure({ asyncUtilTimeout: 5000 })

// jsdom has no matchMedia; the theme provider and animations ask for it.
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }) as MediaQueryList
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {}

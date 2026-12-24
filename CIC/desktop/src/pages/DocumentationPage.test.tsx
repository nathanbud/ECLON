import { render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import DocumentationPage from './DocumentationPage'

it('every link of the outline leads to a topic or step on the page', () => {
  const { container } = render(<DocumentationPage admin={false} go={vi.fn()} />)
  const links = within(screen.getByRole('navigation', { name: 'Topics' })).getAllByRole('link')
  expect(links).toHaveLength(4 + 20)
  for (const a of links) expect(container.querySelector(a.getAttribute('href')!)).toHaveTextContent(a.textContent!)
  expect(screen.queryByRole('button', { name: 'Go to Settings' })).toBeNull()
})

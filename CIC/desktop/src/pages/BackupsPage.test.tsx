import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { NoticeProvider } from '../notices'
import BackupsPage from './BackupsPage'

afterEach(() => vi.restoreAllMocks())

it('lists the backups, says when the newest is late, and shows a refused download as a pop-up', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (String(url).endsWith('/file')
    ? new Response(JSON.stringify({ message: 'There is no backup any more.' }), { status: 404 })
    : new Response(JSON.stringify({ setUp: true, late: true, items: [{ name: 'cic-20261225-013008.dump', at: '2026-12-25T01:30:08', size: 40781 }] }))))
  render(<QueryClientProvider client={new QueryClient()}><NoticeProvider><BackupsPage /></NoticeProvider></QueryClientProvider>)
  expect(await screen.findByRole('cell', { name: '2026-12-25 01:30' })).toBeInTheDocument()
  expect(screen.getByText(/no backup from the last 26 hours/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Download cic-20261225-013008.dump' }))
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('There is no backup any more.')
})

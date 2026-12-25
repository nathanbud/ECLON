import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import DashboardPage from './DashboardPage'

afterEach(() => vi.restoreAllMocks())

it('warns about a month that is over without a finished submission and opens its submission', async () => {
  const last = new Date(); last.setDate(0) // the last day of the month before
  const cut = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${last.getDate()}`
  const answers: Record<string, unknown> = {
    '/api/imports': [{ id: 1, ref: 'IMP-1', cut_off_date: cut }],
    '/api/cic/batches': [{ id: 7, ref: 'CIC-7', cut_off_date: cut, status: 'GENERATED', errors: 0, corrects_batch_id: null }],
    '/api/settings': { providerCode: 'CO000001', mappingConfirmed: false }, '/api/cic/key': { setUp: true, ready: true }, '/api/ledger': { started: false },
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(JSON.stringify(answers[String(url).replace(/^.*?(\/api)/, '$1')])))
  const go = vi.fn()
  render(<QueryClientProvider client={new QueryClient()}><DashboardPage admin={false} go={go} /></QueryClientProvider>)
  expect(await screen.findByText(/No finished submission yet for/)).toBeInTheDocument()
  expect(screen.getByText(/Submission CIC-7 is at Records made\. Check its records\./)).toBeInTheDocument()
  expect(screen.getByText(/The CIC need(s|ed) the file by \w+ 10, \d{4}\./)).toBeInTheDocument()
  expect(screen.getByText(/mapping is not confirmed/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Go to Settings' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Open the submission' }))
  expect(go).toHaveBeenCalledWith('batches', 7)
})

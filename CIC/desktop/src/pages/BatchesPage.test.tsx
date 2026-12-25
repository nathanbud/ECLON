import { ThemeProvider } from '@mui/material'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { NoticeProvider } from '../notices'
import { theme } from '../theme'
import BatchesPage from './BatchesPage'

const batch = {
  id: 7, ref: 'CIC-2026-0007', submission_type: 0, cut_off_date: '2025-11-30', provider_code: 'CO008840', version: '1.0', remarks: null, status: 'VALIDATED',
  created_by: 'officer', created_at: '2026-12-15T10:00', inFile: { ID: 2, CI: 2, CN: 1 }, subjects: 3, installment_contracts: 3, other_contracts: 1, errors: 2, warnings: 1, excluded: 0,
  approved_by: null, approved_at: null, submitted_by: null, submitted_at: null, corrects_batch_id: null, importRef: 'IMP-2026-0001',
  logs: { MEMBERS: [], LOANS: [], FILES: [] }, mappingVersion: 'CSDF-1', mappingConfirmed: false, unverified: ['a', 'b'],
}
const answers: Record<string, unknown> = {
  '/api/cic/batches': [batch], '/api/cic/batches/7': batch, '/api/settings': { providerCode: 'CO008840', mappingConfirmed: false, mappingVersion: 'CSDF-1', unverified: [] },
  '/api/cic/key': { setUp: true, ready: false }, '/api/cic/batches/7/findings': [], '/api/cic/submission-types': ['Standard', 'Correction'],
}

afterEach(() => vi.restoreAllMocks())

it('shows the submission, its data import, and holds Make final back while the mapping is not confirmed', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(JSON.stringify(answers[String(url).replace(/^.*?(\/api)/, '$1')] ?? {})))
  render(
    <ThemeProvider theme={theme}><QueryClientProvider client={new QueryClient()}><NoticeProvider>
      <BatchesPage admin onSettings={() => {}} />
    </NoticeProvider></QueryClientProvider></ThemeProvider>,
  )
  // a new batch does not ask the provider code: the server takes it from Settings
  await userEvent.click(await screen.findByRole('button', { name: 'New submission' }))
  expect(screen.queryByLabelText('Provider code')).toBeNull()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create submission' })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  // the list first; choosing a batch opens its own tab
  await userEvent.click(await screen.findByRole('cell', { name: 'CIC-2026-0007' }))
  expect(await screen.findByRole('heading', { name: 'CIC-2026-0007' })).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: /CIC-2026-0007/, selected: true })).toBeInTheDocument()
  expect(screen.getByText(/data IMP-2026-0001/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Make final' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull()
  expect(screen.getByText(/has not been checked against a file the CIC accepted/)).toBeInTheDocument()
  expect(screen.getByLabelText(/Leave out the 2 records with errors/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'All submissions' }))
  expect(screen.queryByRole('heading', { name: 'CIC-2026-0007' })).toBeNull()
  expect(screen.getByRole('tab', { name: /All submissions/, selected: true })).toBeInTheDocument()
})

it('deletes a draft once a reason is given, and goes back to the list', async () => {
  const draft = { ...batch, status: 'DRAFT', importRef: null }
  let gone = false
  const sent: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = String(url).replace(/^.*?(\/api)/, '$1')
    if (init?.method === 'DELETE') { gone = true; sent.push(`${path} ${String(init.body)}`); return new Response(JSON.stringify({ removed: draft.ref })) }
    if (path === '/api/cic/batches') return new Response(JSON.stringify(gone ? [] : [draft]))
    return new Response(JSON.stringify(path === '/api/cic/batches/7' ? draft : answers[path] ?? {}))
  })
  render(
    <ThemeProvider theme={theme}><QueryClientProvider client={new QueryClient()}><NoticeProvider>
      <BatchesPage admin openId={7} onSettings={() => {}} />
    </NoticeProvider></QueryClientProvider></ThemeProvider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Delete draft' }))
  const confirm = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete draft' })
  expect(confirm).toBeDisabled()
  await userEvent.type(screen.getByLabelText(/Reason/), 'made twice')
  await userEvent.click(confirm)
  expect(await screen.findByText('Draft CIC-2026-0007 deleted.')).toBeInTheDocument()
  expect(await screen.findByText(/No submissions yet/)).toBeInTheDocument()
  expect(sent).toEqual(['/api/cic/batches/7 {"reason":"made twice"}'])
})

it('shows a draft as it is now when it cannot be deleted because its records were just made', async () => {
  let made = false
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = String(url).replace(/^.*?(\/api)/, '$1')
    if (init?.method === 'DELETE') { made = true; return new Response(JSON.stringify({ message: 'It already has records.' }), { status: 409 }) }
    const now = { ...batch, status: made ? 'VALIDATED' : 'DRAFT' }
    return new Response(JSON.stringify(path === '/api/cic/batches' ? [now] : path === '/api/cic/batches/7' ? now : answers[path] ?? {}))
  })
  render(
    <ThemeProvider theme={theme}><QueryClientProvider client={new QueryClient()}><NoticeProvider>
      <BatchesPage admin openId={7} onSettings={() => {}} />
    </NoticeProvider></QueryClientProvider></ThemeProvider>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Delete draft' }))
  await userEvent.type(await screen.findByLabelText(/Reason/), 'made twice')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
  expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Make final', hidden: true })).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete draft', hidden: true })).toBeNull())
})

it('gives the numbers of the file for the transmittal once the submission is final', async () => {
  const final = { ...answers, '/api/cic/batches/7': { ...batch, status: 'APPROVED', mappingConfirmed: true } }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => new Response(JSON.stringify(final[String(url).replace(/^.*?(\/api)/, '$1') as keyof typeof final] ?? {})))
  render(
    <ThemeProvider theme={theme}><QueryClientProvider client={new QueryClient()}><NoticeProvider>
      <BatchesPage admin openId={7} onSettings={() => {}} />
    </NoticeProvider></QueryClientProvider></ThemeProvider>,
  )
  expect((await screen.findByText(/For the transmittal/)).textContent).toContain('Subject (Individual) 2, Subject (Business) 0, Contract (Installment) 2, Contract (Non-Installment) 1')
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CicPage from './CicPage'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import type { CicBatch } from './api/cic'

const batch = (status: CicBatch['status'], over: Partial<CicBatch> = {}): CicBatch => ({
  id: 7, ref: 'CIC-2026-0007', submission_type: 0, cut_off_date: '2024-12-31', provider_code: 'CO008840', version: '1.0', remarks: null, status, created_by: 'acct', created_at: '2026-11-01T10:00:00',
  subjects: 3, installment_contracts: 4, other_contracts: 1, errors: 0, warnings: 2, excluded: 0, approved_by: null, approved_at: null, submitted_by: null, submitted_at: null,
  submission_reference: null, corrects_batch_id: null, header: { recordType: 'HD', providerCode: 'CO008840', fileReferenceDate: '31122024', version: '1.0', submissionType: '0', providerComments: '' },
  logs: { MEMBERS: ['3 borrowers read.'], LOANS: [], FILES: [] }, mappingVersion: 'CSDF-1', mappingConfirmed: false, unverified: ['a', 'b'], ...over,
})

const api = vi.hoisted(() => ({
  listCicBatches: vi.fn(), listCicSubmissionTypes: vi.fn(() => Promise.resolve(['Standard', 'Correction', 'Full resubmission'])), getCicBatch: vi.fn(), createCicBatch: vi.fn(), generateCic: vi.fn(), validateCic: vi.fn(), approveCic: vi.fn(), submitCic: vi.fn(), resultCic: vi.fn(),
  reconcileCic: vi.fn(), correctionCic: vi.fn(), listCicRecords: vi.fn(), listCicFindings: vi.fn(), downloadCicFile: vi.fn(),
}))
vi.mock('./api/cic', async (orig) => ({ ...(await orig<typeof import('./api/cic')>()), ...api }))

function show(b: CicBatch | null) {
  api.listCicBatches.mockResolvedValue(b ? [b] : [])
  api.getCicBatch.mockResolvedValue(b)
  api.listCicRecords.mockResolvedValue({ total: 0, items: [] })
  api.listCicFindings.mockResolvedValue([{ severity: 'WARNING', field: 'Mobile number', message: 'There is no mobile number.', record_id: 1, record_type: 'ID', subject_key: '01000100523', contract_no: null }])
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><CicPage /><Notices /></AppThemeProvider></QueryClientProvider>)
}

describe('CicPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows an empty list and makes a batch in a dialog, only with a provider code', async () => {
    show(null)
    expect(await screen.findByText(/No batches yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'New batch' }))
    const dialog = screen.getByRole('dialog', { name: 'New CIC batch' })
    const create = within(dialog).getByRole('button', { name: 'Create batch' })
    expect(create).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText(/Provider code/), 'CO008840')
    expect(create).toBeEnabled()
    api.createCicBatch.mockResolvedValue(batch('DRAFT'))
    await userEvent.click(create)
    expect(api.createCicBatch).toHaveBeenCalledWith(expect.objectContaining({ providerCode: 'CO008840', submissionType: 'Standard' }))
    expect(await screen.findByText(/Batch CIC-2026-0007 made/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a checked batch with its figures, findings, steps and the warning that the mapping is unconfirmed, and holds Make final back', async () => {
    show(batch('VALIDATED'))
    expect(await screen.findByText('There is no mobile number.')).toBeInTheDocument()
    expect(screen.getByText('Borrowers').nextSibling).toHaveTextContent('3')
    expect(screen.getByText('Installment loans').nextSibling).toHaveTextContent('4')
    expect(screen.getByText(/has not been checked against a file the CIC accepted/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Make the file final' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download preview' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Make final' })).toBeDisabled()
    expect(screen.queryByText(/Someone other than/)).toBeNull()
  })

  it('lets the person who made the batch make it final; with errors, only once the box is ticked', async () => {
    show(batch('VALIDATED', { errors: 5, mappingConfirmed: true, created_by: 'acct' }))
    const make = await screen.findByRole('button', { name: 'Make final' })
    expect(make).toBeDisabled()
    await userEvent.click(screen.getByLabelText('Leave out the 5 records with errors'))
    expect(make).toBeEnabled()
    api.approveCic.mockResolvedValue(batch('APPROVED', { approved_by: 'acct', mappingConfirmed: true }))
    await userEvent.click(make)
    expect(api.approveCic).toHaveBeenCalledWith(7, true, '')
    expect(await screen.findByRole('heading', { name: 'Send the file to the CIC, then record its reference' })).toBeInTheDocument()
    expect(screen.getByText(/made final by acct/)).toBeInTheDocument()
  })

  it('asks for the CIC’s reference before recording the submission', async () => {
    show(batch('APPROVED', { mappingConfirmed: true }))
    const record = await screen.findByRole('button', { name: 'Record as submitted' })
    expect(record).toBeDisabled()
    await userEvent.type(screen.getByLabelText('CIC reference or receipt'), 'R-1')
    expect(record).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Download file' })).toBeEnabled()
  })

  it('shows a refusal from the server as a pop-up, not in the page', async () => {
    show(batch('DRAFT'))
    api.generateCic.mockRejectedValue(new Error('Generating is not possible while batch CIC-2026-0007 is final. Nothing was changed.'))
    await userEvent.click(await screen.findByRole('button', { name: 'Generate records' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was changed.')
  })
})

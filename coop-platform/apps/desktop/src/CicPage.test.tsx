import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CicPage from './CicPage'
import { AppThemeProvider } from './theme'
import { Notices } from './ui/notices'
import type { CicBatch, CicKey } from './api/cic'
import type { Me } from './api'
import { SessionCtx } from './sessionContext'

const batch = (status: CicBatch['status'], over: Partial<CicBatch> = {}): CicBatch => ({
  id: 7, ref: 'CIC-2026-0007', submission_type: 0, cut_off_date: '2024-12-31', provider_code: 'CO008840', version: '1.0', remarks: null, status, created_by: 'acct', created_at: '2026-11-01T10:00:00',
  subjects: 3, installment_contracts: 4, other_contracts: 1, errors: 0, warnings: 2, excluded: 0, approved_by: null, approved_at: null, submitted_by: null, submitted_at: null,
  corrects_batch_id: null, header: { recordType: 'HD', providerCode: 'CO008840', fileReferenceDate: '31122024', version: '1.0', submissionType: '0', providerComments: '' },
  logs: { MEMBERS: ['3 borrowers read.'], LOANS: [], FILES: [] }, mappingVersion: 'CSDF-1', mappingConfirmed: false, unverified: ['a', 'b'], ...over,
})

const api = vi.hoisted(() => ({
  listCicBatches: vi.fn(), listCicSubmissionTypes: vi.fn(() => Promise.resolve(['Standard', 'Correction'])), getCicBatch: vi.fn(), createCicBatch: vi.fn(), generateCic: vi.fn(), validateCic: vi.fn(), approveCic: vi.fn(), submitCic: vi.fn(),
  correctionCic: vi.fn(), listCicRecords: vi.fn(), listCicFindings: vi.fn(), downloadCicFile: vi.fn(), getCicKey: vi.fn(), getCicProvider: vi.fn(),
}))
vi.mock('./api/cic', async (orig) => ({ ...(await orig<typeof import('./api/cic')>()), ...api }))

const KEY: CicKey = { setUp: true, ready: true, fingerprint: '1239 76DD DBCB 1CA4 7755 049C 0029 B497 9C4F F906', userIds: 'CIC <cic@example.invalid>', created: '2026-01-01', expires: null, expired: false, addedBy: 'boss', addedAt: '2026-12-11T10:00:00' }

function show(b: CicBatch | null, key: CicKey = { setUp: true, ready: false }, admin = false, provider: string | null = 'CO008840') {
  api.getCicKey.mockResolvedValue(key)
  api.getCicProvider.mockResolvedValue({ providerCode: provider })
  api.listCicBatches.mockResolvedValue(b ? [b] : [])
  api.getCicBatch.mockResolvedValue(b)
  api.listCicRecords.mockResolvedValue({ total: 0, items: [] })
  api.listCicFindings.mockResolvedValue([{ severity: 'WARNING', field: 'Mobile number', message: 'There is no mobile number.', record_id: 1, record_type: 'ID', subject_key: '01000100523', contract_no: null }])
  const me = { username: admin ? 'boss' : 'acct', admin, roles: [] } as unknown as Me
  const onOpen = vi.fn()
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SessionCtx.Provider value={me}><AppThemeProvider><CicPage onOpen={onOpen} /><Notices /></AppThemeProvider></SessionCtx.Provider></QueryClientProvider>)
  return onOpen
}

describe('CicPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('gives the numbers of the file for the transmittal once the batch is final', async () => {
    show(batch('APPROVED', { inFile: { ID: 2, CI: 3, CN: 1 } }))
    expect((await screen.findByText(/For the transmittal/)).textContent).toContain('Subject (Individual) 2, Subject (Business) 0, Contract (Installment) 3, Contract (Non-Installment) 1')
  })

  it('shows an empty list and makes a batch in a dialog with the provider code from CIC settings', async () => {
    show(null)
    expect(await screen.findByText(/No batches yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'New batch' }))
    const dialog = screen.getByRole('dialog', { name: 'New CIC batch' })
    const code = within(dialog).getByLabelText(/Provider code/)
    expect(code).toHaveValue('CO008840')
    expect(code).toHaveAttribute('readonly')
    const create = within(dialog).getByRole('button', { name: 'Create batch' })
    expect(create).toBeEnabled()
    api.createCicBatch.mockResolvedValue(batch('DRAFT'))
    await userEvent.click(create)
    expect(api.createCicBatch).toHaveBeenCalledWith(expect.objectContaining({ submissionType: 'Standard' }))
    expect(api.createCicBatch.mock.calls[0][0]).not.toHaveProperty('providerCode')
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
    expect(await screen.findByRole('heading', { name: 'Download the encrypted file for the CIC, then finish with Generate File' })).toBeInTheDocument()
    expect(screen.getByText(/made final by acct/)).toBeInTheDocument()
  })

  it('finishes a final batch with Generate File, asking for no CIC reference', async () => {
    show(batch('APPROVED', { mappingConfirmed: true }))
    api.submitCic.mockResolvedValue(batch('SUBMITTED', { mappingConfirmed: true }))
    await userEvent.click(await screen.findByRole('button', { name: 'Generate File' }))
    expect(api.submitCic).toHaveBeenCalledWith(7)
    expect(await screen.findByRole('heading', { name: 'Done: the file is generated' })).toBeInTheDocument()
    expect(screen.queryByLabelText('CIC reference or receipt')).toBeNull()
    expect(screen.getByRole('button', { name: 'Download .zip (not encrypted)' })).toBeEnabled()
  })

  it('holds the encrypted file back, saying why, until a CIC key is set', async () => {
    show(batch('APPROVED', { mappingConfirmed: true }))
    const gpg = await screen.findByRole('button', { name: 'Download for the CIC (.gpg)' })
    expect(gpg).toBeDisabled()
    expect(gpg).toHaveAccessibleDescription(/No CIC key is set yet/)
  })

  it('downloads the file encrypted to the CIC key once one is set', async () => {
    show(batch('APPROVED', { mappingConfirmed: true }), KEY)
    api.downloadCicFile.mockResolvedValue('CO008840_CSDF_20241231120000.zip.gpg')
    const gpg = await screen.findByRole('button', { name: 'Download for the CIC (.gpg)' })
    await vi.waitFor(() => expect(gpg).toBeEnabled())
    await userEvent.click(gpg)
    expect(api.downloadCicFile).toHaveBeenCalledWith(7, true)
    expect(await screen.findByText(/CO008840_CSDF_20241231120000.zip.gpg, encrypted to the CIC's key/)).toBeInTheDocument()
  })

  it('holds a new batch back, saying where, while the provider code is not set', async () => {
    show(null, undefined, false, null)
    await userEvent.click(await screen.findByRole('button', { name: 'New batch' }))
    const dialog = screen.getByRole('dialog', { name: 'New CIC batch' })
    const create = within(dialog).getByRole('button', { name: 'Create batch' })
    await vi.waitFor(() => expect(within(dialog).getByLabelText(/Provider code/)).toHaveValue('Not set'))
    expect(create).toBeDisabled()
    expect(create).toHaveAccessibleDescription(/Settings > Compliance and Audit > CIC settings/)
  })

  it('shows the provider code and key in use, with no way to change them here; an administrator gets a link to CIC settings', async () => {
    show(null, KEY)
    expect(await screen.findByText('CO008840')).toBeInTheDocument()
    expect(await screen.findByText(KEY.fingerprint as string)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /CIC key/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'CIC settings' })).toBeNull()
  })

  it('takes an administrator to CIC settings', async () => {
    const onOpen = show(null, { setUp: true, ready: false }, true)
    await userEvent.click(await screen.findByRole('button', { name: 'CIC settings' }))
    expect(onOpen).toHaveBeenCalledWith('cicsettings')
  })

  it('shows a refusal from the server as a pop-up, not in the page', async () => {
    show(batch('DRAFT'))
    api.generateCic.mockRejectedValue(new Error('Generating is not possible while batch CIC-2026-0007 is final. Nothing was changed.'))
    await userEvent.click(await screen.findByRole('button', { name: 'Generate records' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was changed.')
  })
})

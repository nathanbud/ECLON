import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlSlAdjustment, Me } from './api'
import GlSlAdjustmentsTab from './GlSlAdjustmentsTab'
import { AppThemeProvider } from './theme'
import { Notices, noticeMutationCache } from './ui/notices'

const me = vi.hoisted(() => ({ username: 'ana', admin: false }))
vi.mock('./session', () => ({ useMe: () => ({ username: me.username, name: me.username, roles: [], admin: me.admin, branchCode: 1 }) as unknown as Me }))
vi.mock('./DocumentsPanel', () => ({ default: ({ entityType, entityId }: { entityType: string; entityId: string }) => <p>Documents of {entityType} {entityId}</p> }))

const adjustment = (o: Partial<GlSlAdjustment> = {}): GlSlAdjustment => ({
  id: 3, branchCode: 1, reference: 'GSA-2026-0003', category: 'SL_GL_DIFFERENCE', categoryWords: 'Clear a difference between a control account and its members',
  authority: 'BR 2026-14', reason: 'Journal 2336 posted the savings side twice', total: 500, status: 'FOR_REVIEW', createdBy: 'ben', createdAt: '2026-12-06T09:00:00',
  approvedBy: null, postedBy: null, documentNo: null, ...o,
})
const lines = [
  { lineNo: 1, kind: 'LEDGER' as const, account: '2010101', accountTitle: 'Savings deposits', control: true, clientId: null, clientName: null, slc: null, typeCode: null, accountType: null, refNo: null, note: null, debit: 500, credit: 0 },
  { lineNo: 2, kind: 'LEDGER' as const, account: '30101', accountTitle: 'Retained earnings', control: false, clientId: null, clientName: null, slc: null, typeCode: null, accountType: null, refNo: null, note: null, debit: 0, credit: 500 },
]

const api = vi.hoisted(() => ({
  listGlSlAdjustments: vi.fn(), getGlSlAdjustment: vi.fn(), getGlSlMemberAccounts: vi.fn(), previewGlSlAdjustment: vi.fn(), createGlSlAdjustment: vi.fn(),
  glSlAdjustmentStep: vi.fn(), cancelGlSlAdjustment: vi.fn(), searchPostingAccounts: vi.fn(),
}))
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), ...api }))

function show() {
  const qc = new QueryClient({ mutationCache: noticeMutationCache(), defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><GlSlAdjustmentsTab branchCode={1} /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  me.username = 'ana'
  me.admin = false
  api.listGlSlAdjustments.mockResolvedValue([adjustment()])
  api.getGlSlAdjustment.mockResolvedValue({ summary: adjustment(), lines, problems: [], reconciliation: null, cancelReason: null })
  api.previewGlSlAdjustment.mockResolvedValue({ lines, problems: ['Give the authority for it: the board resolution or the approval’s reference.'], reconciliation: [], ready: false })
  api.glSlAdjustmentStep.mockResolvedValue(adjustment({ status: 'APPROVED', approvedBy: 'ana' }))
})

describe('GL/SL adjustments', () => {
  it('asks for why, the authority, the reason and the lines, and says what is missing', async () => {
    show()
    expect(screen.getByRole('combobox', { name: 'Why it is needed' })).toHaveTextContent('Clear a difference')
    expect(screen.getByLabelText('Authority')).toBeInTheDocument()
    expect(screen.getByLabelText('Reason')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Line 1: on' })).toHaveTextContent('Ledger account')
    await userEvent.type(screen.getByLabelText('Reason'), 'x')
    expect(await screen.findByText(/Give the authority/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save GL/SL adjustment' })).toBeDisabled()
  })

  it('shows the reconciliation, and a wider difference in red', async () => {
    api.previewGlSlAdjustment.mockImplementation((_r: unknown, reconcile: boolean) => Promise.resolve(reconcile
      ? { lines, problems: ['It would widen the difference'], reconciliation: [{ title: 'Savings: SD - Regular', before: -1000, after: -1500, widens: true }], ready: false }
      : { lines, problems: [], reconciliation: [], ready: true }))
    show()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Authority'), 'BR 2026-14')
    const check = screen.getByRole('button', { name: 'Check reconciliation' })
    await waitFor(() => expect(check).toBeEnabled())
    await user.click(check)
    expect(await screen.findByRole('table', { name: 'Reconciliation' })).toHaveTextContent('Savings: SD - Regular')
    expect(screen.getByText('Wider')).toBeInTheDocument()
  })

  it('only an administrator other than the maker approves', async () => {
    show()
    await userEvent.click(await screen.findByRole('row', { name: 'Open GSA-2026-0003' }))
    expect(await screen.findByText('Savings deposits')).toBeInTheDocument()
    expect(screen.getByText('Control account')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.getByText('Documents of GLSL_ADJUSTMENT GSA-2026-0003')).toBeInTheDocument()
  })

  it('lets an administrator approve', async () => {
    me.admin = true
    show()
    await userEvent.click(await screen.findByRole('row', { name: 'Open GSA-2026-0003' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(api.glSlAdjustmentStep).toHaveBeenCalledWith(3, 'approve'))
  })

  it('shows a refusal as a pop-up', async () => {
    me.admin = true
    api.glSlAdjustmentStep.mockRejectedValue(new Error('It would widen the difference between the ledger and the members’ accounts, so it was not accepted.'))
    show()
    await userEvent.click(await screen.findByRole('row', { name: 'Open GSA-2026-0003' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('widen the difference')
  })
})

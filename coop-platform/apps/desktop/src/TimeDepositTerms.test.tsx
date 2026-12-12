import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TdTypeTerms } from './api'
import { TimeDepositTermsCard, termWords } from './TimeDepositTerms'
import { AppThemeProvider } from './theme'
import { Notices, noticeMutationCache } from './ui/notices'

const api = vi.hoisted(() => ({ getTdTerms: vi.fn(), saveTdTerm: vi.fn() }))
vi.mock('./api', async (orig) => ({ ...(await orig<typeof import('./api')>()), ...api }))

const terms = (o: Partial<TdTypeTerms> = {}): TdTypeTerms => ({ typeCode: 2, kind: 'LOCK_IN', ready: true, own: [], used: [], maxRate: 20, ...o })
const term = (termDays: number, standard: number, min = standard, max = standard, disabled = false) => ({ termDays, standard, min, max, disabled, updatedBy: 'ana', updatedAt: '2026-12-06T10:00:00' })
const saved = vi.fn()

function show(editable = true) {
  const qc = new QueryClient({ mutationCache: noticeMutationCache(), defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><TimeDepositTermsCard typeCode={2} typeName="TD - Lock In" editable={editable} onSaved={saved} /><Notices /></AppThemeProvider></QueryClientProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getTdTerms.mockResolvedValue(terms({ own: [term(365, 4, 3.5, 4.5), term(1095, 6), term(730, 5, 5, 5, true)] }))
  api.saveTdTerm.mockResolvedValue(terms())
})

describe('Time deposit terms and rates', () => {
  it('names terms in years and months', () => {
    expect(termWords(365)).toBe('1 year')
    expect(termWords(1095)).toBe('3 years')
    expect(termWords(180)).toBe('6 months')
    expect(termWords(400)).toBeNull()
  })

  it('lists the terms with their standard rate and the range allowed without a supervisor', async () => {
    show()
    const table = await screen.findByRole('table', { name: 'Terms and rates' })
    expect(await within(table).findByText('1 year', { exact: false })).toBeInTheDocument()
    expect(table).toHaveTextContent('3.5% to 4.5%')
    expect(table).toHaveTextContent('that rate only')
    expect(within(table).getByText('Off')).toBeInTheDocument()
    expect(screen.getByText('Lock In')).toBeInTheDocument()
    expect(within(table).getByRole('button', { name: 'Switch on' })).toBeInTheDocument()
  })

  it('adds a term without a reason; the range starts at the standard rate', async () => {
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add a term' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText(/^Reason/)).toBeNull()
    await user.type(within(dialog).getByLabelText(/^Term \(days\)/), '180')
    expect(within(dialog).getByText('6 months')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/^Standard rate/), '3')
    expect(within(dialog).getByLabelText(/^Lowest rate/)).toHaveValue('3')
    await user.click(within(dialog).getByRole('button', { name: 'Add term' }))
    await waitFor(() => expect(api.saveTdTerm).toHaveBeenCalledWith(2, 180, { standard: 3, min: 3, max: 3, disabled: false, reason: '' }))
    expect(saved).toHaveBeenCalledWith('TD - Lock In now offers a 180-day term at 3%.')
  })

  it('refuses a term the type already has, and a standard rate outside the range', async () => {
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add a term' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/^Term \(days\)/), '365')
    expect(within(dialog).getByText(/already has that term/)).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText(/^Term \(days\)/))
    await user.type(within(dialog).getByLabelText(/^Term \(days\)/), '90')
    await user.type(within(dialog).getByLabelText(/^Standard rate/), '5')
    await user.clear(within(dialog).getByLabelText(/^Highest rate/))
    await user.type(within(dialog).getByLabelText(/^Highest rate/), '4')
    expect(within(dialog).getByText(/must be from the lowest to the highest/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add term' })).toBeDisabled()
  })

  it('changes a term only with a reason', async () => {
    show()
    const user = userEvent.setup()
    const table = await screen.findByRole('table', { name: 'Terms and rates' })
    await within(table).findByText('3.5% to 4.5%')
    await user.click(within(table).getAllByRole('button', { name: 'Change' })[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/^Term \(days\)/)).toBeDisabled()
    await user.clear(within(dialog).getByLabelText(/^Standard rate/))
    await user.type(within(dialog).getByLabelText(/^Standard rate/), '4.25')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/^Reason/), 'Board resolution 12')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.saveTdTerm).toHaveBeenCalledWith(2, 365, { standard: 4.25, min: 3.5, max: 4.5, disabled: false, reason: 'Board resolution 12' }))
  })

  it('with nothing set up, shows what past certificates used and sets one up from it', async () => {
    api.getTdTerms.mockResolvedValue(terms({ kind: null, used: [{ termDays: 365, min: 3, max: 4, usual: 3.5 }] }))
    show()
    const user = userEvent.setup()
    expect(await screen.findByText(/No terms set up. Until there are/)).toBeInTheDocument()
    expect(screen.getByText(/not worked out until it is named a Lock In or a Short Term/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Set up this term' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/^Term \(days\)/)).toHaveValue('365')
    expect(within(dialog).getByLabelText(/^Standard rate/)).toHaveValue('3.5')
  })

  it('shows a refusal as a pop-up', async () => {
    api.saveTdTerm.mockRejectedValue(new Error('The highest rate cannot be above 20% a year. Nothing was saved.'))
    show()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Add a term' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/^Term \(days\)/), '90')
    await user.type(within(dialog).getByLabelText(/^Standard rate/), '3')
    await user.click(within(dialog).getByRole('button', { name: 'Add term' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was saved')
  })

  it('shows no buttons to someone who may not change it', async () => {
    show(false)
    await screen.findByRole('table', { name: 'Terms and rates' })
    expect(screen.queryByRole('button', { name: 'Add a term' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { errorFrom } from '../api/http'
import { AppThemeProvider } from '../theme'
import { Notices, notifyError } from './notices'

const ask = vi.fn(async (..._a: unknown[]) => ({ id: 1, status: 'PENDING' }))
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), getMyAccessRequests: async () => [], askAccess: (...a: unknown[]) => ask(...a) }))

const refusal = (body: object) => new Response(JSON.stringify(body), { status: 403, headers: { 'Content-Type': 'application/json' } })

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><Notices /></AppThemeProvider></QueryClientProvider>)
}

describe('Request access on the This could not be done pop-up', () => {
  it('is offered when the server says which right is missing, and sends exactly that', async () => {
    show()
    const text = await errorFrom(refusal({ status: 403, message: 'You may not create a Cash Receipt (transaction type 10), so nothing was posted.', need: { kind: 'TRANSACTION', trCode: 10, what: 'New on Cash Receipt (transaction type 10)' } }))
    notifyError(text) // as screens pass it on: the words only
    const card = await screen.findByRole('alert')
    await userEvent.click(within(card).getByRole('button', { name: 'Request access: New on Cash Receipt (transaction type 10)' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'I take loan payments')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(ask).toHaveBeenCalledWith('TRANSACTION', 10, 'I take loan payments'))
  })

  it('is not offered for a refusal that names no right', async () => {
    show()
    notifyError(await errorFrom(refusal({ status: 409, message: 'The drawer holds less than the amount.' })))
    const card = await screen.findByRole('alert')
    expect(within(card).queryByRole('button', { name: /Request access/ })).not.toBeInTheDocument()
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppThemeProvider } from '../theme'
import { RightButton } from './RightButton'

let setup: object = {}
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), getFoSetup: async () => setup }))

const rights = (canNew: Record<number, boolean>, drawerProblem: string | null = null) => ({
  user: 'teller', canAccess: true, drawerProblem, defaultDept: 1,
  tabs: [{ key: 'receipt', label: 'Receipt', types: [{ id: 10, desc: 'Cash Receipt', canFind: true, canNew: !!canNew[10] }, { id: 21, desc: 'Cash Voucher', canFind: true, canNew: !!canNew[21] }] }],
})

function show(code: number) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><RightButton code={code} onClick={() => {}}>Pay out</RightButton></AppThemeProvider></QueryClientProvider>)
}

describe('a teller button that needs a right', () => {
  it('is disabled with the reason when New is not ticked for its type', async () => {
    setup = rights({ 10: true })
    show(21)
    const button = await screen.findByRole('button', { name: 'Pay out', description: /You may not create a Cash Voucher \(transaction type 21\)/ })
    expect(button).toBeDisabled()
  })

  it('is disabled with the reason when the person has no cash drawer', async () => {
    setup = rights({ 21: true }, 'Your account has no cash drawer: it has no teller or cashier number.')
    show(21)
    expect(await screen.findByRole('button', { name: 'Pay out', description: 'Your account has no cash drawer. See the notice at the top of the window to request it.' })).toBeDisabled()
  })

  it('is disabled with a line pointing to the notice when the account has no department', async () => {
    setup = { ...rights({ 21: true }), defaultDept: null }
    show(21)
    expect(await screen.findByRole('button', { name: 'Pay out', description: 'Your account has no department, so nothing can be posted. See the notice at the top of the window to request it.' })).toBeDisabled()
  })

  it('can be used when the person has the right and a drawer', async () => {
    setup = rights({ 21: true })
    show(21)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByRole('button', { name: 'Pay out' })).toBeEnabled()
  })
})

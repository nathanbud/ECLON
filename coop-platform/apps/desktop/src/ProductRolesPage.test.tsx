import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ProductRoles } from './api/productRoles'
import ProductRolesPage from './ProductRolesPage'
import { AppThemeProvider } from './theme'

const set = vi.fn()
let roles: ProductRoles
vi.mock('./api/productRoles', () => ({ getProductRoles: async () => roles, setProductRoles: (...a: unknown[]) => set(...a) }))

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><ProductRolesPage /></AppThemeProvider></QueryClientProvider>)

describe('Product roles', () => {
  it('says when vouchers payable is not chosen, and chooses one of this cooperative’s own types with a reason', async () => {
    roles = { vouchersPayable: null, choices: [{ code: 1, name: 'MA', disabled: false }, { code: 2, name: 'Vouchers payable', disabled: false }], payableClassName: 'Misc. Liability', otherPayables: [], otherClassName: 'Accts Payable' }
    set.mockResolvedValue({ ...roles, vouchersPayable: 2 })
    show()
    const u = userEvent.setup()
    expect(await screen.findByText(/None is chosen yet/)).toBeInTheDocument()
    await u.click(screen.getByLabelText(/^Account type/))
    await u.click(await screen.findByRole('option', { name: '29/2 Vouchers payable' }))
    await u.click(screen.getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog')
    await u.type(within(dialog).getByLabelText(/^Reason/), 'Our payable type')
    await u.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(set).toHaveBeenCalledWith(2, 'Our payable type'))
  })

  it('names the class vouchers payable are kept in when the database has no such type', async () => {
    roles = { vouchersPayable: null, choices: [], payableClassName: 'Misc. Liability', otherPayables: [], otherClassName: 'Accts Payable' }
    show()
    const note = await screen.findByText(/there is none yet/)
    expect(note).toHaveTextContent(/kept in a Misc\. Liability type \(class 29\).* open Misc\. Liability and press Add the first type/)
  })

  it('points out a vouchers payable type added under Accts Payable by mistake', async () => {
    roles = { vouchersPayable: null, choices: [], payableClassName: 'Misc. Liability', otherPayables: [{ code: 1, name: 'Vouchers Payable', disabled: false }], otherClassName: 'Accts Payable' }
    show()
    const note = await screen.findByText(/there is none yet/)
    expect(note).toHaveTextContent(/Vouchers Payable is under Accts Payable \(class 26\), which the system does not post vouchers to/)
    expect(note).toHaveTextContent(/A type under Accts Payable that nothing uses can be deleted there/)
  })
})

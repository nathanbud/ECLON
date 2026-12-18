import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Me } from './api'
import CoopInfoPage from './CoopInfoPage'
import { AppThemeProvider } from './theme'

vi.mock('./session', () => ({ useMe: () => ({ username: 'boss', name: 'Boss', roles: ['ROLE_SUPERADMIN'], canEdit: true, canApprove: false, admin: true, mustChangePassword: false }) as Me }))

const save = vi.fn()
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getBranding: async () => ({ coopName: 'Coop', tagline: null, address: 'La Trinidad', tin: '123-456-789-000', cdaRegNo: null, hasLogo: false, version: '1' }),
  setCoopInfo: (...a: unknown[]) => save(...a),
}))

describe('Coop Information', () => {
  it('fills the form from what is saved and sends the three fields', async () => {
    save.mockResolvedValue({ coopName: 'Coop', tagline: null, address: 'La Trinidad', tin: '123-456-789-000', cdaRegNo: '9520-01000123', hasLogo: false, version: '2' })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={qc}><AppThemeProvider><CoopInfoPage /></AppThemeProvider></QueryClientProvider>)
    await waitFor(() => expect(screen.getByLabelText('Address')).toHaveValue('La Trinidad'))
    expect(screen.getByLabelText('TIN')).toHaveValue('123-456-789-000')
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toBeDisabled()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('CDA Registration No.'), '9520-01000123')
    await user.click(button)
    expect(save).toHaveBeenCalledWith('La Trinidad', '123-456-789-000', '9520-01000123')
  })
})

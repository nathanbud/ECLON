import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Me } from '../api'
import { AppThemeProvider } from '../theme'
import { BLANK_MEMBER } from './constants'
import { ProfileHeader } from './ProfileHeader'

vi.mock('../session', () => ({ useMe: () => ({ username: 'maker', name: 'Maker', roles: [], canEdit: true, canApprove: false, admin: false, mustChangePassword: false }) as Me }))
vi.mock('../memberImage', () => ({ useMemberImage: () => null }))
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getKyc: vi.fn(async () => ({ status: 'EXPIRED' })),
  getFingerprints: vi.fn(async () => ({ fingers: [{}, {}] })),
  getMemberPrivacy: vi.fn(async () => ({ upToDate: true })),
}))

it('names each record icon with its full words and status, reachable by keyboard', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><ProfileHeader m={{ ...BLANK_MEMBER, id: { branchCode: 1, clientId: 100 } }} /></AppThemeProvider></QueryClientProvider>)
  expect(await screen.findByRole('button', { name: 'Fingerprint · 2/10' })).toHaveAttribute('tabindex', '0')
  expect(await screen.findByRole('button', { name: 'Privacy notice given' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Signature' })).toBeInTheDocument()
  expect(await screen.findByRole('img', { name: 'KYC · ID expired' })).toHaveAttribute('tabindex', '0')
})

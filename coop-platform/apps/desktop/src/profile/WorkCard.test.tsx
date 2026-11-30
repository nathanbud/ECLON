import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { type ReactNode } from 'react'
import { DetailsTab } from './InfoTabs'
import { EditCtx } from './editing'
import type { DetailField, Me, MemberDetails } from '../api'
import { AppThemeProvider } from '../theme'
import { SessionCtx } from '../sessionContext'

const f = (label: string, key: string, value: string | null = null): DetailField => ({ label, key, value, kind: 'text', editable: true })
let employer: string | null = 'DEPED'

// Business / Employment as the server sends it: the employer on the old Bus* columns, the member's own business on Biz*, then Profession.
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getMemberDetails: vi.fn(async (): Promise<MemberDetails> => ({
    business: [
      { title: 'Employment', fields: [f('Employer', 'BusName', employer), f('Job title', 'BusJobTitle', employer ? 'TEACHER' : null)] },
      { title: 'Salary', fields: [{ ...f('Monthly income', 'BusinessIncome', employer ? '25000' : null), kind: 'money' }] },
      { title: 'Employer address', fields: [f('Street', 'BusAddStreet'), f('Employer phone', 'EmpBusTelNum')] },
      { title: 'Business', fields: [f('Business name', 'BizName', 'CRUZ SARI-SARI'), f('Nature of business', 'BizNature', 'RETAIL')] },
      { title: 'Business address', fields: [f('Street', 'BizAddStreet', 'RIZAL ST'), f('Business phone', 'BizTelNum')] },
      { title: 'Profession', fields: [f('Profession', 'Profession', 'EDUCATOR')] },
    ],
  })),
}))

const me = { username: 'a', name: 'A', roles: [], canEdit: true, canApprove: false, admin: false, mustChangePassword: false } as Me

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <SessionCtx.Provider value={me}><QueryClientProvider client={qc}><AppThemeProvider>{children}</AppThemeProvider></QueryClientProvider></SessionCtx.Provider>
}

/** The card holding the toggle. */
const workCard = async () => (await screen.findByRole('group', { name: 'Employment or business' })).closest('fieldset')!

const tab = <DetailsTab id={{ branchCode: 1, clientId: 5 }} tab="business" title="Business / Employment" />

describe('Business / Employment', () => {
  it('shows employment first and switches to the business with the toggle, Profession always below', async () => {
    employer = 'DEPED'
    render(wrap(tab))
    const card = await workCard()
    expect(within(card).getByLabelText('Employer')).toHaveValue('DEPED')
    expect(within(card).queryByLabelText('Business name')).toBeNull()
    expect(within(card).getByText('Salary')).toBeInTheDocument()
    expect(within(card).getByLabelText('Monthly income')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Profession' })).toBeInTheDocument()

    await userEvent.click(within(card).getByRole('button', { name: 'Business' }))
    const biz = await workCard()
    expect(within(biz).getByLabelText('Business name')).toHaveValue('CRUZ SARI-SARI')
    expect(within(biz).getByText('Business address')).toBeInTheDocument()
    expect(within(biz).queryByLabelText('Employer')).toBeNull()
    expect(within(biz).queryByText('Salary')).toBeNull()
    expect(screen.getByRole('group', { name: 'Profession' })).toBeInTheDocument()
  })

  it('opens on Business when only a business is recorded, and says when a side is empty', async () => {
    employer = null
    render(wrap(tab))
    const card = await workCard()
    expect(within(card).getByLabelText('Business name')).toHaveValue('CRUZ SARI-SARI')
    await userEvent.click(within(card).getByRole('button', { name: 'Employment' }))
    expect(screen.getByText('No employment is recorded for this member.')).toBeInTheDocument()
  })

  it('shows every field of a side while editing, even when empty', async () => {
    employer = null
    render(wrap(<EditCtx.Provider value={{ editing: true, draft: {}, set: () => {} }}>{tab}</EditCtx.Provider>))
    const card = await workCard()
    await userEvent.click(within(card).getByRole('button', { name: 'Employment' }))
    expect(within(card).getByLabelText('Employer')).toHaveValue('')
    expect(within(card).getByLabelText('Employer phone')).toBeInTheDocument()
  })
})

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { type ReactNode } from 'react'
import { DetailsTab } from './InfoTabs'
import type { ContactRequest, Me, MemberContact, MemberDetails, MemberRequest } from '../api'
import { AppThemeProvider } from '../theme'
import { SessionCtx } from '../sessionContext'

const id = { branchCode: 1, clientId: 5 }
const sent: ContactRequest[] = []
const contacts: MemberContact[] = [{ id: 7, kind: 'MOBILE', kindLabel: 'Mobile', value: '09181112222', label: 'Office', addedBy: 'ana', added: '2026-11-30' }]
const waiting: MemberRequest[] = [{
  id: 41, branchCode: 1, kind: 'CONTACT', clientId: 5, summary: 'Add contact Email ana@example.ph to 5 (CRUZ, ANA)', status: 'PENDING', requestedBy: 'a',
  requestedAt: '2026-11-30T09:00:00', decidedBy: null, decidedAt: null, decisionNote: null, payload: { action: 'ADD', kind: 'EMAIL', value: 'ana@example.ph' },
}]

vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getMemberDetails: vi.fn(async (): Promise<MemberDetails> => ({
    contacts: [{ title: 'Phone and online', fields: [
      { label: 'Mobile', key: 'CellNum', value: '09171234567', kind: 'text', editable: true },
      { label: 'Residence Telephone', key: 'ResTelNum', value: null, kind: 'text', editable: true },
      { label: 'Email', key: 'EmailAddress', value: null, kind: 'text', editable: true },
    ] }],
  })),
  getMemberContacts: vi.fn(async () => contacts),
  listMemberRequests: vi.fn(async () => waiting),
  requestMemberContact: vi.fn(async (body: ContactRequest) => { sent.push(body); return { ...waiting[0], id: 42 } }),
}))

const me = (canEdit: boolean) => ({ username: 'a', name: 'A', roles: [], canEdit, canApprove: false, admin: false, mustChangePassword: false }) as Me

function wrap(children: ReactNode, who: Me) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <SessionCtx.Provider value={who}><QueryClientProvider client={qc}><AppThemeProvider>{children}</AppThemeProvider></QueryClientProvider></SessionCtx.Provider>
}

describe('Contacts > Phone and online: additional contacts', () => {
  it('lists the additional contacts and what is waiting, and the + sends a contact for approval', async () => {
    render(wrap(<DetailsTab id={id} tab="contacts" title="Contacts" />, me(true)))
    const sec = await screen.findByRole('group', { name: 'Phone and online' })
    expect(await within(sec).findByLabelText('Mobile · Office')).toHaveValue('09181112222')
    expect(await within(sec).findByText(/Add contact Email ana@example.ph/)).toBeInTheDocument()

    await userEvent.click(within(sec).getByRole('button', { name: 'Add a contact' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a contact' })
    await userEvent.click(within(dialog).getByLabelText('Kind'))
    await userEvent.click(screen.getByRole('option', { name: 'Telephone' }))
    await userEvent.type(within(dialog).getByLabelText(/Telephone number/), '(02) 8123 4567')
    await userEvent.type(within(dialog).getByLabelText('Label (optional)'), 'Home')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    expect(sent.at(-1)).toEqual({ branchCode: 1, clientId: 5, action: 'ADD', contactId: null, kind: 'PHONE', value: '(02) 8123 4567', label: 'Home', note: null })
  })

  it('asks for a reason before sending a removal', async () => {
    render(wrap(<DetailsTab id={id} tab="contacts" title="Contacts" />, me(true)))
    const sec = await screen.findByRole('group', { name: 'Phone and online' })
    await userEvent.click(await within(sec).findByRole('button', { name: 'Remove mobile 09181112222' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Confirm' })).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason for removing'), 'No longer used')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    expect(sent.at(-1)).toMatchObject({ action: 'REMOVE', contactId: 7, note: 'No longer used' })
  })

  it('offers no + or remove to someone who cannot edit members', async () => {
    render(wrap(<DetailsTab id={id} tab="contacts" title="Contacts" />, me(false)))
    const sec = await screen.findByRole('group', { name: 'Phone and online' })
    expect(await within(sec).findByLabelText('Mobile · Office')).toBeInTheDocument()
    expect(within(sec).queryByRole('button', { name: 'Add a contact' })).toBeNull()
    expect(within(sec).queryByRole('button', { name: /Remove/ })).toBeNull()
  })
})

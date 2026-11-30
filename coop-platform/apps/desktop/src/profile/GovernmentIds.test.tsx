import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { useState, type ReactNode } from 'react'
import { DetailsTab } from './InfoTabs'
import { EditCtx } from './editing'
import type { DetailField, Me, MemberDetails } from '../api'
import { AppThemeProvider } from '../theme'
import { SessionCtx } from '../sessionContext'

const id = { branchCode: 1, clientId: 5 }
const f = (label: string, key: string, value: string | null = null): DetailField => ({ label, key, value, kind: 'text', editable: true })

// Contacts > Government IDs as the server sends it: the member has a TIN and a PhilHealth number, nothing else.
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getMemberDetails: vi.fn(async (): Promise<MemberDetails> => ({
    contacts: [{ title: 'Government IDs', fields: [
      f('TIN', 'TINNum', '123-456-789'), f('SSS', 'SSSGSISNum'), f('GSIS', 'GSISNum'), f('PhilHealth', 'PhilHealthNum', '12-0000'), f('Pag-IBIG', 'PagibigNum'), f('PhilSys', 'PhilSysNum'),
    ] }],
  })),
}))

const me = { username: 'a', name: 'A', roles: ['ADMIN'], canEdit: true, canApprove: false, admin: true, mustChangePassword: false } as Me

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <SessionCtx.Provider value={me}><QueryClientProvider client={qc}><AppThemeProvider>{children}</AppThemeProvider></QueryClientProvider></SessionCtx.Provider>
}

function Editing({ seen }: { seen: (d: Record<string, string>) => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const set = (col: string, v: string) => setDraft((d) => { const n = { ...d, [col]: v }; seen(n); return n })
  return <EditCtx.Provider value={{ editing: true, draft, set }}><DetailsTab id={id} tab="contacts" title="Contacts" /></EditCtx.Provider>
}

describe('Contacts > Government IDs', () => {
  it('shows TIN and GSIS, and the other IDs only when the member has one', async () => {
    render(wrap(<DetailsTab id={id} tab="contacts" title="Contacts" />))
    const sec = await screen.findByRole('group', { name: 'Government IDs' })
    expect(within(sec).getByLabelText('TIN')).toHaveValue('123-456-789')
    expect(within(sec).getByLabelText('GSIS')).toBeInTheDocument()
    expect(within(sec).getByLabelText('PhilHealth')).toHaveValue('12-0000')
    expect(within(sec).queryByLabelText('Pag-IBIG')).toBeNull()
    expect(within(sec).queryByLabelText('SSS')).toBeNull()
    expect(within(sec).queryByLabelText('Add another ID')).toBeNull()
  })

  it('adds another ID from the list while editing, then takes its number', async () => {
    let draft: Record<string, string> = {}
    render(wrap(<Editing seen={(d) => { draft = d }} />))
    const sec = await screen.findByRole('group', { name: 'Government IDs' })
    expect(within(sec).queryByLabelText('Pag-IBIG')).toBeNull()
    await userEvent.click(within(sec).getByLabelText('Add another ID'))
    const options = screen.getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Choose an ID', 'SSS', 'Pag-IBIG', 'PhilSys'])
    await userEvent.click(screen.getByRole('option', { name: 'Pag-IBIG' }))
    await userEvent.type(within(sec).getByLabelText('Pag-IBIG'), '1212')
    expect(draft.PagibigNum).toBe('1212')
    await userEvent.click(within(sec).getByLabelText('Add another ID'))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose an ID', 'SSS', 'PhilSys'])
  })
  it('writes the TIN as XXX-XXX-XXX, with an optional 3-digit branch code, while it is typed, and says when digits are missing', async () => {
    let draft: Record<string, string> = {}
    render(wrap(<Editing seen={(d) => { draft = d }} />))
    const sec = await screen.findByRole('group', { name: 'Government IDs' })
    const tin = within(sec).getByLabelText('TIN')
    await userEvent.clear(tin)
    await userEvent.type(tin, '98765')
    expect(tin).toHaveValue('987-65')
    expect(within(sec).getByText('Type all 9 digits, XXX-XXX-XXX (4 more).')).toBeInTheDocument()
    await userEvent.type(tin, 'ab4321')
    expect(tin).toHaveValue('987-654-321')
    expect(draft.TINNum).toBe('987-654-321')
    expect(within(sec).queryByText(/Type all 9 digits/)).toBeNull()
    await userEvent.type(tin, '0')
    expect(tin).toHaveValue('987-654-321-0')
    expect(within(sec).getByText('The branch code has 3 digits, XXX-XXX-XXX-XXX (2 more), or remove it.')).toBeInTheDocument()
    await userEvent.type(tin, '00999')
    expect(tin).toHaveValue('987-654-321-000')
    expect(draft.TINNum).toBe('987-654-321-000')
    expect(within(sec).queryByText(/branch code/)).toBeNull()
  })
  it('adds PhilSys from the list and writes its 16 digits as XXXX-XXXX-XXXX-XXXX', async () => {
    let draft: Record<string, string> = {}
    render(wrap(<Editing seen={(d) => { draft = d }} />))
    const sec = await screen.findByRole('group', { name: 'Government IDs' })
    await userEvent.click(within(sec).getByLabelText('Add another ID'))
    await userEvent.click(screen.getByRole('option', { name: 'PhilSys' }))
    const ps = within(sec).getByLabelText('PhilSys')
    await userEvent.type(ps, '123456789012')
    expect(ps).toHaveValue('1234-5678-9012')
    expect(within(sec).getByText(/Type all 16 digits .* \(4 more\)/)).toBeInTheDocument()
    await userEvent.type(ps, '3456789')
    expect(ps).toHaveValue('1234-5678-9012-3456')
    expect(draft.PhilSysNum).toBe('1234-5678-9012-3456')
  })
})

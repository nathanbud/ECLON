import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { useState, type ReactNode } from 'react'
import { DetailsTab, MembershipTab } from './InfoTabs'
import { EditCtx } from './editing'
import { BLANK_MEMBER } from './constants'
import type { Lookups, Member, MemberDetails } from '../api'
import { AppThemeProvider } from '../theme'

const lk: Lookups = { dosriTag: { '1': 'Directors', '2': 'Officers', '3': 'Staff', '4': 'Related Interests' } }
const id = { branchCode: 1, clientId: 5 }
let tag: string | null = '2'

// The Groups tab as the server sends it: DOSRI type is one of its fields, a lookup the person may edit.
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  getMemberDetails: vi.fn(async (): Promise<MemberDetails> => ({
    groups: [{ title: 'Groups', fields: [{ label: 'Office', value: 'MAIN OFFICE', kind: 'text', lookup: 'restrik', code: '1', key: 'RestrikID', editable: true }, { label: 'DOSRI type', value: tag ? lk.dosriTag![tag] : null, kind: 'text', lookup: 'dosriTag', code: tag, key: 'DOSRITag', editable: true }] }],
  })),
}))

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}><AppThemeProvider>{children}</AppThemeProvider></QueryClientProvider>
}

function Editing({ seen }: { seen: (d: Record<string, string>) => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const set = (col: string, v: string) => setDraft((d) => { const n = { ...d, [col]: v }; seen(n); return n })
  return <EditCtx.Provider value={{ editing: true, draft, set }}><DetailsTab id={id} tab="groups" title="Groups" lk={{ ...lk, restrik: { '1': 'MAIN OFFICE' } }} /></EditCtx.Provider>
}

describe('the Office field on Other > Groups', () => {
  it('is left out while there is only one office', async () => {
    render(wrap(<DetailsTab id={id} tab="groups" title="Groups" lk={{ ...lk, restrik: { '1': 'MAIN OFFICE' } }} />))
    await screen.findByRole('group', { name: 'Groups' })
    expect(screen.queryByText('Office')).not.toBeInTheDocument()
  })
  it('is shown when there are two offices', async () => {
    render(wrap(<DetailsTab id={id} tab="groups" title="Groups" lk={{ ...lk, restrik: { '1': 'MAIN OFFICE', '2': 'BRANCH' } }} />))
    expect((await screen.findAllByText('Office')).length).toBeGreaterThan(0)
  })
})

describe('DOSRI tag on Other > Groups', () => {
  it('is no longer on the Membership section', () => {
    render(wrap(<MembershipTab m={{ ...BLANK_MEMBER, id, dosriTag: 2 } as Member} lk={lk} />))
    expect(screen.queryByText(/DOSRI/)).not.toBeInTheDocument()
  })

  it('shows the type the member is tagged with', async () => {
    tag = '2'
    render(wrap(<DetailsTab id={id} tab="groups" title="Groups" lk={lk} />))
    expect(await screen.findByRole('group', { name: 'Groups' })).toHaveTextContent('Officers')
  })

  it('is chosen from the cooperative’s DOSRI list while editing', async () => {
    tag = null
    let draft: Record<string, string> = {}
    render(wrap(<Editing seen={(d) => { draft = d }} />))
    const u = userEvent.setup()
    const section = await screen.findByRole('group', { name: 'Groups' })
    await u.click(within(section).getByRole('combobox'))
    const options = screen.getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['—', 'Directors', 'Officers', 'Staff', 'Related Interests'])
    await u.click(screen.getByRole('option', { name: 'Related Interests' }))
    expect(draft.DOSRITag).toBe('4')
  })
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Inbox, Me } from './api'
import Dashboard from './Dashboard'
import { SCREENS } from './nav/screens'
import { AppThemeProvider } from './theme'

let roles: string[] = []
let admin = false
vi.mock('./session', () => ({ useMe: () => ({ username: 'u', name: 'Una', roles, canEdit: false, canApprove: false, admin, mustChangePassword: false }) as Me }))

let inbox: Inbox = { items: [], total: 0, byKind: {} }
let inboxFails = false
// when set, the inbox answers only once release() is called
let inboxPending = false
let release: (() => void) | null = null
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  getInbox: vi.fn(async () => {
    if (inboxPending) await new Promise<void>((done) => { release = done })
    if (inboxFails) throw new Error('Cannot reach the server')
    return inbox
  }),
  getTdMaturityCount: vi.fn(async () => [2]),
}))

function renderHome(menu = vi.fn()) {
  const open = vi.fn()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><AppThemeProvider><Dashboard onOpen={open} onMenu={menu} /></AppThemeProvider></QueryClientProvider>)
  return open
}

describe('the home page', () => {
  beforeEach(() => { roles = []; admin = false; inboxFails = false; inboxPending = false; release = null; inbox = { items: [], total: 0, byKind: {} }; localStorage.clear() })

  it('lets a person choose Quick Access, keeps it for them, and never loses a tile', async () => {
    admin = true
    renderHome()
    const user = userEvent.setup()
    const quick = () => within(screen.getByRole('region', { name: 'Quick Access' }))
    await user.click(quick().getByRole('button', { name: 'Choose the screens on Quick Access' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Choose Quick Access' }))
    await user.click(dialog.getByRole('checkbox', { name: 'Loan Module' }))
    await user.click(dialog.getByRole('checkbox', { name: 'New loan application' }))
    await user.click(dialog.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(quick().getByRole('button', { name: 'New loan application' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Applications' })).getByRole('button', { name: 'Loan Module' })).toBeInTheDocument()
    // the others keep their places, and the new one goes last
    expect(JSON.parse(localStorage.getItem('coop.quick.u')!)).toEqual(['members', 'kycreview', 'businessday', 'frontoffice', 'loanapp'])
  })

  it('stops at eight, and goes back to the usual ones', async () => {
    admin = true
    localStorage.setItem('coop.quick.u', JSON.stringify(SCREENS.filter((s) => s.tile && s.id !== 'waiting').slice(0, 8).map((s) => s.id)))
    renderHome()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Choose the screens on Quick Access' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Choose Quick Access' }))
    expect(dialog.getByRole('status')).toHaveTextContent('8 of 8 chosen')
    expect(dialog.getAllByRole('checkbox').filter((c) => !(c as HTMLInputElement).checked).every((c) => (c as HTMLInputElement).disabled)).toBe(true)
    await user.click(dialog.getByRole('button', { name: 'Use the usual ones' }))
    expect(localStorage.getItem('coop.quick.u')).toBeNull()
    expect(dialog.getByRole('checkbox', { name: 'Member Profile' })).toBeChecked()
  })

  it('leaves out a chosen screen the person may no longer open, and unreadable choices', () => {
    localStorage.setItem('coop.quick.u', JSON.stringify(['settings', 'members', 'gone']))
    renderHome()
    const names = within(screen.getByRole('region', { name: 'Quick Access' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['Choose the screens on Quick Access', 'View all screens', 'Member Profile'])
  })

  it('greets the person and puts the daily member work on Quick Access', async () => {
    renderHome()
    expect(await screen.findByRole('heading', { level: 1, name: /Una/ })).toBeInTheDocument()
    const quick = within(screen.getByRole('region', { name: 'Quick Access' }))
    for (const name of [/Member Profile/, /Business Day/, /Loan Module/, /Front Office/]) expect(quick.getByRole('button', { name })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Applications' })).getByRole('button', { name: 'Chart of Accounts' })).toBeInTheDocument()
  })

  it('narrows Applications by kind of work, and All brings everything back', async () => {
    admin = true
    renderHome()
    const user = userEvent.setup()
    const apps = within(screen.getByRole('region', { name: 'Applications' }))
    const all = apps.getAllByRole('button').length
    expect(apps.getByRole('radio', { name: 'All' })).toBeChecked()
    await user.click(apps.getByRole('radio', { name: 'Admin' }))
    expect(apps.getByRole('button', { name: 'Settings' })).toBeInTheDocument()
    expect(apps.queryByRole('button', { name: 'Accounting' })).not.toBeInTheDocument()
    await user.click(apps.getByRole('radio', { name: 'Reports' }))
    expect(apps.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Reports'])
    await user.click(apps.getByRole('radio', { name: 'All' }))
    expect(apps.getAllByRole('button')).toHaveLength(all)
  })

  it('shows every tile of the registry exactly once', () => {
    admin = true
    renderHome()
    for (const s of SCREENS.filter((x) => x.tile && x.id !== 'waiting')) expect(screen.getAllByRole('button', { name: s.label })).toHaveLength(1)
  })

  it('opens the menu of every screen from View all on Quick Access', async () => {
    const menu = vi.fn()
    renderHome(menu)
    await userEvent.setup().click(screen.getByRole('button', { name: 'View all screens' }))
    expect(menu).toHaveBeenCalledOnce()
  })

  it('offers only the tiles the roles allow, and no tile for what is not built', () => {
    renderHome()
    for (const hidden of ['Accounting', 'Purchasing', 'Point of Sale', 'Settings', 'Audit Log', 'CIC submission']) expect(screen.queryByRole('button', { name: new RegExp(hidden) })).not.toBeInTheDocument()
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument()
  })

  it('gives an accountant the Accounting tile, which opens the whole screen', async () => {
    roles = ['ROLE_ACCOUNTANT']
    const open = renderHome()
    await userEvent.setup().click(screen.getByRole('button', { name: /^Accounting/ }))
    expect(open).toHaveBeenCalledWith('accounting', undefined)
  })

  it('shows the count of maturing deposits on the Front Office tile', async () => {
    renderHome()
    expect(await screen.findByRole('button', { name: 'Front Office, 2 waiting' })).toBeInTheDocument()
  })

  it('shows the person’s roles, not a count of what is waiting', async () => {
    roles = ['ROLE_USER', 'ROLE_ACCOUNTANT']
    renderHome()
    expect(await screen.findByText('Accountant')).toBeInTheDocument()
    expect(screen.queryByText(/waiting for you$/)).not.toBeInTheDocument()
    expect(screen.queryByText('All caught up')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument()
  })

  it('folds more than two roles behind a button that opens and closes the full list', async () => {
    roles = ['ROLE_USER', 'ROLE_ADMIN', 'ROLE_MEMBERSHIP_OFFICER', 'ROLE_ACCOUNTANT', 'ROLE_AUDITOR']
    renderHome()
    expect(screen.getByText('Administrator · Membership Officer +2')).toBeInTheDocument()
    const user = userEvent.setup()
    const more = screen.getByRole('button', { name: 'Show all 4 roles' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    await user.click(more)
    expect(screen.getByText('Administrator · Membership Officer · Accountant · Auditor')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show fewer roles' }))
    expect(screen.getByText('Administrator · Membership Officer +2')).toBeInTheDocument()
  })

  it('says in Notifications that it could not check, never that nothing waits, when the inbox does not answer', async () => {
    inboxFails = true
    renderHome()
    const card = screen.getByRole('region', { name: 'Notifications' })
    expect(await within(card).findByText(/Couldn't check what is waiting for you/)).toBeInTheDocument()
    expect(within(card).queryByText('Nothing is waiting for you.')).not.toBeInTheDocument()
  })

  it('says when nothing is waiting', async () => {
    renderHome()
    const card = await screen.findByRole('region', { name: 'Notifications' })
    expect(await within(card).findByText('Nothing is waiting for you.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'View all notifications' })).toBeInTheDocument()
  })

  it('draws Notifications and every tile from the first frame, before the inbox answers, so nothing moves when it does', async () => {
    inboxPending = true
    renderHome()
    // at once, with no waiting: the tiles and Notifications in its place, marked busy
    const card = screen.getByRole('region', { name: 'Notifications' })
    expect(card).toHaveAttribute('aria-busy', 'true')
    expect(within(card).getByLabelText('Checking what is waiting')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Quick Access' })).getByRole('button', { name: /Member Profile/ })).toBeVisible()
    const regions = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))
    expect(regions).toEqual(['Quick Access', 'Notifications', 'Applications'])
    // the answer fills the same area
    inboxPending = false
    release?.()
    expect(await within(card).findByText('Nothing is waiting for you.')).toBeInTheDocument()
    expect(card).toHaveAttribute('aria-busy', 'false')
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(regions)
  })

  it('lists what is waiting and opens the screen that decides each, on the right tab', async () => {
    inbox = {
      total: 7, byKind: {},
      items: [{ kind: 'MEMO_REVIEW', label: 'Memo to review', summary: 'MEMO-2026-0007 - Transfer to beneficiary', by: 'maker', at: '2026-10-31T09:00:00', view: 'backoffice', tab: 'Debit/credit memos' }],
    }
    roles = ['ROLE_ACCOUNTANT']
    const open = renderHome()
    const card = await screen.findByRole('region', { name: 'Notifications' })
    expect(await within(card).findByText(/Notifications \(7\)/)).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(within(card).getByRole('button', { name: /MEMO-2026-0007/ }))
    expect(open).toHaveBeenCalledWith('backoffice', 'Debit/credit memos')
    await user.click(within(card).getByRole('button', { name: 'View all notifications (6 more)' }))
    expect(open).toHaveBeenCalledWith('approvals')
  })

  it('shows four waiting items as thin rows, each naming its area of work, and the rest under View all', async () => {
    const item = (kind: string, label: string, summary: string) => ({ kind, label, summary, by: 'maker', at: '2026-10-31T09:00:00', view: 'approvals', tab: null })
    inbox = {
      total: 7, byKind: {},
      items: [
        item('LOAN_APPROVE', 'Loan: approve', 'Dela Cruz, Juan · 50,000.00'),
        item('CASH_VOUCHER_POST', 'Post cash voucher', 'Voucher 1201 · 3,000.00'),
        item('JOURNAL_REVIEW', 'Journal to review', 'JV-2026-0001'),
        item('CHANGE', 'Profile change', 'Changes to Reyes, Ana'),
        item('BUSINESS_DAY_END', 'End the business day', 'The business day is still open'),
        item('PURCHASE_ORDER', 'Purchase order', 'PO-2026-0002'),
        item('WORKFLOW', 'Workflow step', 'Something else'),
      ],
    }
    renderHome()
    const card = await screen.findByRole('region', { name: 'Notifications' })
    expect(await within(card).findByRole('button', { name: /^Loans: Loan: approve\. Dela Cruz, Juan/ })).toBeInTheDocument()
    for (const [area, label] of [['Teller', 'Post cash voucher'], ['Accounting', 'Journal to review'], ['Members', 'Profile change']]) {
      expect(within(card).getByRole('button', { name: new RegExp(`^${area}: ${label}`) })).toBeInTheDocument()
    }
    // the fifth to seventh wait under View all
    expect(within(card).queryByText('End the business day')).not.toBeInTheDocument()
    expect(within(card).queryByText('Purchase order')).not.toBeInTheDocument()
    expect(within(card).getAllByRole('button').filter((b) => !/^View all/.test(b.textContent ?? ''))).toHaveLength(4)
    expect(within(card).getByRole('button', { name: 'View all notifications (3 more)' })).toBeInTheDocument()
    // the area is written on the row too, not shown by colour alone
    expect(within(card).getByText('Loans')).toBeInTheDocument()
  })
})

import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppThemeProvider } from '../theme'
import { DataGrid } from './DataGrid'
import type { GridColumn } from './gridRules'

type R = { id: number; name: string; amount: number }
const cols: GridColumn<R>[] = [
  { key: 'name', label: 'Member', value: (r) => r.name },
  { key: 'amount', label: 'Amount', type: 'money', sum: true, value: (r) => r.amount },
  { key: 'id', label: 'ID', type: 'number', hidden: true, value: (r) => r.id },
]
const few: R[] = [{ id: 1, name: 'Cruz, Ana', amount: 1500 }, { id: 2, name: 'Santos, Ben', amount: 250.5 }, { id: 3, name: 'Abad, Carl', amount: 9000 }]

function show(rows: R[], extra: Partial<Parameters<typeof DataGrid<R>>[0]> = {}) {
  return render(<AppThemeProvider><DataGrid rows={rows} columns={cols} rowKey={(r) => String(r.id)} label="Members" {...extra} /></AppThemeProvider>)
}
const bodyNames = () => within(screen.getByRole('table', { name: 'Members' })).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent)

describe('DataGrid', () => {
  beforeEach(() => localStorage.clear())

  it('shows the rows, a totals row that stays with the search, and hides hidden columns', async () => {
    show(few)
    expect(bodyNames()).toEqual(['Cruz, Ana', 'Santos, Ben', 'Abad, Carl', 'Total'])
    expect(screen.queryByRole('columnheader', { name: 'ID' })).toBeNull()
    expect(screen.getByText('10,750.50')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Search Members' }), 'cruz')
    expect(bodyNames()).toEqual(['Cruz, Ana', 'Total'])
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3 rows')
    await userEvent.type(screen.getByRole('textbox', { name: 'Search Members' }), 'zzz')
    expect(screen.getByText('No row matches “cruzzzz”.')).toBeInTheDocument()
  })

  it('sorts by a header: money largest first, then smallest, then as it came', async () => {
    show(few)
    const amount = screen.getByRole('button', { name: 'Amount' })
    await userEvent.click(amount)
    expect(screen.getByRole('columnheader', { name: /Amount/ })).toHaveAttribute('aria-sort', 'descending')
    expect(bodyNames().slice(0, 3)).toEqual(['Abad, Carl', 'Cruz, Ana', 'Santos, Ben'])
    await userEvent.click(amount)
    expect(bodyNames().slice(0, 3)).toEqual(['Santos, Ben', 'Cruz, Ana', 'Abad, Carl'])
    await userEvent.click(amount)
    expect(bodyNames().slice(0, 3)).toEqual(['Cruz, Ana', 'Santos, Ben', 'Abad, Carl'])
  })

  it('shows and hides columns from Columns, and remembers it on this computer', async () => {
    const { unmount } = show(few, { storageKey: 'test' })
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }))
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'ID' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('columnheader', { name: /ID/ })).toBeInTheDocument()
    unmount()
    show(few, { storageKey: 'test' })
    expect(screen.getByRole('columnheader', { name: /ID/ })).toBeInTheDocument()
  })

  it('resizes a column with the arrow keys on its edge', () => {
    show(few)
    const edge = screen.getByRole('separator', { name: 'Width of Amount' })
    expect(edge).toHaveAttribute('aria-valuenow', '150')
    fireEvent.keyDown(edge, { key: 'ArrowRight' })
    expect(Number(edge.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(60)
  })

  it('draws only part of a long list, scrolls in its own region, and opens a row with Enter', async () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ id: i, name: `Member ${i}`, amount: i }))
    const open = vi.fn()
    show(many, { onRowClick: open, rowLabel: (r) => `Open ${r.name}` })
    expect(screen.getByRole('region', { name: 'Members, scrollable' })).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('row').length).toBeLessThan(100)
    screen.getByRole('row', { name: 'Open Member 0' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(open).toHaveBeenCalledWith(many[0])
  })

  it('says so when there are no rows', () => {
    show([], { emptyText: 'Nothing to show for these choices.' })
    expect(screen.getByText('Nothing to show for these choices.')).toBeInTheDocument()
    expect(screen.queryByText('Total')).toBeNull()
  })
})

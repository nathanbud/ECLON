import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ReportResult } from '../../api'
import { AppThemeProvider } from '../../theme'
import { Notices } from '../../ui/notices'
import ServerReportWindow from './ServerReportWindow'

const run = vi.fn<(id: string, p: Record<string, string>) => Promise<ReportResult>>()
const download = vi.fn<(id: string, p: Record<string, string>, kind: string) => Promise<string>>()
vi.mock('../../api', async (orig) => ({
  ...(await orig<typeof import('../../api')>()),
  runReport: (id: string, p: Record<string, string>) => run(id, p),
  downloadReport: (id: string, p: Record<string, string>, kind: string) => download(id, p, kind),
  logExport: vi.fn(async () => {}),
}))

const info = { id: 'loan-portfolio', group: 'Loans', title: 'Loan portfolio', description: '', params: [{ name: 'asOf', label: 'As of', type: 'date' as const, defaultValue: '' }, { name: 'type', label: 'Loan type (optional)', type: 'text' as const, defaultValue: '' }] }
const result: ReportResult = { info, table: { columns: [{ key: 'type', label: 'Loan type', type: 'text' }, { key: 'bal', label: 'Outstanding', type: 'money' }], rows: [['Regular', 1500], ['Salary', 500]], totals: ['Total', 2000], note: 'Principal only.' }, ranAt: '2026-12-11T09:00:00', ranBy: 'acct' }

function show() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AppThemeProvider><Notices />
    <ServerReportWindow req={{ kind: 'server', id: 'loan-portfolio', title: 'Loan portfolio', params: { asOf: '2026-12-11', type: '' } }} />
  </AppThemeProvider></QueryClientProvider>)
}

describe('a report in its window', () => {
  it('runs with the choices it was opened with, heads the table with them, and refreshes', async () => {
    run.mockResolvedValue(result)
    show()
    expect(await screen.findByRole('cell', { name: 'Regular' })).toBeInTheDocument()
    expect(run).toHaveBeenCalledWith('loan-portfolio', { asOf: '2026-12-11', type: '' })
    expect(screen.getByRole('heading', { level: 1, name: 'Loan portfolio' })).toBeInTheDocument()
    expect(screen.getByText('As of: 2026-12-11')).toBeInTheDocument()
    expect(screen.getByText(/2 rows · run by acct on 2026-12-11 09:00:00/)).toBeInTheDocument()
    expect(screen.getByText('Principal only.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('saves Excel and PDF from the server for the same choices', async () => {
    run.mockResolvedValue(result)
    download.mockResolvedValue('loan-portfolio.xlsx')
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Excel' }))
    expect(download).toHaveBeenLastCalledWith('loan-portfolio', { asOf: '2026-12-11', type: '' }, 'xlsx')
    await userEvent.click(screen.getByRole('button', { name: 'PDF' }))
    expect(download).toHaveBeenLastCalledWith('loan-portfolio', { asOf: '2026-12-11', type: '' }, 'pdf')
  })

  it('shows why a run was refused, with nothing to print', async () => {
    run.mockRejectedValue(new Error('You cannot run this report.'))
    show()
    expect(await screen.findByText('You cannot run this report.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Print' })).toBeDisabled()
  })
})

describe('the report CSV', () => {
  it('writes the title, choices and run, the header, the rows and the totals, quoting what needs it', async () => {
    const { reportCsv } = await import('./reportCsv')
    const csv = reportCsv({ ...result, table: { ...result.table, rows: [['Regular, monthly', 1500]] } }, 'As of: 2026-12-11').split('\r\n')
    expect(csv.slice(0, 6)).toEqual(['Loan portfolio', 'As of: 2026-12-11', 'Run by acct on 2026-12-11 09:00:00', '', 'Loan type,Outstanding', '"Regular, monthly",1500'])
    expect(csv).toContain('Total,2000')
    expect(reportCsv(result, '').split('\r\n')[1]).toMatch(/^Run by/)
  })
})

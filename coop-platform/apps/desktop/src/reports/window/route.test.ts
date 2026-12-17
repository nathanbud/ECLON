import { describe, expect, it } from 'vitest'
import { readReportWindow, reportWindowHash, reportWindowTitle, type ReportWindowRequest } from './route'

const listingForm = { from: '2025-03-01', to: '2025-03-31', types: [10], accounts: ['101'], tags: [1], amountOp: '<>', amount: 0, explanation: null,
  encodedBy: [42], approvedBy: [], postedBy: [], title: 'Transactions listing', showExplanation: true, groupBy: ['type'], groupLabels: ['Transaction type'], totalsOnly: false }

describe('the report window address', () => {
  it('carries every kind of report and its choices to the window and back', () => {
    const requests: ReportWindowRequest[] = [
      { kind: 'server', id: 'trial-balance', title: 'Trial balance', params: { asOf: '2025-03-31' } },
      { kind: 'listing', form: listingForm },
      { kind: 'par', branch: 1, asOf: '2025-03-31' },
      { kind: 'recon', branch: 2, asOf: '2025-03-31' },
    ]
    for (const r of requests) {
      expect(reportWindowHash(r).startsWith('#/report?')).toBe(true)
      expect(readReportWindow(reportWindowHash(r))).toEqual(r)
    }
    expect(reportWindowTitle(requests[1])).toBe('Transactions listing (2025-03-01 to 2025-03-31)')
  })

  it('refuses a missing, broken or unknown request', () => {
    expect(readReportWindow('#/report')).toBeNull()
    expect(readReportWindow('#/report?r=%7Bbroken')).toBeNull()
    expect(readReportWindow(reportWindowHash({ kind: 'nope' } as unknown as ReportWindowRequest))).toBeNull()
    expect(readReportWindow(reportWindowHash({ kind: 'par', branch: 0, asOf: '2025-03-31' }))).toBeNull()
    expect(readReportWindow(reportWindowHash({ kind: 'server', id: 'x', title: 'X' } as unknown as ReportWindowRequest))).toBeNull()
  })
})

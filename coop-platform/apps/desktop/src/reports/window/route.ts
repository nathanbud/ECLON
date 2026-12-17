import type { AgingRequest } from '../../api/receivables'
import type { ListingForm } from '../listing'

/**
 * A report window's address: `#/report?r=<the request as JSON>`. Run report on any report screen opens one (`detachedWindow.openReportWindow`); the window reads the
 * request back and runs the report itself (`ReportWindow`).
 */
export const REPORT_ROUTE = '#/report'

/** What a report window shows: which report, and the choices it runs with. */
export type ReportWindowRequest =
  | { kind: 'server'; id: string; title: string; params: Record<string, string> }
  | { kind: 'listing'; form: ListingForm }
  | { kind: 'aging'; request: AgingRequest }
  | { kind: 'par'; branch: number; asOf: string }
  | { kind: 'recon'; branch: number; asOf: string }

export function reportWindowHash(r: ReportWindowRequest): string {
  return `${REPORT_ROUTE}?${new URLSearchParams({ r: JSON.stringify(r) })}`
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/** The request from a window's address, or null when it is missing, broken or not one this version knows. */
export function readReportWindow(hash: string): ReportWindowRequest | null {
  let r: unknown
  try {
    r = JSON.parse(new URLSearchParams(hash.split('?')[1] ?? '').get('r') ?? 'null')
  } catch {
    return null
  }
  if (!isObject(r)) return null
  switch (r.kind) {
    case 'server':
      return typeof r.id === 'string' && typeof r.title === 'string' && isObject(r.params) ? (r as ReportWindowRequest) : null
    case 'listing':
      return isObject(r.form) && isDate(r.form.from) && isDate(r.form.to) && Array.isArray(r.form.groupBy) && Array.isArray(r.form.groupLabels) ? (r as ReportWindowRequest) : null
    case 'aging':
      return isObject(r.request) && isDate(r.request.cutOff) ? (r as ReportWindowRequest) : null
    case 'par':
    case 'recon':
      return Number.isInteger(r.branch) && (r.branch as number) > 0 && isDate(r.asOf) ? (r as ReportWindowRequest) : null
    default:
      return null
  }
}

/** The window's name: the report and its date or period. */
export function reportWindowTitle(r: ReportWindowRequest): string {
  switch (r.kind) {
    case 'server': return r.title
    case 'listing': return `${r.form.title} (${r.form.from} to ${r.form.to})`
    case 'aging': return `Aging of receivables as of ${r.request.cutOff}`
    case 'par': return `Portfolio at Risk as of ${r.asOf}`
    case 'recon': return `SL reconciliation as of ${r.asOf}`
  }
}

/** What a report screen says when Run report could not open the window. */
export const NO_REPORT_WINDOW = 'The report window could not be opened. Allow pop-ups for this app and press Run report again; nothing was run.'

import { getJson, http, send } from './http'
import { saveDownload } from '../ui/download'

// ---- transaction listing (Reports > Transactions; after the old TRANSACTION LISTING FILTER) --------------------------------
export interface ListingCode { code: string; name: string }
export interface ListingOptions {
  from: string; to: string
  types: ListingCode[]; accounts: ListingCode[]; tags: ListingCode[]
  /** the branch's system users: code is the user's number */
  users: ListingCode[]
  groupings: { key: string; label: string }[]
  operators: string[]
}

export interface ListingRequest {
  from: string; to: string
  /** empty = all */
  types: number[]; accounts: string[]; tags: number[]
  /** compares the line's amount without its sign; null = no amount filter */
  amountOp: string | null; amount: number | null
  /** words the explanation must contain */
  explanation: string | null
  /** the User tab: user numbers who encoded, approved and posted the line; empty = anyone */
  encodedBy: number[]; approvedBy: number[]; postedBy: number[]
}

export interface ListingLine {
  date: string; ctl: number; doc: string; type: string; member: string; account: string; explanation: string
  debit: number; credit: number; tag: string; people: string
  /** the line's value for every grouping key */
  by: Record<string, string>
}

export interface ListingResult { from: string; to: string; lines: ListingLine[]; cut: boolean; ranBy: string; ranAt: string }

export const getListingOptions = () => getJson<ListingOptions>('/api/reports/transaction-listing/options')
export const runListing = (r: ListingRequest) => send<ListingResult>('POST', '/api/reports/transaction-listing', r)

/** How a report window shows the run, sent with a file so it is grouped the same way. */
export interface ListingView { title: string; groupBy: string[]; totalsOnly: boolean; showExplanation: boolean }

/**
 * The listing as an Excel workbook or a PDF (legal paper, landscape), grouped as the window shows it. The server reads the lines again, so the file holds its figures;
 * written to the export log and the audit log. Resolves to the file name.
 */
export async function downloadListing(request: ListingRequest, view: ListingView, kind: 'xlsx' | 'pdf'): Promise<string> {
  const name = `transaction-listing-${request.from}-${request.to}.${kind}`
  const body = JSON.stringify({ request, ...view })
  await saveDownload(name, () => http(`/api/reports/transaction-listing/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }))
  return name
}

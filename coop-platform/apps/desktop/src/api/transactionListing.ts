import { getJson, send } from './http'

// ---- transaction listing (Reports > Transactions; after the old TRANSACTION LISTING FILTER) --------------------------------
export interface ListingCode { code: string; name: string }
export interface ListingOptions {
  from: string; to: string
  types: ListingCode[]; accounts: ListingCode[]; tags: ListingCode[]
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
  /** sign-in name of who encoded, approved or posted the line */
  person: string | null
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

import { getJson, send } from './http'

/** What a member owes apart from loans, such as the canteen (the old system's accounts receivable, class 13). */
export interface ReceivableAccount {
  typeCode: number; type: string | null; refNo: number; opened: string | null; status: number; balance: number
  /** The type's credit limit, or null for none. */
  limit: number | null
  /** The day of the oldest charge not fully paid, payments going to the oldest first. */
  oldestUnpaid: string | null; lastActivity: string | null
}
export interface Receivables { accounts: ReceivableAccount[]; totalOwed: number }
/** A charge is positive, a payment negative. */
export interface ReceivableEntry { date: string; glDate: string | null; transactionCode: number; transaction: string | null; documentNo: string | null; amount: number; balanceAfter: number; controlNo: number | null }
export interface ReceivableHistory { account: ReceivableAccount; entries: ReceivableEntry[]; page: number; size: number; totalEntries: number }
export interface ReceivableReceipt {
  branchCode: number; year: number; controlNo: number; documentNo: string; date: string; clientId: number; clientName: string; account: string; amount: number; balanceAfter: number; cashier: string
}

export const getReceivables = (b: number, c: number) => getJson<Receivables>(`/api/members/${b}/${c}/receivables`)
export const getReceivableHistory = (b: number, c: number, type: number, ref: number, page: number, size: number) =>
  getJson<ReceivableHistory>(`/api/members/${b}/${c}/receivables/${type}/${ref}?page=${page}&size=${size}`)
/** Takes a cash payment at the window (a Cash Receipt). */
export const postReceivablePayment = (body: { clientId: number; typeCode: number; refNo: number; amount: number; explanation?: string; receiptNo?: string; confirmDuplicate: boolean }, key?: string) =>
  send<ReceivableReceipt>('POST', '/api/front-office/receivable-payments', body, key)

// ---- charge sheets: one total per member, entered by one person and posted when another approves ----------------------

/** ready: the type has its chart account. creditAccount: the one its last sheet used. */
export interface ChargeType { typeCode: number; name: string | null; ready: boolean; limit: number | null; creditAccount: string | null; creditTitle: string | null }
export interface ChargeSheet {
  id: number; reference: string; typeCode: number; type: string | null; date: string; description: string; creditAccount: string; creditTitle: string | null
  status: 'PENDING' | 'POSTED' | 'REJECTED' | 'WITHDRAWN'; createdBy: string; createdAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null
  documentNo: string | null; members: number; total: number
}
export interface ChargeLine { lineNo: number; clientId: number; name: string | null; amount: number; note: string | null; owed: number; overLimit: boolean; alsoOn: string | null }
export interface ChargeSheetDetail { sheet: ChargeSheet; lines: ChargeLine[] }
export interface ChargePage { setUp: boolean; types: ChargeType[]; sheets: ChargeSheet[] }
export interface ChargeSheetIn { typeCode: number; date: string; description: string; creditAccount: string; lines: { clientId: number; amount: number; note: string | null }[] }

export const getChargeSheets = () => getJson<ChargePage>('/api/charge-sheets')
export const getChargeSheet = (id: number) => getJson<ChargeSheetDetail>(`/api/charge-sheets/${id}`)
export const createChargeSheet = (body: ChargeSheetIn) => send<ChargeSheetDetail>('POST', '/api/charge-sheets', body)
export const approveChargeSheet = (id: number) => send<ChargeSheetDetail>('POST', `/api/charge-sheets/${id}/approve`, {})
export const closeChargeSheet = (id: number, how: 'reject' | 'withdraw', reason: string) => send<ChargeSheetDetail>('POST', `/api/charge-sheets/${id}/${how}`, { reason })

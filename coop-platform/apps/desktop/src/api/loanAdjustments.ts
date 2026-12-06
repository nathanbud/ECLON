import { getJson, send } from './http'

/** What a loan adjustment does; the server builds the ledger lines from it. */
export type LoanAdjustmentKind = 'REALLOCATE' | 'MOVE_PAYMENT' | 'RECLASSIFY' | 'WRITE_OFF' | 'REVERSAL'
export type LoanPart = 'PRINCIPAL' | 'INTEREST' | 'PENALTY'

export interface LoanAdjustmentRequest {
  branchCode: number; kind: LoanAdjustmentKind; clientId: number | null; typeCode: number | null; refNo: number | null
  fromPart: LoanPart | null; toPart: LoanPart | null; toClientId: number | null; toTypeCode: number | null; toRefNo: number | null
  toStatus: number | null; amount: number | null; authority: string | null; reason: string
}

export interface LoanAdjustmentLine {
  lineNo: number; account: string | null; accountTitle: string | null; clientId: number | null; clientName: string | null; typeCode: number | null
  loanType: string | null; refNo: number | null; part: string | null; debit: number; credit: number
}

export interface LoanAdjustmentPreview { lines: LoanAdjustmentLine[]; problems: string[]; ready: boolean }

export interface LoanAdjustment {
  id: number; branchCode: number; reference: string; kind: LoanAdjustmentKind; kindWords: string; clientId: number; clientName: string | null
  typeCode: number; loanType: string | null; refNo: number; amount: number | null; reason: string; authority: string | null; status: string
  createdBy: string; createdAt: string; approvedBy: string | null; postedBy: string | null; documentNo: string | null; reverses: number | null; reversed: boolean
}

export interface LoanAdjustmentDetail { summary: LoanAdjustment; lines: LoanAdjustmentLine[]; problems: string[]; cancelReason: string | null }

export interface AdjustableLoan {
  typeCode: number; type: string; refNo: number; status: number; statusWords: string; released: number; outstanding: number; interestPaid: number; penaltyPaid: number
}

export interface MemberLoansForAdjustment { clientId: number; clientName: string; loans: AdjustableLoan[] }

const BASE = '/api/loan-adjustments'

export const listLoanAdjustments = (branchCode: number) => getJson<LoanAdjustment[]>(`${BASE}?branchCode=${branchCode}`)
export const getLoanAdjustment = (id: number) => getJson<LoanAdjustmentDetail>(`${BASE}/${id}`)
export const getAdjustableLoans = (branchCode: number, clientId: number) =>
  getJson<MemberLoansForAdjustment>(`${BASE}/loans?branchCode=${branchCode}&clientId=${clientId}`)
export const previewLoanAdjustment = (r: LoanAdjustmentRequest) => send<LoanAdjustmentPreview>('POST', `${BASE}/preview`, r)
export const createLoanAdjustment = (r: LoanAdjustmentRequest) => send<LoanAdjustment>('POST', BASE, r)
export const loanAdjustmentStep = (id: number, step: 'submit' | 'approve' | 'post') => send<LoanAdjustment>('POST', `${BASE}/${id}/${step}`)
export const cancelLoanAdjustment = (id: number, reason: string) => send<LoanAdjustment>('POST', `${BASE}/${id}/cancel`, { reason })
export const reverseLoanAdjustment = (id: number, reason: string) => send<LoanAdjustment>('POST', `${BASE}/${id}/reverse`, { reason })

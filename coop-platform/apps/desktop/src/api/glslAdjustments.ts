import { getJson, send } from './http'

/** Why a GL/SL adjustment (the controlled exception to the control-account rule) is needed. */
export type GlSlCategory = 'SL_GL_DIFFERENCE' | 'PRIOR_POSTING' | 'OPENING_BALANCE' | 'OTHER'

/** One line as typed: on a member's account (its ledger account comes from the account type's link) or on a chart account. */
export interface GlSlLineIn {
  kind: 'MEMBER' | 'LEDGER'; clientId: number | null; slc: number | null; typeCode: number | null; refNo: number | null; account: string | null
  debit: number | null; credit: number | null; note: string | null
}

export interface GlSlAdjustmentRequest { branchCode: number; category: GlSlCategory; authority: string; reason: string; lines: GlSlLineIn[] }

export interface GlSlLine {
  lineNo: number; kind: 'MEMBER' | 'LEDGER'; account: string | null; accountTitle: string | null; control: boolean; clientId: number | null; clientName: string | null
  slc: number | null; typeCode: number | null; accountType: string | null; refNo: number | null; note: string | null; debit: number; credit: number
}

/** A control account group's difference from its members (ledger less members) now and after the adjustment. */
export interface GlSlFigure { title: string; before: number; after: number; widens: boolean }

export interface GlSlPreview { lines: GlSlLine[]; problems: string[]; reconciliation: GlSlFigure[]; ready: boolean }

export interface GlSlAdjustment {
  id: number; branchCode: number; reference: string; category: GlSlCategory; categoryWords: string; authority: string; reason: string; total: number; status: string
  createdBy: string; createdAt: string; approvedBy: string | null; postedBy: string | null; documentNo: string | null
}

export interface GlSlAdjustmentDetail { summary: GlSlAdjustment; lines: GlSlLine[]; problems: string[]; reconciliation: string | null; cancelReason: string | null }

export interface GlSlMemberAccount { slc: number; kind: string; typeCode: number; type: string; refNo: number; status: number; balance: number }

export interface GlSlMemberAccounts { clientId: number; clientName: string; accounts: GlSlMemberAccount[] }

const BASE = '/api/glsl-adjustments'

export const listGlSlAdjustments = (branchCode: number) => getJson<GlSlAdjustment[]>(`${BASE}?branchCode=${branchCode}`)
export const getGlSlAdjustment = (id: number) => getJson<GlSlAdjustmentDetail>(`${BASE}/${id}`)
export const getGlSlMemberAccounts = (branchCode: number, clientId: number) => getJson<GlSlMemberAccounts>(`${BASE}/accounts?branchCode=${branchCode}&clientId=${clientId}`)
export const previewGlSlAdjustment = (request: GlSlAdjustmentRequest, reconcile: boolean) => send<GlSlPreview>('POST', `${BASE}/preview`, { request, reconcile })
export const createGlSlAdjustment = (r: GlSlAdjustmentRequest) => send<GlSlAdjustment>('POST', BASE, r)
export const glSlAdjustmentStep = (id: number, step: 'submit' | 'approve' | 'post') => send<GlSlAdjustment>('POST', `${BASE}/${id}/${step}`)
export const cancelGlSlAdjustment = (id: number, reason: string) => send<GlSlAdjustment>('POST', `${BASE}/${id}/cancel`, { reason })

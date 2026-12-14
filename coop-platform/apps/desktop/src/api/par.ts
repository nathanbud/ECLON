import { getJson } from './http'

// ---- portfolio at risk (Reports > Loans; CDA MC 2024-07) -------------------------------------------------------------------
export interface ParLoan {
  clientId: number; name: string; typeCode: number; typeName: string; refNo: number
  outstanding: number; pastDuePrincipal: number; daysPastDue: number; pastDueSince: string | null; bucket: string
  /** the member's DOSRI tag in words; null for none */
  dosri: string | null
}
export interface ParBucket { bucket: string; label: string; loans: number; outstanding: number; share: number; rate: number | null; allowance: number | null }
export interface ParRatio { loans: number; outstanding: number; pastDueLoans: number; par1: number; par1Ratio: number; par30: number; par30Ratio: number }
export interface ParResult {
  total: ParRatio
  pastDuePrincipal: number
  buckets: ParBucket[]
  types: { typeCode: number; name: string; ratio: ParRatio }[]
  dosri: { ratio: ParRatio; over60: ParLoan[] }
  pastDue: ParLoan[]
  allowanceRequired: number
  ratesChosen: boolean
}
/** The allowance account's balance (credit, positive); all null when no account is chosen in Policies. */
export interface ParBooked { account: string | null; name: string | null; balance: number | null; difference: number | null }
export interface PortfolioAtRisk { asOf: string; branchCode: number; result: ParResult; booked: ParBooked; ranAt: string; ranBy: string }

export const getPortfolioAtRisk = (branchCode: number, asOf: string) =>
  getJson<PortfolioAtRisk>(`/api/reports/par?branchCode=${branchCode}&asOf=${encodeURIComponent(asOf)}`)

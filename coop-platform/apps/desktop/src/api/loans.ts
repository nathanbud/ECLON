import { type ChequeIn } from './deposits'
import { getJson, http, send, errorFrom } from './http'
import { saveDownload } from '../ui/download'

// ---- loans (read-only) ---------------------------------------------------------------------------------------------

export interface LoanItem {
  typeCode: number; type: string | null; refNo: number; status: number; statusName: string; amount: number; date: string | null; terms: number; termUnit: string | null; paymentMode: string | null
  interestRate: number | null; amortization: string | null; firstDue: string | null; maturity: string | null; purpose: string | null; collateral: string | null
  collateralAmount: number | null; restructured: boolean; renewals: number; outstanding: number; principalPaid: number; interestPaid: number
  pastDuePrincipal: number; daysPastDue: number; nextDueDate: string | null; nextDuePrincipal: number | null; nextDueInterest: number | null; lastPayment: string | null
  /** Insurance collected with the next instalment (loan types that charge it with each payment). */
  nextDueInsurance?: number | null
}
export interface LoanSummary { loans: LoanItem[]; totalOutstanding: number; totalPastDue: number; asOf: string }
export interface LoanScheduleRow { dueDate: string; principalDue: number; interestDue: number; principalBalance: number; state: 'PAID' | 'PARTIAL' | 'PAST_DUE' | 'UPCOMING'; principalPaid: number; insuranceDue?: number }
export interface LoanLedgerEntry { date: string; event: number; eventName: string | null; transactionCode: number; transaction: string | null; documentNo: string | null; debit: number; credit: number; principalBalance: number | null
  /** A payment made by cheque: the cheque, whether it cleared and the day it cleared when that was recorded. */
  chequeNo?: string | null; chequeCleared?: boolean | null; clearedOn?: string | null
  /** The control number of the transaction behind the row; with the year of the date and the transaction code it opens the transaction. */
  controlNo?: number | null }
export interface LoanDetail {
  loan: LoanItem; remarks: string | null; coMakers: { clientId: number | null; name: string | null; address: string | null }[]
  schedule: LoanScheduleRow[]; entries: LoanLedgerEntry[]; entriesTruncated: boolean
}

export const getLoans = (branchCode: number, clientId: number, includePaid: boolean) =>
  send<LoanSummary>('GET', `/api/members/${branchCode}/${clientId}/loans?includePaid=${includePaid}`)
export const getLoanDetail = (branchCode: number, clientId: number, typeCode: number, refNo: number) =>
  send<LoanDetail>('GET', `/api/members/${branchCode}/${clientId}/loans/${typeCode}/${refNo}`)

export interface LoanPaymentIn { clientId: number; typeCode: number; refNo: number; amount: number; explanation?: string; receiptNo?: string; confirmDuplicate?: boolean; penalty?: number; cheques?: ChequeIn[] }
export interface LoanPaymentBreakdown {
  outstanding: number; interestFrom: string; days: number; interestDue: number; payoff: number; pastDuePrincipal: number; daysPastDue: number; graceDays: number
  suggestedPenalty: number | null; penalty: number; approval: { kind: string; title: string; description: string; amount: number; status: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' } | null
  interest: number; principal: number; balanceAfter: number; problems: string[]; ready: boolean
  /** Insurance on the schedule fallen due and unpaid, and the part of this payment that pays it (after the penalty, before interest). */
  insuranceDue: number; insurance: number
}
export interface LoanPaymentReceipt {
  branchCode: number; year: number; controlNo: number; documentNo: string; date: string; clientId: number; clientName: string; loan: string
  amount: number; penalty: number; interest: number; principal: number; balanceAfter: number; cashier: string; insurance: number
}
export const checkLoanPayment = (b: LoanPaymentIn) => send<LoanPaymentBreakdown>('POST', '/api/front-office/loan-payments/check', b)
export const postLoanPayment = (b: LoanPaymentIn, key?: string) => send<LoanPaymentReceipt>('POST', '/api/front-office/loan-payments', b, key)

export interface LoanProfile {
  header: { clientNo: string; lastName: string | null; firstName: string | null; middleName: string | null; suffix: string | null; dateOpened: string | null; accountType: string | null; jointType: string; clientType: string | null; accountStatus: string | null }
  setup: {
    loanType: string | null; classification: string | null; refNo: number; principal: number; balance: number; loanDate: string | null; termGraceDays: number; terms: number; termUnit: string | null; paymentMode: string | null
    status: string; interestRate: number; basedOn: string | null; diminish: string; principalGraceDue: number; prepaidPayments: number; penaltyRate: number | null; penaltyAfterMaturity: number | null
    penaltyComputed: string | null; penaltyGraceDays: number; insurance: number | null; dueDateOption: string | null; firstInterestDue: string | null; firstPrincipalDue: string | null; maturity: string | null
    collectionType: string | null; loanClass: string | null; purpose: string | null
  }
  coMakers: { clientId: number | null; name: string | null; address: string | null }[]
  collateral: { type: string | null; amount: number | null; description: string | null } | null
  pledges: { profile: string; amount: number | null; clientPledge: number | null }[]
  remarks: string | null
  scheduleCheck: { checked: boolean; matches: boolean; note: string }
}
export const getLoanProfile = (branchCode: number, clientId: number, typeCode: number, refNo: number) =>
  getJson<LoanProfile>(`/api/members/${branchCode}/${clientId}/loans/${typeCode}/${refNo}/profile`)

export interface LoanReleaseVoucher {
  branchCode: number; year: number; controlNo: number; documentNo: string; date: string; clientId: number; explanation: string; loanAmount: number
  encodedBy: number; approvedBy: number | null; status: 'WAITING FOR APPROVAL' | 'APPROVED' | 'POSTED'; encodedByName: string | null; approvedByName: string | null; clientName: string | null
}
export interface LoanReleaseLine { seq: number; account: string; slc: number | null; slt: number | null; refNo: number | null; event: number | null; cts: number | null; amount: number; dept: number
  /** The account's title in the chart (missing from an older server). */
  title?: string | null }
export interface LoanReleaseDetail { voucher: LoanReleaseVoucher; lines: LoanReleaseLine[]; problems: string[]
  /** Why the person asking may not take the next step (they encoded or approved it, or approved its application); null when they may. */
  notYours?: string | null }
export const getLoanReleases = () => getJson<LoanReleaseVoucher[]>('/api/front-office/loan-releases/pending')
export const getLoanRelease = (year: number, ctl: number) => getJson<LoanReleaseDetail>(`/api/front-office/loan-releases/${year}/${ctl}`)
export const approveLoanRelease = (year: number, ctl: number) => send<LoanReleaseDetail>('POST', `/api/front-office/loan-releases/${year}/${ctl}/approve`)
export const postLoanRelease = (year: number, ctl: number) => send<LoanReleaseDetail>('POST', `/api/front-office/loan-releases/${year}/${ctl}/post`)

export interface LoanAppTemplate {
  typeCode: number; typeName: string; terms: number; termUnit: number; paymentMode: number; interestRate: number; hasVouchersPayable: boolean; nextRefNo: number
  /** advanceInterest: the line takes interest in advance (to Unearned interest), so the form fills it from the schedule. */
  deductions: { id: number; description: string; behavior: number; formula: string | null; needsMemberAccount: boolean; hasMemberAccount: boolean; advanceInterest?: boolean }[]
  purposes: { id: number; name: string }[]; collateralTypes: { id: number; name: string }[]
  payoffs: { typeCode: number; typeName: string | null; refNo: number; status: number; outstanding: number; interestDue: number; daysPastDue: number; nextDueDate: string | null; pastDueSince: string | null }[]
  setup: { termUnit: string | null; principalPayment: string | null; interestPayment: string | null; basedOn: string | null; diminish: string | null; penaltyRate: number | null; yearDays: number | null; collateralRequired: boolean; unsupported: string | null }
}
export interface LoanAppIn {
  typeCode: number; amount: number; terms: number | null; termUnit: number | null; purpose: number | null; loanClass: number | null; borrowerClass: number | null; collateralType: number | null
  collateralAmount: number | null; collateralDescription: string | null; remarks: string | null; coMakers: number[]; deductions: { id: number; amount: number }[]
  payoffs: { typeCode: number; refNo: number; principal: number; interest: number; penalty: number }[]
  coMakerHolds: { clientId: number; amount: number; slc: number; slt: number; refNo: number }[]
}
export interface LoanAppCreated { applicationId: number; documentNo: string; refNo: number; firstDue: string; maturity: string; totalInterest: number; totalDeductions: number; netProceeds: number; scheduleRows: number
  /** Saved by someone who may do Profiling only: someone who may do Deduction fills in the deductions before it can be verified. */
  waitingForDeductions: boolean }
export interface LoanTypeOption { code: number; name: string; terms: number | null; rate: number | null; loans: number; available: boolean }
export const getLoanTypes = (b: number, c: number) => getJson<LoanTypeOption[]>(`/api/members/${b}/${c}/loan-applications/types`)
export interface CoMakerAccount { slc: number; slt: number; refNo: number; type: string | null; balance: number; held: number; available: number; preferred: boolean }
export const getCoMakerAccounts = (b: number, c: number, comaker: number) => getJson<CoMakerAccount[]>(`/api/members/${b}/${c}/loan-applications/comaker-accounts?comaker=${comaker}`)
export const getLoanAppTemplate = (b: number, c: number, type: number) => getJson<LoanAppTemplate>(`/api/members/${b}/${c}/loan-applications/template?type=${type}`)
/** The schedule of what is on the form, in figures. */
export interface LoanFormSchedule { totalInterest: number; totalToPay: number; firstPayment: number; payments: number; firstDue: string; maturity: string }
/** Works out the schedule of what is on the form (nothing saved), for its summary and an advance-interest deduction line. */
export const getFormInterest = (b: number, c: number, body: LoanAppIn) => send<LoanFormSchedule>('POST', `/api/members/${b}/${c}/loan-applications/interest`, body)
/** The total interest of a saved application's schedule. */
export const getSavedInterest = (b: number, c: number, applicationId: number) => getJson<{ totalInterest: number }>(`/api/members/${b}/${c}/loan-applications/${applicationId}/interest`)
/** The Deduction step of an application saved without it. */
export const saveLoanDeductions = (b: number, c: number, applicationId: number, body: { deductions: { id: number; amount: number }[]; payoffs: { typeCode: number; refNo: number; principal: number; interest: number; penalty: number }[] }) =>
  send<{ applicationId: number; totalDeductions: number; netProceeds: number }>('POST', `/api/members/${b}/${c}/loan-applications/${applicationId}/deductions`, body)
export const createLoanApplication = (b: number, c: number, body: LoanAppIn) => send<LoanAppCreated>('POST', `/api/members/${b}/${c}/loan-applications`, body)

/**
 * The amortization schedule of the application on the form as a PDF (laid out like the old system's printout, with a page for the member to sign).
 * Nothing is saved; the server logs the print. refNo: the loan number once the application is saved, so it is printed on it.
 */
export async function getAmortizationPdf(b: number, c: number, body: LoanAppIn, refNo?: number): Promise<Blob> {
  const res = await http(`/api/members/${b}/${c}/loan-applications/amortization/pdf${refNo ? `?refNo=${refNo}` : ''}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(await errorFrom(res))
  return res.blob()
}

/**
 * The Disclosure Statement on Loan/Credit Transaction of a saved application (Truth in Lending Act; CDA MC 2012-05): loan amount, finance charges, net
 * proceeds, finance charge as a % of the loan and the true effective rate, for the member to sign before release. Refused until the deductions are saved.
 */
export async function getDisclosurePdf(applicationId: number): Promise<Blob> {
  const res = await http(`/api/loan-applications/${applicationId}/disclosure/pdf`)
  if (!res.ok) throw new Error(await errorFrom(res))
  return res.blob()
}

/** Find loan applications (Loan Module, Ctrl+F); every filter may be empty; name: every word in the member's last, first or middle name. Status: new, verified, approved, released, disapproved or cancelled. */
export interface LoanSearch { status: string; number: string; name: string; from: string; to: string }
export function searchLoanApplications(s: LoanSearch) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(s)) if (v) q.set(k, v)
  return getJson<{ items: LoanApplicationItem[]; more: boolean }>(`/api/loan-applications/search?${q}`)
}

/** One voucher that touched a loan, with its general-ledger lines (debit or credit on each); posted is false for a release voucher still waiting in Front Office. */
export interface LoanGlTransaction { date: string; code: number; codeName: string; controlNo: number; documentNo: string; explanation: string; posted: boolean
  lines: { account: string; title: string; debit: number | null; credit: number | null }[] }
export const getLoanGlTransactions = (applicationId: number) =>
  getJson<{ transactions: LoanGlTransaction[]; more: boolean }>(`/api/loan-applications/${applicationId}/gl-transactions`)

/** The release voucher as the printed Cash Voucher (letterhead, lines, disbursed amount in words, signatures), for signing at release. */
export async function getLoanReleaseVoucherPdf(year: number, controlNo: number): Promise<Blob> {
  const res = await http(`/api/front-office/loan-releases/${year}/${controlNo}/pdf`)
  if (!res.ok) throw new Error(await errorFrom(res))
  return res.blob()
}

export interface LoanApplicationItem { id: number; documentNo: string; clientId: number; clientName: string | null; typeCode: number; typeName: string | null; refNo: number; amount: number; terms: number; status: number; statusName: string; encodedByName: string | null; date: string; voucherYear: number | null; voucherControlNo: number | null; branchCode: number; waitingForDeductions: boolean
  /** Approved applications only (missing from an older server): the day approved, where the release voucher stands, and the day it was released. */
  approvedOn?: string | null; releaseStatus?: 'WAITING FOR APPROVAL' | 'APPROVED' | 'POSTED' | null; releasedOn?: string | null
  /** Who approved it and the department it was encoded under (missing from an older server). */
  approvedByName?: string | null; department?: string | null }
export interface CoMakerHoldSaved { clientId: number; name: string | null; amount: number; slc: number; slt: number; refNo: number; accountType: string | null; placed: boolean; released?: boolean }
/** One step done on an application or its release voucher (audit log): what, who, when. */
export interface LoanAppStep { step: string; by: string | null; at: string | null }
export interface LoanApplicationDetail { item: LoanApplicationItem; lines: { account: string | null; title?: string | null; description: string; amount: number }[]; totalDeductions: number; netProceeds: number; problems: string[]; coMakerHolds: CoMakerHoldSaved[]
  /** The borrower is tagged a director or officer: approving takes the board resolution (CDA MC 2024-07). */
  boardApproval: boolean; dosri: string | null
  /** The credit investigation and counselling recorded, newest first; reviewsAvailable is false where the database lacks them. */
  reviews: LoanReview[]; reviewsAvailable: boolean
  /** The mortgage inscription and insurance recorded, newest first; lienNeeded when the collateral is real estate or a chattel. */
  securities: LoanSecurity[]; lienNeeded: boolean; securitiesAvailable: boolean
  /** Who did each step, oldest first (missing from an older server). */
  history?: LoanAppStep[] }
/** canAdd is 1 · Profiling, canDeduct 2 · Deduction, canRelease 5 · Loan Release (New on the Cash Voucher; missing from an older server). */
export interface LoanAppPermissions { canAdd: boolean; canVerify: boolean; canApprove: boolean; canDeduct: boolean; canRelease?: boolean }
/** The signed-in person's loan application flags from the old system (Settings > Users). */
export const getLoanAppPermissions = () => getJson<LoanAppPermissions>('/api/loan-applications/permissions')
export const getLoanApplications = () => getJson<LoanApplicationItem[]>('/api/loan-applications/pending')
export type LoanReviewKind = 'CREDIT_INVESTIGATION' | 'COUNSELLING'
export interface LoanReview {
  id: number; kind: LoanReviewKind; doneOn: string; doneBy: string; recommendation: 'APPROVE' | 'APPROVE_LOWER' | 'DECLINE' | null; recommendedAmount: number | null
  findings: string; recordedBy: string; recordedAt: string
}
export const recordLoanReview = (id: number, v: { kind: LoanReviewKind; doneOn: string; doneBy: string; recommendation: string | null; recommendedAmount: number | null; findings: string }) =>
  send<LoanReview>('POST', `/api/loan-applications/${id}/reviews`, v)
export type LoanSecurityKind = 'LIEN' | 'INSURANCE'
export interface LoanSecurity {
  id: number; kind: LoanSecurityKind; provider: string; reference: string; doneOn: string; validUntil: string | null; amount: number | null; note: string | null
  recordedBy: string; recordedAt: string
}
export const recordLoanSecurity = (id: number, v: { kind: LoanSecurityKind; provider: string; reference: string; doneOn: string; validUntil: string | null; amount: number | null; note: string | null }) =>
  send<LoanSecurity>('POST', `/api/loan-applications/${id}/securities`, v)
export const getLoanApplication = (id: number) => getJson<LoanApplicationDetail>(`/api/loan-applications/${id}`)
/** A place a loan's net proceeds can go: the member's vouchers payable (savingsType null) or one of their active savings accounts. */
export interface NetProceedsDestination { key: string; label: string; savingsType: number | null; savingsRef: number | null }
/** Where an application's net proceeds go now (a key of options), the places offered, and whether it can still change (only before approval). */
export interface NetProceedsTo { current: string; options: NetProceedsDestination[]; changeable: boolean }
export const getNetProceedsTo = (id: number) => getJson<NetProceedsTo>(`/api/loan-applications/${id}/net-proceeds`)
export const setNetProceedsTo = (id: number, d: { savingsType: number | null; savingsRef: number | null }) => send<NetProceedsTo>('PUT', `/api/loan-applications/${id}/net-proceeds`, d)
export const verifyLoanApplication = (id: number) => send<LoanApplicationItem>('POST', `/api/loan-applications/${id}/verify`)
export const approveLoanApplication = (id: number, boardResolution?: string) =>
  send<{ applicationId: number; year: number; voucherControlNo: number; voucherDocumentNo: string }>('POST', `/api/loan-applications/${id}/approve`, { boardResolution: boardResolution ?? null })

/** steps: the steps this person may take alone (LoansAloneCard's ALONE_STEPS). */
export interface SingleHandGrant { username: string; reason: string; grantedBy: string; grantedAt: string; steps: string[] }
export const listSingleHand = () => getJson<SingleHandGrant[]>('/api/admin/single-hand-loans')
/** Sets the steps the person may take alone (empty: none); a reason is needed when a step is added. */
export const grantSingleHand = (username: string, reason: string | null, steps: string[]) => send<SingleHandGrant>('PUT', `/api/admin/single-hand-loans/${encodeURIComponent(username)}`, { reason, steps })
export const revokeSingleHand = (username: string) => send<void>('DELETE', `/api/admin/single-hand-loans/${encodeURIComponent(username)}`)
export const cancelLoanApplication = (id: number, reason: string) => send<LoanApplicationItem>('POST', `/api/loan-applications/${id}/cancel`, { reason })
export const disapproveLoanApplication = (id: number, reason: string) => send<LoanApplicationItem>('POST', `/api/loan-applications/${id}/disapprove`, { reason })

// ---- loan setup (administrators) ----------------------------------------------------------------------------------

export interface LoanSetupType {
  code: number; name: string; fullName: string | null; terms: number | null; termUnit: number | null; principalMode: number | null; interestMode: number | null
  amortization: number | null; interestRate: number | null; penaltyRate: number | null; serviceFeeRate: number | null; minCoMakers: number | null
  requireCollateral: boolean; priority: number | null; yearDays: number | null; disabled: boolean; loans: number; applications: number; unavailable: string | null
  /** 1 = interest on 30 days a month, 2 = on the real days (matters for annuity). */
  dayCount: number | null
  /** The ledger links it cannot post without that it lacks (Principal · Current, Interest paid, Service fee, Penalty); empty when all are set. */
  missingLinks: string[]
  /** Whether its deductions have the net proceeds line every type ends with. */
  netProceeds: boolean
}
export type LoanSetupForm = Omit<LoanSetupType, 'code' | 'loans' | 'applications' | 'unavailable'> & { reason: string }
export interface SetupOption { id: number; name: string }
export interface LoanSetupLists { termUnits: SetupOption[]; paymentModes: SetupOption[]; amortizations: SetupOption[]; loanClasses: SetupOption[] }
/** kind: a collateral type's kind, which decides the loan limits (null for a purpose). */
export type CollateralKind = 'NONE' | 'REAL_ESTATE' | 'CHATTEL' | 'DEPOSIT' | 'SALARY' | 'OTHER'
export interface SetupNamed { id: number; name: string; loanClass: number | null; uses: number; kind: CollateralKind | null }

const SETUP = '/api/admin/loan-setup'
export const getLoanSetupTypes = () => getJson<LoanSetupType[]>(`${SETUP}/types`)
export const getLoanSetupLists = () => getJson<LoanSetupLists>(`${SETUP}/lists`)
/**
 * One link of Set up accounts: LINKED (already set), SHARE (will use the account most types share), CREATE (will make `account` named `accountName` under
 * `heading`), CHOOSE (no other type to learn from: choose the heading).
 */
export interface LoanTypePlanRow {
  key: string; event: number; status: number; label: string; action: 'LINKED' | 'SHARE' | 'CREATE' | 'CHOOSE'
  account: string | null; accountName: string | null; heading: string | null; headingName: string | null
}
export const getLoanTypeAccountPlan = (code: number) => getJson<LoanTypePlanRow[]>(`${SETUP}/types/${code}/account-plan`)
export const applyLoanTypeAccountPlan = (code: number, body: { headings: Record<string, string>; reason: string }) => send<WiredAccount[]>('POST', `${SETUP}/types/${code}/account-plan`, body)
/** Adds the net proceeds line to a loan type that has none (credited to the vouchers payable type chosen in Product roles). */
export const addNetProceedsLine = (code: number) => send<LoanSetupType>('POST', `${SETUP}/types/${code}/net-proceeds`)
/** A new loan type: a copy of `copyFrom` (its settings, ledger accounts and deductions) with the form on top, or from the form alone when null. */
export const createLoanType = (copyFrom: number | null, f: LoanSetupForm) => send<LoanSetupType>('POST', copyFrom == null ? `${SETUP}/types` : `${SETUP}/types?copyFrom=${copyFrom}`, f)
export interface WiredAccount { event: number; what: string; status: number | null; statusName: string | null; account: string; accountName: string | null; accountActive: boolean; remarks: string | null; removable: boolean
  /** other loan types posting to the same account */
  sharedWith?: number
  /** the type this one was copied from, when it is the only other type posting here: the copy brought its own account, to check */
  copiedFromAlone?: string | null }
export const getLoanTypeAccounts = (code: number) => getJson<WiredAccount[]>(`${SETUP}/types/${code}/accounts`)
export interface LinkIn { event: number; status: number | null; account: string; reason: string }
export const addLoanTypeLink = (code: number, body: LinkIn) => send<WiredAccount[]>('POST', `${SETUP}/types/${code}/accounts`, body)
export const changeLoanTypeLink = (code: number, body: LinkIn) => send<WiredAccount[]>('PUT', `${SETUP}/types/${code}/accounts`, body)
export const removeLoanTypeLink = (code: number, event: number, status: number | null, reason: string) =>
  send<WiredAccount[]>('DELETE', `${SETUP}/types/${code}/accounts?event=${event}${status != null ? `&status=${status}` : ''}&reason=${encodeURIComponent(reason)}`)
export const updateLoanType = (code: number, f: LoanSetupForm) => send<LoanSetupType>('PUT', `${SETUP}/types/${code}`, f)
export const getSetupPurposes = () => getJson<SetupNamed[]>(`${SETUP}/purposes`)
export const getSetupCollateral = () => getJson<SetupNamed[]>(`${SETUP}/collateral-types`)
export const saveSetupNamed = (kind: 'purposes' | 'collateral-types', id: number | null, v: { name: string; loanClass: number | null; reason: string; kind?: CollateralKind | null }) =>
  send<SetupNamed>(id == null ? 'POST' : 'PUT', id == null ? `${SETUP}/${kind}` : `${SETUP}/${kind}/${id}`, v)
export const deleteSetupNamed = (kind: 'purposes' | 'collateral-types', id: number, reason: string) =>
  send<void>('DELETE', `${SETUP}/${kind}/${id}?reason=${encodeURIComponent(reason)}`)

// ---- co-maker holds: the note on a member's accounts, and the setup of which deposits can be held ------------------------------------------

export interface CoMakerPlaced { amount: number; slc: number; slt: number; refNo: number; accountType: string | null; borrower: string; reference: string | null; since: string | null }
export interface CoMakerPending { amount: number; slc: number; slt: number; refNo: number; accountType: string | null; borrower: string | null; applicationId: number }
export interface CoMakerNotice { placed: CoMakerPlaced[]; pending: CoMakerPending[]; totalHeld: number; totalPending: number }
export const getCoMakerNotice = (b: number, c: number) => getJson<CoMakerNotice>(`/api/members/${b}/${c}/comaker-holds`)

/** One co-maker hold and where its release stands; HELD: the loan is not paid yet, READY: it is, so the release can be asked for. */
export interface HoldRelease {
  id: number; clientId: number; name: string | null; amount: number; accountType: string | null; refNo: number; borrowerId: number; borrower: string | null; loanType: string | null; loanRefNo: number
  outstanding: number; state: 'HELD' | 'WRITTEN_OFF' | 'READY' | 'PENDING' | 'RELEASED'; requestId: number | null; reason: string | null; requestedBy: string | null; requestedAt: string | null
  decidedBy: string | null; decidedAt: string | null; rejectedWhy: string | null; mine: boolean
}
export interface HoldReleases { setUp: boolean; canApprove: boolean; rows: HoldRelease[]; more: boolean }
export const getHoldReleases = (released: boolean, q: string) => getJson<HoldReleases>(`/api/loan-hold-releases?released=${released}&q=${encodeURIComponent(q)}`)
export const askHoldRelease = (id: number, reason: string) => send<HoldRelease>('POST', `/api/loan-hold-releases/${id}/request`, { reason })
export const approveHoldRelease = (requestId: number) => send<HoldRelease>('POST', `/api/loan-hold-releases/requests/${requestId}/approve`)
export const rejectHoldRelease = (requestId: number, reason: string) => send<HoldRelease>('POST', `/api/loan-hold-releases/requests/${requestId}/reject`, { reason })
export const withdrawHoldRelease = (requestId: number, reason: string) => send<HoldRelease>('POST', `/api/loan-hold-releases/requests/${requestId}/withdraw`, { reason })

export interface HoldSetupRow { slc: number; slt: number; group: string; name: string; holdable: boolean; isDefault: boolean; holds: number }
export const getHoldSetup = () => getJson<HoldSetupRow[]>('/api/admin/hold-setup')
export const setHoldable = (slc: number, slt: number, holdable: boolean, reason: string) => send<HoldSetupRow>('PUT', `/api/admin/hold-setup/${slc}/${slt}`, { holdable, reason })
export const setHoldDefault = (slc: number, slt: number, reason: string) => send<HoldSetupRow>('PUT', '/api/admin/hold-setup/default', { slc, slt, reason })

// ---- amortization reference and preview (administrators) ------------------------------------------------------------

export interface AmortKind { id: number; name: string; supported: boolean; formula: string; types: string[]; loans: number }
export interface AmortTry { kind: number; amount: number; termMonths: number; paymentMode: number; ratePercent: number; release: string | null; dayCount: number | null }
export interface AmortRow { dueDate: string; principalDue: number; interestDue: number; principalBalance: number }
export interface AmortPreview { rows: AmortRow[]; payments: number; payment: number; totalInterest: number; totalPaid: number; maturity: string }

export const getAmortKinds = () => getJson<AmortKind[]>('/api/admin/loan-setup/amortization')
export const previewAmortization = (t: AmortTry) => send<AmortPreview>('POST', '/api/admin/loan-setup/amortization/preview', t)

// ---- penalty waivers -------------------------------------------------------------------------------------------------
export interface PenaltyWaived {
  at: string; receipt: string; cashier: string; clientId: number; client: string; typeCode: number; refNo: number
  paid: number; suggested: number; charged: number; waived: number; allowedBy: string | null
}
export interface PenaltyWaiverReport { from: string; to: string; rows: PenaltyWaived[]; total: number }
export interface PenaltyWaiverReq { clientId: number; typeCode: number; refNo: number; amount: number; expenseAccount: string; reason: string }
export interface PenaltyWaiverCheck { description: string; suggestedPenalty: number | null; approval: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED'; problems: string[]; ready: boolean }
export interface PenaltyWaiverPending { id: number; description: string; amount: number; requested_at: string; requested_by: string }
export const getPenaltyWaiverReport = (from: string, to: string) => getJson<PenaltyWaiverReport>(`/api/loan-penalty-waivers/report?from=${from}&to=${to}`)
export const getWaiverExpenseAccounts = () => getJson<{ code: string; name: string }[]>('/api/loan-penalty-waivers/expense-accounts')
export const checkPenaltyWaiver = (b: PenaltyWaiverReq) => send<PenaltyWaiverCheck>('POST', '/api/loan-penalty-waivers/check', b)
export const askPenaltyWaiver = (b: PenaltyWaiverReq) => send<{ status: string }>('POST', '/api/loan-penalty-waivers/ask', b)
export const postPenaltyWaiver = (b: PenaltyWaiverReq) => send<{ year: number; controlNo: number; documentNo: string; amount: number }>('POST', '/api/loan-penalty-waivers/post', b)
export const getPenaltyWaiversPending = () => getJson<PenaltyWaiverPending[]>('/api/loan-penalty-waivers/pending')
export const decidePenaltyWaiver = (id: number, approve: boolean, note: string) => send<{ status: string }>('POST', `/api/loan-penalty-waivers/${id}/decide`, { approve, note })

/**
 * Fetches the loan's Interest and Penalty Computation Worksheet as of a date (a PDF or an Excel file) with the sign-in and hands it to the browser as a download.
 * The server writes each download to the audit log and the export log. Resolves to the file name.
 */
export async function downloadLoanWorksheet(branchCode: number, clientId: number, typeCode: number, refNo: number, asOf: string, kind: 'pdf' | 'xlsx'): Promise<string> {
  const name = `loan-worksheet-12${String(typeCode).padStart(2, '0')}-${String(refNo).padStart(8, '0')}-${asOf}.${kind}`
  await saveDownload(name, () => http(`/api/members/${branchCode}/${clientId}/loans/${typeCode}/${refNo}/worksheet/${kind}?asOf=${encodeURIComponent(asOf)}`))
  return name
}

// ---- loan type deductions: the lines an application of the type starts with (administrators) -------------------------

export type LoanDeductionKind = 'MEMBER_ACCOUNT' | 'LOAN_CHARGE' | 'CHART_ACCOUNT'
export interface LoanDeduction {
  id: number; description: string; order: number; kind: LoanDeductionKind | 'NET_PROCEEDS' | 'OTHER'; classId: number | null; typeCode: number | null; event: number | null
  account: string | null; target: string; formula: string | null; hidePrinting: boolean; editableTarget: boolean; removable: boolean
}
export interface LoanDeductionForm {
  description: string; order: number; kind: LoanDeductionKind | null; classId: number | null; typeCode: number | null; event: number | null; account: string | null
  hidePrinting: boolean; reason: string
}
export interface LoanDeductionOptions { memberTypes: { classId: number; typeCode: number; name: string }[]; charges: { event: number; name: string }[] }
const deductionsOf = (code: number) => `${SETUP}/types/${code}/deductions`
export const getLoanDeductions = (code: number) => getJson<LoanDeduction[]>(deductionsOf(code))
export const getLoanDeductionOptions = (code: number) => getJson<LoanDeductionOptions>(`${deductionsOf(code)}/options`)
export const addLoanDeduction = (code: number, f: LoanDeductionForm) => send<LoanDeduction[]>('POST', deductionsOf(code), f)
export const changeLoanDeduction = (code: number, id: number, f: LoanDeductionForm) => send<LoanDeduction[]>('PUT', `${deductionsOf(code)}/${id}`, f)
export const removeLoanDeduction = (code: number, id: number, reason: string) => send<LoanDeduction[]>('DELETE', `${deductionsOf(code)}/${id}?reason=${encodeURIComponent(reason)}`)

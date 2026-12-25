import { getJson, http, send } from './http'
import { saveDownload } from './download'

// ---- people -------------------------------------------------------------------------------------------------------------
export type Role = 'ADMIN' | 'CIC_OFFICER'
export const ROLE_WORDS: Record<Role, string> = { ADMIN: 'Administrator', CIC_OFFICER: 'CIC officer' }
export interface Me { username: string; fullName: string; role: Role; admin: boolean; mustChangePassword: boolean }
export interface User { username: string; full_name: string; role: Role; enabled: boolean; must_change_password: boolean; created_by: string; created_at: string; password_changed_at: string | null }

export const getSetup = () => getJson<{ needed: boolean; codeNeeded: boolean }>('/api/setup')
export const doSetup = (b: { username: string; fullName: string; password: string; setupCode: string }) => send<{ username: string }>('POST', '/api/setup', b)
export const getMe = () => getJson<Me>('/api/me')
export const changeOwnPassword = (current: string, next: string) => send<Me>('POST', '/api/me/password', { current, next })
export const listUsers = () => getJson<User[]>('/api/users')
export const createUser = (b: { username: string; fullName: string; role: Role; temporaryPassword: string }) => send<User[]>('POST', '/api/users', b)
export const setUserEnabled = (u: string, enabled: boolean, reason: string) => send<User[]>('POST', `/api/users/${encodeURIComponent(u)}/enabled`, { enabled, reason })
export const resetUserPassword = (u: string, temporaryPassword: string, reason: string) => send<User[]>('POST', `/api/users/${encodeURIComponent(u)}/password`, { temporaryPassword, reason })
export const setUserRole = (u: string, role: Role, reason: string) => send<User[]>('POST', `/api/users/${encodeURIComponent(u)}/role`, { role, reason })

// ---- settings and the CIC key -------------------------------------------------------------------------------------------
export interface CicSettings { providerCode: string | null; mappingConfirmed: boolean; mappingVersion: string; unverified: string[]; providerSetBy: string | null; providerSetAt: string | null }
export const getSettings = () => getJson<CicSettings>('/api/settings')
export const setProviderCode = (value: string, reason: string) => send<CicSettings>('PUT', '/api/settings/provider-code', { value, reason })
export const setMappingConfirmed = (on: boolean, reason: string) => send<CicSettings>('PUT', '/api/settings/mapping-confirmed', { on, reason })

export interface CicKey { setUp: boolean; ready: boolean; fingerprint?: string; userIds?: string; created?: string | null; expires?: string | null; expired?: boolean; addedBy?: string; addedAt?: string }
export const getCicKey = () => getJson<CicKey>('/api/cic/key')
export const setCicKey = (armored: string) => send<CicKey>('PUT', '/api/cic/key', { armored })

// ---- imports ------------------------------------------------------------------------------------------------------------
export interface DataImport {
  id: number; ref: string; cut_off_date: string; file_name: string; borrowers: number; loans: number; open_loans: number; paid_off: number; note: string | null
  imported_by: string; imported_at: string; batches: number
}
export interface ImportOutcome { imported: boolean; message?: string; import?: DataImport; errors: string[]; errorCount: number; warnings: string[] }
export const listImports = () => getJson<DataImport[]>('/api/imports')
export const listImportRows = (id: number, what: 'borrowers' | 'loans', page: number) =>
  getJson<{ total: number; items: Record<string, unknown>[] }>(`/api/imports/${id}/${what}?page=${page}&size=25`)
export async function uploadImport(cutOffDate: string, files: { workbook?: File; borrowers?: File; loans?: File }, note: string): Promise<ImportOutcome> {
  const f = new FormData()
  f.append('cutOffDate', cutOffDate)
  if (note.trim()) f.append('note', note.trim())
  if (files.workbook) f.append('workbook', files.workbook)
  if (files.borrowers) f.append('borrowers', files.borrowers)
  if (files.loans) f.append('loans', files.loans)
  return (await http('/api/imports', { method: 'POST', body: f })).json() as Promise<ImportOutcome>
}
export const removeImport = (id: number, reason: string) => send<{ removed: string }>('DELETE', `/api/imports/${id}`, { reason })
export const downloadTemplate = () => saveDownload(() => http('/api/imports/template'), 'CIC_import_template.xlsx')

// ---- members: read only, from an import ------------------------------------------------------------------------------
export interface ImportRef { id: number; ref: string; cut_off_date: string; borrowers: number; loans: number }
export interface MemberRow {
  branch: number; member_no: number; last_name: string | null; first_name: string | null; middle_name: string | null; suffix: string | null; birth_date: string | null; tin: string | null
  loans: number; open_loans: number; balance: number; past_due: number; days_past_due: number
}
export type MemberShow = 'all' | 'open' | 'pastdue'
export const listMembers = (importId: number | null, q: string, show: MemberShow, page: number) =>
  getJson<{ import: ImportRef | null; total: number; items: MemberRow[] }>(
    `/api/members?${new URLSearchParams({ ...(importId ? { importId: String(importId) } : {}), q, show, page: String(page), size: '50' })}`)
export interface MemberLoan {
  loan_type: number; loan_type_name: string | null; reference_no: number; contract_no: string; cic_contract_type: number | null; amount: number; balance: number
  released_on: string; matures_on: string | null; payment_mode: number; status: number | null; last_payment_on: string | null; last_payment_amount: number | null
  paid_off_on: string | null; instalments: number | null; instalment_amount: number | null; next_due_on: string | null; next_due_amount: number | null
  overdue_instalments: number | null; past_due_principal: number | null; days_past_due: number | null; unpaid_charges: number | null
  last_sent: { ref: string; cut_off_date: string; status: 'VALID' | 'WARNING' | 'ERROR'; excluded: number; batch_status: CicStatus } | null
  history: LoanSent[]
}
/** What the CIC was told about a loan in one submitted batch (the loan history). */
export interface LoanSent {
  contract_no: string; cut_off_date: string; ref: string; balance: number; past_due_principal: number | null; unpaid_charges: number | null; days_past_due: number | null; status: number | null
  paid_off_on: string | null; standing: 'OPEN' | 'CLOSED'; loan_type: number; loan_type_name: string | null; reference_no: number; amount: number
}
export interface MemberBatch {
  id: number; ref: string; cut_off_date: string; status: CicStatus; submitted_at: string | null
  subject_status: 'VALID' | 'WARNING' | 'ERROR' | null; contracts: number; errors: number; warnings: number; excluded: boolean
}
export interface MemberDetail {
  import: ImportRef; subject_key: string; member: Record<string, string | number | null>; loans: MemberLoan[]; batches: MemberBatch[]
  /** loans the CIC was last told are open that this import does not have */
  missing: (LoanSent & { history: LoanSent[] })[]
}
export const getMember = (importId: number | null, branch: number, memberNo: number) =>
  getJson<MemberDetail>(`/api/members/${branch}/${memberNo}${importId ? `?importId=${importId}` : ''}`)

// ---- batches ------------------------------------------------------------------------------------------------------------
export type CicStatus = 'DRAFT' | 'GENERATED' | 'VALIDATED' | 'APPROVED' | 'SUBMITTED'
export const CIC_WORDS: Record<string, string> = {
  DRAFT: 'Draft', GENERATED: 'Records made', VALIDATED: 'Checked', APPROVED: 'Final', SUBMITTED: 'Generate File',
  ERROR: 'Error', WARNING: 'Warning', VALID: 'Valid',
}
export interface CicBatch {
  id: number; ref: string; submission_type: number; cut_off_date: string; provider_code: string; version: string; remarks: string | null; status: CicStatus
  created_by: string; created_at: string; subjects: number; installment_contracts: number; other_contracts: number; errors: number; warnings: number; excluded: number
  approved_by: string | null; approved_at: string | null; submitted_by: string | null; submitted_at: string | null; corrects_batch_id: number | null
  validated_at?: string | null; generated_at?: string | null
  logs?: Record<'MEMBERS' | 'LOANS' | 'FILES', string[]>; importRef?: string | null
  /** the records in the file by kind, as the CIC's transmittal asks them */
  inFile?: Record<'ID' | 'CI' | 'CN', number>
  mappingVersion?: string; mappingConfirmed?: boolean; unverified?: string[]
}
export interface CicRecord { id: number; record_type: 'ID' | 'CI' | 'CN'; seq: number; subject_key: string; contract_no: string | null; status: 'VALID' | 'WARNING' | 'ERROR'; excluded: number }
export interface CicFinding {
  severity: 'WARNING' | 'ERROR'; field: string; message: string; record_id: number | null; record_type: string | null; subject_key: string | null; contract_no: string | null
  /** the member the record is about, from the batch's import */
  branch: number | null; member_no: number | null; member_name: string | null
}

export const listSubmissionTypes = () => getJson<string[]>('/api/cic/submission-types')
export const listBatches = () => getJson<CicBatch[]>('/api/cic/batches')
export const getBatch = (id: number) => getJson<CicBatch>(`/api/cic/batches/${id}`)
export const createBatch = (b: { submissionType: string; cutOffDate: string; version: string; remarks: string }) => send<CicBatch>('POST', '/api/cic/batches', b)
export const generateBatch = (id: number, sample: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/generate?sample=${sample}`, {})
export const validateBatch = (id: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/validate`, {})
export const approveBatch = (id: number, excludeErrors: boolean, note: string) => send<CicBatch>('POST', `/api/cic/batches/${id}/approve`, { excludeErrors, note })
export const submitBatch = (id: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/submit`, {})
export const removeBatch = (id: number, reason: string) => send<{ removed: string }>('DELETE', `/api/cic/batches/${id}`, { reason })
export const correctionBatch = (id: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/correction`, {})
export const listRecords = (id: number, type: string, status: string, page: number) =>
  getJson<{ total: number; items: CicRecord[] }>(`/api/cic/batches/${id}/records?type=${type}&status=${status}&page=${page}&size=25`)
export const listFindings = (id: number) => getJson<CicFinding[]>(`/api/cic/batches/${id}/findings`)
/** The batch's file: the zip (PREVIEW_ before it is final) or, once final, the zip encrypted to the CIC's key (.zip.gpg). Resolves to where it was saved. */
/** The batch's data as Excel, to read and check (never sent to the CIC). */
export const downloadBatchExcel = (id: number) => saveDownload(() => http(`/api/cic/batches/${id}/excel`), `cic-${id}.xlsx`)
export const downloadBatchFile = (id: number, encrypted = false) =>
  saveDownload(() => http(`/api/cic/batches/${id}/file${encrypted ? '?encrypted=true' : ''}`), encrypted ? `cic-${id}.zip.gpg` : `cic-${id}.zip`)

// ---- audit --------------------------------------------------------------------------------------------------------------
export interface AuditRow { id: number; at: string; username: string; action: string; entity: string; entity_ref: string | null; old_value: string | null; new_value: string | null; reason: string | null; ip: string | null }
export const listAudit = (q: string, page: number) => getJson<{ total: number; items: AuditRow[] }>(`/api/audit?q=${encodeURIComponent(q)}&page=${page}&size=50`)

// ---- backups (administrators) --------------------------------------------------------------------------------------------
export interface Backup { name: string; at: string; size: number }
export const getBackups = () => getJson<{ setUp: boolean; late: boolean; items: Backup[] }>('/api/backups')
export const downloadBackup = (name: string) => saveDownload(() => http(`/api/backups/${name}/file`), name)

// ---- the loan ledger: members and loans kept month to month --------------------------------------------------------------
export interface LedgerStatus {
  started: boolean; importRef?: string; startCutOff?: string; startedBy?: string; members?: number; loans?: number; withoutSchedule?: number; closedThrough: string | null
}
export const getLedger = () => getJson<LedgerStatus>('/api/ledger')
export const startLedger = (importId: number) => send<LedgerStatus>('POST', '/api/ledger/start', { importId })

export const MEMBER_FIELDS = ['last_name', 'first_name', 'middle_name', 'suffix', 'gender', 'civil_status', 'birth_date', 'tin', 'sss', 'gsis', 'philhealth', 'pagibig', 'mobile',
  'street', 'barangay', 'city', 'province', 'prov_street', 'prov_barangay', 'prov_city', 'prov_province', 'employer', 'spouse_first_name', 'spouse_last_name', 'spouse_middle_name',
  'beneficiaries'] as const
export type MemberField = typeof MEMBER_FIELDS[number]
export interface LedgerMemberRow {
  branch: number; member_no: number; last_name: string | null; first_name: string | null; middle_name: string | null; suffix: string | null; birth_date: string | null
  tin: string | null; mobile: string | null; loans: number
}
export type LedgerMember = Record<MemberField, string | number | null> & {
  branch: number; member_no: number; changed_by: string | null; changed_at: string | null
  loans: { id: number; contract_no: string; loan_type: number; loan_type_name: string | null; reference_no: number; amount: number; released_on: string; balance: number }[]
}
export const listLedgerMembers = (q: string, page: number) =>
  getJson<{ total: number; items: LedgerMemberRow[] }>(`/api/ledger/members?${new URLSearchParams({ q, page: String(page) })}`)
export const getLedgerMember = (branch: number, memberNo: number) => getJson<LedgerMember>(`/api/ledger/members/${branch}/${memberNo}`)
export const addLedgerMember = (branch: number, memberNo: number, fields: Record<string, string>) =>
  send<LedgerMember>('POST', '/api/ledger/members', { branch, memberNo, fields })
export const changeLedgerMember = (branch: number, memberNo: number, fields: Record<string, string>, reason: string) =>
  send<LedgerMember>('PUT', `/api/ledger/members/${branch}/${memberNo}`, { fields, reason })

export interface LedgerLoanRow {
  id: number; contract_no: string; branch: number; member_no: number; loan_type: number; loan_type_name: string | null; reference_no: number; amount: number
  released_on: string; last_name: string | null; first_name: string | null; balance: number; has_schedule: boolean; status: number | null
}
export interface Instalment { seq: number; dueOn: string; principal: number; interest: number }
export interface LedgerFigures {
  instalments: number; instalment: number; firstDue: string; nextDue: string | null; nextAmount: number | null; unpaid: number; overdue: number; pastDue: number; daysPastDue: number
  /** interest and fees charged and not paid */
  unpaidCharges: number
}
export interface LedgerEntry {
  id: number; entry_on: string; kind: 'RELEASE' | 'OPENING' | 'PAYMENT' | 'FEE' | 'REVERSAL'; principal: number; interest: number; fee: number; receipt_no: string | null; reverses_id: number | null
  note: string | null; batch_ref: string | null; created_by: string; created_at: string; reversed_by: number | null
}
export interface LedgerLoan {
  id: number; contract_no: string; branch: number; member_no: number; member_name: string; loan_type: number; loan_type_name: string | null; reference_no: number
  cic_contract_type: number | null; amount: number; released_on: string; matures_on: string | null; payment_mode: number; as_of: string; balance: number; status: number | null
  paid_off_on: string | null; last_payment_on: string | null; last_payment_amount: number | null; figures: LedgerFigures | null; schedule: Instalment[]; entries: LedgerEntry[]
  statuses: { status_on: string; status: number | null; reason: string; created_by: string; created_at: string }[]; closed_through: string | null
}
export type LoanShow = 'open' | 'all' | 'noschedule'
export const listLedgerLoans = (q: string, show: LoanShow, page: number) =>
  getJson<{ total: number; items: LedgerLoanRow[] }>(`/api/ledger/loans?${new URLSearchParams({ q, show, page: String(page) })}`)
export const getLedgerLoan = (id: number, asOf?: string) => getJson<LedgerLoan>(`/api/ledger/loans/${id}${asOf ? `?asOf=${asOf}` : ''}`)
export interface InstalmentIn { seq: number; dueOn: string; principal: number; interest: number }
export interface NewLoan {
  branch: number; memberNo: number; loanType: number; loanTypeName: string; referenceNo: number; cicContractType: number | null; amount: number; releasedOn: string
  maturesOn: string; paymentMode: string; schedule: InstalmentIn[]
}
export const addLedgerLoan = (l: NewLoan) => send<LedgerLoan>('POST', '/api/ledger/loans', l)
export const replaceSchedule = (id: number, schedule: InstalmentIn[], reason: string) => send<LedgerLoan>('PUT', `/api/ledger/loans/${id}/schedule`, { schedule, reason })
export const recordPayment = (id: number, p: { paidOn: string; principal: number; interest: number; receiptNo: string; note: string }) =>
  send<LedgerLoan>('POST', `/api/ledger/loans/${id}/payments`, p)
export const recordFee = (id: number, f: { chargedOn: string; amount: number; note: string }) => send<LedgerLoan>('POST', `/api/ledger/loans/${id}/fees`, f)
export const reverseEntry = (entryId: number, reason: string) => send<LedgerLoan>('POST', `/api/ledger/entries/${entryId}/reverse`, { reason })
export const changeLoanStatus = (id: number, status: string, on: string, reason: string) => send<LedgerLoan>('POST', `/api/ledger/loans/${id}/status`, { status, on, reason })

export interface UploadOutcome { saved: number; replaced?: number; errors: string[]; errorCount: number; message: string; ref?: string }
async function uploadTo(path: string, file: File, extra: Record<string, string> = {}): Promise<UploadOutcome> {
  const f = new FormData()
  f.append('file', file)
  for (const [k, v] of Object.entries(extra)) if (v) f.append(k, v)
  return (await http(path, { method: 'POST', body: f })).json() as Promise<UploadOutcome>
}
export const uploadPayments = (file: File) => uploadTo('/api/ledger/payments/upload', file)
export const uploadSchedules = (file: File, reason: string) => uploadTo('/api/ledger/schedules/upload', file, { reason })
export const downloadLedgerTemplate = (what: 'payments' | 'schedules') => saveDownload(() => http(`/api/ledger/templates/${what}`), `CIC_ledger_${what}_template.xlsx`)
export const makeMonthImport = (cutOffDate: string, note: string) => send<ImportOutcome & { noSchedule: number }>('POST', '/api/ledger/snapshot', { cutOffDate, note })

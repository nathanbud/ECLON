import { getJson, http, send } from './http'
import { saveDownload } from '../ui/download'

export type CicStatus = 'DRAFT' | 'GENERATED' | 'VALIDATED' | 'APPROVED' | 'SUBMITTED' | 'RESULT' | 'RECONCILED'

export interface CicBatch {
  id: number; ref: string; submission_type: number; cut_off_date: string; provider_code: string; version: string; remarks: string | null; status: CicStatus
  created_by: string; created_at: string; subjects: number; installment_contracts: number; other_contracts: number; errors: number; warnings: number; excluded: number
  approved_by: string | null; approved_at: string | null; submitted_by: string | null; submitted_at: string | null; submission_reference: string | null; corrects_batch_id: number | null
  header: { recordType: string; providerCode: string; fileReferenceDate: string; version: string; submissionType: string; providerComments: string }
  logs: Record<'MEMBERS' | 'LOANS' | 'FILES', string[]>
  mappingVersion: string; mappingConfirmed: boolean; unverified: string[]
}
export interface CicRecord { id: number; record_type: 'ID' | 'CI' | 'CN'; seq: number; subject_key: string; contract_no: string | null; status: 'VALID' | 'WARNING' | 'ERROR'; excluded: number }
export interface CicFinding { severity: 'WARNING' | 'ERROR'; field: string; message: string; record_id: number | null; record_type: string | null; subject_key: string | null; contract_no: string | null }

/** The CIC header's submission types, from the server; a type's position is its code in the file. */
export const listCicSubmissionTypes = () => getJson<string[]>('/api/cic/submission-types')

export const listCicBatches = () => getJson<CicBatch[]>('/api/cic/batches')
export const getCicBatch = (id: number) => getJson<CicBatch>(`/api/cic/batches/${id}`)
/** A new batch; it carries the cooperative's provider code from CIC settings, not a typed one. */
export const createCicBatch = (b: { submissionType: string; cutOffDate: string; version: string; remarks: string }) => send<CicBatch>('POST', '/api/cic/batches', b)
/** The provider code the CIC assigned (Settings > Compliance and Audit > CIC settings); null while it is not set. */
export const getCicProvider = () => getJson<{ providerCode: string | null }>('/api/cic/provider')
/** The policy that keeps the provider code (changed through the Policies API, with a reason). */
export const CIC_PROVIDER_POLICY = 'cic.provider_code'
export const generateCic = (id: number, sample: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/generate?sample=${sample}`, {})
export const validateCic = (id: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/validate`, {})
export const approveCic = (id: number, excludeErrors: boolean, note: string) => send<CicBatch>('POST', `/api/cic/batches/${id}/approve`, { excludeErrors, note })
export const submitCic = (id: number, reference: string) => send<CicBatch>('POST', `/api/cic/batches/${id}/submit`, { reference })
export const resultCic = (id: number, accepted: number, rejected: number, note: string) => send<CicBatch>('POST', `/api/cic/batches/${id}/response`, { accepted, rejected, note })
export const reconcileCic = (id: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/reconcile`, {})
export const correctionCic = (id: number) => send<CicBatch>('POST', `/api/cic/batches/${id}/correction`, {})
export const listCicRecords = (id: number, type: string, status: string, page: number) =>
  getJson<{ total: number; items: CicRecord[] }>(`/api/cic/batches/${id}/records?type=${type}&status=${status}&page=${page}&size=25`)
export const listCicFindings = (id: number, record?: number) => getJson<CicFinding[]>(`/api/cic/batches/${id}/findings${record ? `?record=${record}` : ''}`)

/**
 * Saves the batch's file, a zip named by the server (PREVIEW_ before it is final). {@code encrypted}: the final zip encrypted to the CIC's public key,
 * {name}.zip.gpg, the file that is sent (what Kleopatra did by hand). Resolves to the file name.
 */
export async function downloadCicFile(id: number, encrypted = false): Promise<string> {
  return (await saveDownload(encrypted ? `cic-${id}.zip.gpg` : `cic-${id}.zip`, () => http(`/api/cic/batches/${id}/file${encrypted ? '?encrypted=true' : ''}`), { serverName: true })).name
}

/** The CIC's public key in use: its fingerprint in groups of four (to read against the CIC's), names and dates. {@code ready} false when none is set. */
export interface CicKey {
  setUp: boolean; ready: boolean; fingerprint?: string; userIds?: string; created?: string | null; expires?: string | null; expired?: boolean; addedBy?: string; addedAt?: string
}
export const getCicKey = () => getJson<CicKey>('/api/cic/key')
/** An administrator sets the CIC's public key: the text Kleopatra exports, or the .asc file the CIC sent. */
export const setCicKey = (armored: string) => send<CicKey>('PUT', '/api/cic/key', { armored })

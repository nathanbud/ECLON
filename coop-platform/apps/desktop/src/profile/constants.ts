import { type Id } from '../clients'
import { type Member } from '../api'

export const TABS = [
  'Membership', 'Personal', 'Business / Employment', 'Education', 'Contacts & IDs', 'Spouse Info', 'Beneficiaries', 'Groups',
  'History', 'Pledges / Insurances', 'Others', 'Billing', 'Share Capital', 'Savings', 'Time Deposits', 'Loans', 'Receivables', 'Documents', 'KYC',
]

/** The two main tabs and the sub-tabs under each; anything not named in Info or Accounts is under Other so nothing is lost. */
const INFO_TABS = ['Membership', 'Personal', 'Business / Employment', 'Education', 'Contacts & IDs', 'KYC', 'Spouse Info', 'Beneficiaries']
const ACCOUNT_TABS = ['Share Capital', 'Savings', 'Time Deposits', 'Loans', 'Receivables', 'Billing', 'Pledges / Insurances']
export const FRESH_GROUPS: { label: string; tabs: number[] }[] = [
  // A member who is not registered yet has no beneficiaries to list.
  { label: 'Info', tabs: INFO_TABS.filter((n) => n !== 'Beneficiaries' && n !== 'KYC').map((n) => TABS.indexOf(n)) },
  { label: 'Other', tabs: [TABS.indexOf('Groups')] },
]
export const FRESH_ID: Id = { branchCode: 1, clientId: 0 }
export const BLANK_MEMBER = {
  id: FRESH_ID, firstName: null, lastName: null, accountName: null, dateOpened: null, accountStatus: null, cellNumber: null, city: null, closedDate: null, updatedAt: null,
  middleName: null, suffix: null, clientType: null, dateOfBirth: null, gender: null, civilStatus: null, email: null, street: null, barangay: null, province: null, referenceId: null,
  accountType: null, alertLevel: null, department: null, religion: null, mailingAddress: null, dosriTag: null, pmesDate: null, includeHealthCare: null, monthlyIncome: null,
  zipCode: null, residenceSince: null, residenceType: null, provStreet: null, provBarangay: null, provCity: null, provProvince: null, provZipCode: null, houseNo: null, subdivision: null, provHouseNo: null, provSubdivision: null,
} as Member
export const GROUPS: { label: string; tabs: number[] }[] = [
  { label: 'Info', tabs: INFO_TABS.map((n) => TABS.indexOf(n)) },
  { label: 'Accounts', tabs: ACCOUNT_TABS.map((n) => TABS.indexOf(n)) },
  { label: 'Other', tabs: TABS.map((_, i) => i).filter((i) => ![...INFO_TABS, ...ACCOUNT_TABS].includes(TABS[i])) },
]

/** The key that opens each group of the section menu (I for Member info, A for Accounts, O for Other), by the group's name. */
export const GROUP_KEYS: Record<string, string> = { Info: 'I', Accounts: 'A', Other: 'O' }

/**
 * The key that opens each Accounts section directly, by the section's name: C Share Capital, S Savings, T Time Deposits, L Loans, R Receivables, B Billing, P Pledges / Insurances.
 * None may repeat a group key (I, A, O) or the app's own H and M.
 */
export const SECTION_KEYS: Record<string, string> = {
  'Share Capital': 'C', Savings: 'S', 'Time Deposits': 'T', Loans: 'L', Receivables: 'R', Billing: 'B', 'Pledges / Insurances': 'P',
}

type KeyPress = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean }
const plainKey = (e: KeyPress) => (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat ? null : e.key.toUpperCase())

/**
 * Which group a key press asks for: the index in {@code groups}, or -1 when it is not one of the group keys or a modifier is held (so Ctrl+A and the like are left alone).
 * Whether the person is typing or a dialog is open is for the caller, which can see the page.
 */
export function groupForKey(e: KeyPress, groups: { label: string }[]): number {
  const key = plainKey(e)
  return key ? groups.findIndex((g) => GROUP_KEYS[g.label] === key) : -1
}

/** Which section a key press asks for: its index in TABS, or -1 when no shown section has that key (a section switched off or absent has none). Same rules as groupForKey. */
export function sectionForKey(e: KeyPress, groups: { tabs: number[] }[]): number {
  const key = plainKey(e)
  if (!key) return -1
  return groups.flatMap((g) => g.tabs).find((i) => SECTION_KEYS[TABS[i]] === key) ?? -1
}

// ---- the other tabs -----------------------------------------------------------------------------------------------

// Same order as TABS. A key names a tab of the details endpoint; the rest have their own content.
export const TAB_KEYS = ['membership', 'personal', 'business', 'education', 'contacts', 'spouse', 'beneficiaries', 'groups', 'history', 'pledges', 'others', 'billing', 'shares', 'savings', 'timedeposits', 'loans', 'receivables', 'documents', 'kyc']

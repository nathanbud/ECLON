/**
 * The roles an administrator gives in Settings > Users > a person > Roles, grouped by the work they belong to, each with one line on what it allows.
 * The server keeps the same list (UserAccountController.GRANTABLE_ROLES) and checks every call again.
 */
export interface RoleWord { role: string; label: string; note: string }
export interface RoleGroup { title: string; roles: RoleWord[] }

export const ROLE_GROUPS: RoleGroup[] = [
  { title: 'Membership', roles: [
    { role: 'MEMBERSHIP_OFFICER', label: 'Membership Officer', note: 'Approves new members and profile changes; also switches on Edit member and member photos and signatures' },
  ] },
  { title: 'Accounting', roles: [
    { role: 'ACCOUNTANT', label: 'Accountant', note: 'Journals, memos, periods, banks, statements and the year-end close; approves and posts' },
    { role: 'BOOKKEEPER', label: 'Bookkeeper', note: 'Encodes journals, memos and penalty waivers and sends them for review; reads the books. Does not approve, post or close' },
    { role: 'AUDITOR', label: 'Auditor', note: 'Reads the books, the statements, the reports and the audit log; changes nothing' },
  ] },
  { title: 'Management', roles: [
    { role: 'MANAGER', label: 'Manager', note: 'Can be named as an extra approver in a workflow' },
    { role: 'CREDIT_COMMITTEE', label: 'Credit committee', note: 'Can be named as an extra approver in a workflow' },
  ] },
  { title: 'Compliance and records', roles: [
    { role: 'CIC_OFFICER', label: 'CIC officer', note: 'Makes and sends the CIC credit information file, every step' },
    { role: 'DATA_PROTECTION_OFFICER', label: 'Data protection officer', note: 'Requests about people’s data, incidents and privacy records' },
    { role: 'DOCUMENT_CLERK', label: 'Document clerk', note: 'Looks after the documents kept for any record' },
  ] },
  { title: 'Purchasing and stock', roles: [
    { role: 'PURCHASER', label: 'Purchaser', note: 'Purchase requests, orders and suppliers' },
    { role: 'PURCHASE_APPROVER', label: 'Purchase approver', note: 'Approves purchase requests and orders' },
    { role: 'RECEIVER', label: 'Receiver', note: 'Records goods received' },
    { role: 'STOREKEEPER', label: 'Storekeeper', note: 'Keeps the products and moves stock' },
    { role: 'STOCK_APPROVER', label: 'Stock approver', note: 'Approves stock adjustments and counts' },
  ] },
  { title: 'Point of sale', roles: [
    { role: 'POS_CASHIER', label: 'Point of sale cashier', note: 'Sells and records returns' },
    { role: 'POS_SUPERVISOR', label: 'Point of sale supervisor', note: 'Prices, discounts and decides returns' },
  ] },
  { title: 'Fixed assets', roles: [
    { role: 'ASSET_CUSTODIAN', label: 'Asset custodian', note: 'Keeps the fixed asset register' },
  ] },
]

/** Every role, in the order the groups list them. */
export const ROLE_WORDS: RoleWord[] = ROLE_GROUPS.flatMap((g) => g.roles)

/** A role's name in words, or the code itself for one this list does not know. */
export const roleLabel = (role: string) => ROLE_WORDS.find((w) => w.role === role)?.label ?? role

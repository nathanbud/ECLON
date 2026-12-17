import type { ReactNode } from 'react'
import {
  FiRepeat,
  FiActivity, FiAlertTriangle, FiArchive, FiBarChart2, FiBox, FiCalendar, FiCheckSquare, FiClock, FiDatabase, FiFileText, FiGrid, FiLayers, FiList,
  FiPackage, FiPercent, FiRefreshCw, FiRotateCcw, FiSettings, FiShield, FiShoppingCart, FiTag, FiTrendingDown, FiTrendingUp, FiUserCheck, FiUsers,
} from 'react-icons/fi'
import type { ReportInfo } from '../api'
import { PesoIcon } from '../ui/moneyIcons'

/**
 * What the Reports screen lists: the reports with a screen of their own (aging, PAR, SL reconciliation) and the server's reports, each with an icon,
 * its group (the side menu's headings) and a category (the chips above the list).
 */

export type Category = 'financial' | 'operational' | 'compliance'
export const CATEGORIES: { id: Category | 'all'; label: string; icon: ReactNode }[] = [
  { id: 'all', label: 'All reports', icon: <FiGrid /> },
  { id: 'financial', label: 'Financial', icon: <FiFileText /> },
  { id: 'operational', label: 'Operational', icon: <FiSettings /> },
  { id: 'compliance', label: 'Compliance', icon: <FiShield /> },
]

export interface Entry {
  id: string
  group: string
  title: string
  note: string
  category: Category
  icon: ReactNode
  /** the server's report (run through the form); null for a report with a screen of its own */
  info: ReportInfo | null
}

export const AGING = 'aging'
export const PAR = 'par'
export const RECONCILIATION = 'sl-reconciliation'
export const LISTING = 'transaction-listing'
export const OWN = [AGING, PAR, RECONCILIATION, LISTING]

const OWN_ENTRIES: Entry[] = [
  { id: AGING, group: 'Receivables', title: 'Aging of receivables', note: 'Loans and receivables owed, aged by PAR or maturity, grouped and filtered.', category: 'financial', icon: <FiClock />, info: null },
  { id: PAR, group: 'Receivables', title: 'Portfolio at Risk', note: 'PAR, ages with the allowance for probable losses, loan types and DOSRI (CDA MC 2024-07).', category: 'compliance', icon: <FiShield />, info: null },
  { id: LISTING, group: 'Transactions', title: 'Transaction listing', note: 'Ledger lines of a period by type, GL account and posting tag, grouped with totals.', category: 'financial', icon: <FiList />, info: null },
  { id: RECONCILIATION, group: 'Accounting', title: 'SL reconciliation', note: 'Each control account against the members’ accounts that post to it.', category: 'compliance', icon: <FiRefreshCw />, info: null },
]

const ICONS: Record<string, ReactNode> = {
  'general-ledger': <FiList />, 'journal-listing': <FiFileText />, 'fixed-assets-vs-ledger': <FiCheckSquare />,
  'loan-portfolio': <FiTrendingUp />, 'loan-status': <FiActivity />, 'loan-par': <FiAlertTriangle />, 'loan-delinquent': <FiTrendingDown />,
  'loan-maturity': <FiCalendar />, 'loan-releases': <PesoIcon />, 'loan-payments': <FiArchive />, 'loan-collection': <FiPercent />,
  'transaction-register': <FiRepeat />, 'transactions-by-type': <FiLayers />,
  'members-status': <FiUserCheck />, 'members-growth': <FiUsers />,
  'stock-balance': <FiBox />, 'stock-movement': <FiLayers />, 'low-stock': <FiAlertTriangle />, 'stock-valuation': <FiDatabase />, 'count-variance': <FiCheckSquare />,
  'daily-sales': <FiShoppingCart />, 'sales-by-product': <FiPackage />, 'sales-by-store': <FiBarChart2 />, 'pos-discounts': <FiTag />, 'pos-returns': <FiRotateCcw />,
  'vouchers-payable-unclaimed': <FiTag />,
}

/** Reports a regulator or auditor asks for: they check the books against the members' accounts or rate the portfolio's risk. */
const COMPLIANCE = new Set(['loan-par', 'loan-delinquent', 'fixed-assets-vs-ledger'])
const FINANCIAL_GROUPS = new Set(['Accounting', 'Loans', 'Receivables', 'Savings', 'Share capital', 'Transactions'])

export function categoryOf(id: string, group: string): Category {
  if (COMPLIANCE.has(id)) return 'compliance'
  return FINANCIAL_GROUPS.has(group) ? 'financial' : 'operational'
}

/** Group headings as people read them (the server sends POS). */
const GROUP_WORDS: Record<string, string> = { POS: 'Point of sale' }

/** The reports a person may open, in menu order: their own-screen reports first when they read the books, then the server's, groups kept together. */
export function catalog(server: ReportInfo[], books: boolean): Entry[] {
  const fromServer: Entry[] = server.map((r) => ({
    id: r.id, group: GROUP_WORDS[r.group] ?? r.group, title: r.title, note: r.description, category: categoryOf(r.id, r.group), icon: ICONS[r.id] ?? <FiBarChart2 />, info: r,
  }))
  const all = [...(books ? OWN_ENTRIES : []), ...fromServer]
  const order = [...new Set(all.map((e) => e.group))]
  return order.flatMap((g) => all.filter((e) => e.group === g))
}

/** The entries a search and a category leave: every word of the search must be in the title, note or group. */
export function filterCatalog(entries: Entry[], query: string, category: Category | 'all'): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((e) => (category === 'all' || e.category === category)
    && words.every((w) => `${e.title} ${e.note} ${e.group}`.toLowerCase().includes(w)))
}

/** Entries by their group, in order. */
export function byGroup(entries: Entry[]): [string, Entry[]][] {
  const groups = [...new Set(entries.map((e) => e.group))]
  return groups.map((g) => [g, entries.filter((e) => e.group === g)])
}

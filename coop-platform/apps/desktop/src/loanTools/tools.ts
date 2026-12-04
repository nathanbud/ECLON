/**
 * The loan tools of Member profile > Accounts > Loans (the Tools tab of a loan, in its panel and in its own window) and their keys. Alt with a letter,
 * like a menu-bar mnemonic, so they never fire while typing a plain letter and never clash with the profile's single-letter keys (H, M, I, A, O) or the
 * browser's Ctrl keys (Ctrl+P, Ctrl+L, Ctrl+T, Ctrl+R are the browser's own in a web window). Alt+1, Alt+2 and Alt+3 switch the loan's tabs.
 */
export type LoanToolId = 'worksheet' | 'letters' | 'ledger' | 'printSchedule' | 'schedule' | 'history' | 'payments' | 'report' | 'daysLate' | 'paymentsLate' | 'receipt'

export interface LoanTool {
  id: LoanToolId
  label: string
  /** What it does, in one line. */
  note: string
  /** The key as people read it, and the KeyboardEvent.code with Shift that runs it (always with Alt). */
  keys: string
  code: string
  shift?: boolean
}

export const LOAN_TOOLS: LoanTool[] = [
  { id: 'worksheet', label: 'Interest and penalties worksheet', note: 'The computation worksheet as of a date, as a PDF or Excel file.', keys: 'Alt+W', code: 'KeyW' },
  { id: 'letters', label: 'Notices and letters', note: 'A past-due notice, a demand letter or a notice to the co-makers, to print.', keys: 'Alt+N', code: 'KeyN' },
  { id: 'ledger', label: 'Subsidiary ledger details', note: 'Every entry posted to this loan, with the principal balance after each.', keys: 'Alt+2', code: 'Digit2' },
  { id: 'printSchedule', label: 'Amortization schedule (print)', note: 'The repayment schedule on paper, with lines to sign.', keys: 'Alt+P', code: 'KeyP' },
  { id: 'schedule', label: 'Amortization schedule (view)', note: 'The repayment schedule, instalment by instalment.', keys: 'Alt+1', code: 'Digit1' },
  { id: 'history', label: 'Loan history', note: 'All of the member’s loans, paid ones too.', keys: 'Alt+H', code: 'KeyH' },
  { id: 'payments', label: 'Loan payment history', note: 'Each payment on this loan: principal, interest and other charges.', keys: 'Alt+Y', code: 'KeyY' },
  { id: 'report', label: 'Transaction report', note: 'This loan’s transactions between two dates, with totals, to print.', keys: 'Alt+T', code: 'KeyT' },
  { id: 'daysLate', label: 'Number of days delayed', note: 'How late the oldest unpaid instalment is.', keys: 'Alt+D', code: 'KeyD' },
  { id: 'paymentsLate', label: 'Number of payments delayed', note: 'How many instalments are past due, and how much.', keys: 'Shift+Alt+D', code: 'KeyD', shift: true },
  { id: 'receipt', label: 'Transaction receipt', note: 'Print a receipt again for a payment on this loan.', keys: 'Alt+R', code: 'KeyR' },
]

/** Alt+3 opens the Tools tab itself. */
export const TOOLS_TAB_KEYS = 'Alt+3'

/** The tool, or the tab ('tools'), a key press asks for; null when it is not one of ours. */
export function loanToolFor(e: { code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; repeat: boolean }): LoanToolId | 'tools' | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat) return null
  if (e.code === 'Digit3' && !e.shiftKey) return 'tools'
  const t = LOAN_TOOLS.find((x) => x.code === e.code && !!x.shift === e.shiftKey)
  return t ? t.id : null
}

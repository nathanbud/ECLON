export const money = (v: number | null | undefined) => (v == null ? '' : Number(v).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

export const fullName = (r: { last_name?: unknown; first_name?: unknown; middle_name?: unknown; suffix?: unknown }) =>
  [[r.last_name, r.first_name].filter(Boolean).join(', '), r.middle_name, r.suffix].filter(Boolean).join(' ')

export const MODES: [string, string][] = [['4', 'Monthly'], ['3', 'Semi-monthly'], ['2', 'Weekly'], ['1', 'Daily'], ['5', 'Quarterly'], ['6', 'Semi-annual'], ['7', 'Annual'], ['9', 'Lump sum']]
export const modeWord = (m: number) => MODES.find(([c]) => c === String(m))?.[1] ?? String(m)

export const statusWord = (s: number | null | undefined) => (s === 13 ? 'Written off' : s === 14 ? 'In litigation' : 'Current')

export const KIND: Record<string, string> = { RELEASE: 'Released', OPENING: 'Paid before the ledger', PAYMENT: 'Payment', FEE: 'Fee', REVERSAL: 'Reversal' }

export const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)

import type { CicBatch, CicStatus, DataImport } from '../api'

export const STEPS: CicStatus[] = ['DRAFT', 'GENERATED', 'VALIDATED', 'APPROVED', 'SUBMITTED']

export interface Month {
  /** yyyy-mm */
  month: string
  /** its last day (yyyy-mm-dd): the cut-off its submission needs */
  end: string
  /** the month is over, so its submission is due */
  ended: boolean
  done: boolean
  /** the newest import as at the month's last day */
  imp?: DataImport
  /** the batch of the month's last day that got furthest (the newest of those) */
  batch?: CicBatch
  /** a correction batch still under way */
  correction?: CicBatch
}

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`

/**
 * The months from the first one this app has data for up to the present one, newest first, at most twelve. A month is done once a batch with its last day as the
 * cut-off reached Generate File; imports and batches of another day (a trial, a part of the month) do not count. Months before the app was used are not asked for. {@code imports} and {@code batches} come newest first, as the server lists them.
 */
export function monthsOf(today: Date, imports: DataImport[], batches: CicBatch[]): Month[] {
  const now = ym(today.getFullYear(), today.getMonth() + 1)
  const first = [...imports, ...batches].map((x) => x.cut_off_date.slice(0, 7)).sort()[0] ?? now
  const out: Month[] = []
  for (let i = 0; i < 12; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1)
    const month = ym(d.getFullYear(), d.getMonth() + 1)
    if (month < first) break
    const end = `${month}-${new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()}`
    const own = batches.filter((b) => b.cut_off_date === end)
    const batch = own.filter((b) => !b.corrects_batch_id).sort((a, b) => STEPS.indexOf(b.status) - STEPS.indexOf(a.status))[0]
    out.push({
      month, end, ended: month < now, done: own.some((b) => b.status === 'SUBMITTED'), batch,
      imp: imports.find((x) => x.cut_off_date === end), correction: own.find((b) => b.corrects_batch_id && b.status !== 'SUBMITTED'),
    })
  }
  return out
}

/** The month to work on: the oldest that is over and not done, else the present one. */
export const focusOf = (months: Month[]): Month => months.findLast((m) => m.ended && !m.done) ?? months[0]

export const monthName = (month: string) => new Date(`${month}-01T00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })

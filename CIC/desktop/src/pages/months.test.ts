import { expect, it } from 'vitest'
import type { CicBatch, DataImport } from '../api'
import { focusOf, monthsOf } from './months'

const today = new Date(2027, 1, 10) // 10 February 2027
const imp = (id: number, cut: string) => ({ id, cut_off_date: cut }) as DataImport
const batch = (id: number, cut: string, status: string, corrects: number | null = null) => ({ id, cut_off_date: cut, status, corrects_batch_id: corrects }) as CicBatch

it('asks only from the first month the app has data for, over the end of a year', () => {
  expect(monthsOf(today, [], []).map((m) => m.month)).toEqual(['2027-02'])
  expect(monthsOf(today, [imp(1, '2026-12-31')], []).map((m) => m.month)).toEqual(['2027-02', '2027-01', '2026-12'])
  expect(monthsOf(today, [imp(1, '2024-01-31')], [])).toHaveLength(12)
})

it('takes the batch that got furthest, and works on the oldest month that is over and not done', () => {
  const months = monthsOf(today, [], [batch(4, '2027-01-31', 'DRAFT'), batch(3, '2027-01-31', 'VALIDATED'), batch(2, '2026-12-31', 'DRAFT', 1), batch(1, '2026-12-31', 'SUBMITTED')])
  expect(months.map((m) => [m.month, m.done, m.batch?.id, m.correction?.id])).toEqual([['2027-02', false, undefined, undefined], ['2027-01', false, 3, undefined], ['2026-12', true, 1, 2]])
  expect(focusOf(months).month).toBe('2027-01')
})

it('counts only the last day of the month, a leap February included', () => {
  const [feb, jan] = monthsOf(new Date(2028, 1, 29), [imp(1, '2028-02-28')], [batch(3, '2028-02-28', 'SUBMITTED'), batch(2, '2028-01-31', 'SUBMITTED'), batch(1, '2028-01-30', 'DRAFT')])
  expect([feb.end, feb.done, feb.batch, feb.imp]).toEqual(['2028-02-29', false, undefined, undefined])
  expect([jan.end, jan.done, jan.batch?.id]).toEqual(['2028-01-31', true, 2])
})

it('is due on the 10th of the next month, and late from the 11th', () => {
  const dec = (day: Date, status = 'DRAFT') => monthsOf(day, [], [batch(1, '2026-12-31', status)]).find((m) => m.month === '2026-12')!
  expect(dec(new Date(2027, 0, 10, 23, 59))).toMatchObject({ due: '2027-01-10', ended: true, overdue: false })
  expect(dec(new Date(2027, 0, 11))).toMatchObject({ overdue: true })
  expect(dec(new Date(2027, 0, 11), 'SUBMITTED')).toMatchObject({ overdue: false })
})

it('works on the present month when nothing is due', () => {
  expect(focusOf(monthsOf(today, [], [batch(1, '2027-01-31', 'SUBMITTED')])).month).toBe('2027-02')
})

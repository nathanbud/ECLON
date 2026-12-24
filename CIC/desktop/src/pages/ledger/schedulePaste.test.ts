import { describe, expect, it } from 'vitest'
import { isoDate, parseSchedule } from './schedulePaste'

describe('a pasted schedule', () => {
  it('reads dates the way the systems print them', () => {
    expect(isoDate('2026-01-31')).toBe('2026-01-31')
    expect(isoDate('01/31/2026')).toBe('2026-01-31')
    expect(isoDate('31-Jan-2026')).toBe('2026-01-31')
    expect(isoDate('Jan 31, 2026')).toBe('2026-01-31')
    expect(isoDate('02/30/2026')).toBeNull()
  })

  it('takes rows copied from Excel and skips headings and totals', () => {
    const text = 'No.\tDue date\tPrincipal\tInterest\tTotal\n1\t04/01/2025\t2,083.33\t716.67\t2,800.00\n2\t05/01/2025\t2,083.33\t716.67\t2,800.00\n\tTotal\t4,166.66\t1,433.34\n'
    const r = parseSchedule(text)
    expect(r.problems).toEqual([])
    expect(r.rows).toEqual([
      { seq: 1, dueOn: '2025-04-01', principal: 2083.33, interest: 716.67 },
      { seq: 2, dueOn: '2025-05-01', principal: 2083.33, interest: 716.67 },
    ])
  })

  it('says which line is wrong', () => {
    expect(parseSchedule('2025-04-01\tabc\t1').problems[0]).toContain('Line 1')
  })
})

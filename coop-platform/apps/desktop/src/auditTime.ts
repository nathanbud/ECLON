/** The date, and the time to the millisecond: 13 Nov 2026 · 05:16:17.874. Read from the text itself, so no time zone shifts it. */
export function when(s: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?/.exec(s)
  if (!m) return s
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1]
  const ms = (m[7] ?? '').padEnd(3, '0').slice(0, 3)
  return `${Number(m[3])} ${month} ${m[1]} · ${m[4]}:${m[5]}:${m[6]}.${ms}`
}

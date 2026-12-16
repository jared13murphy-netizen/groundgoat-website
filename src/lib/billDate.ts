// The ONE date helper for every renewal / next-bill / trial-end /
// bill-drops / access-until date on the site, so one person never sees two
// different days for the same event.
//  - A server date-only value ("2027-01-15") is a calendar day: shown as is.
//  - A timestamp (ISO string, Date, or unix seconds) is shown as the day in
//    US Central time (the business's time zone), never the viewer's zone or
//    UTC.
// Import-free so node can run its test directly.

export type BillDateStyle = 'long' | 'short' | 'monthDay'

const OPTS: Record<BillDateStyle, Intl.DateTimeFormatOptions> = {
  long: { month: 'long', day: 'numeric', year: 'numeric' },   // January 15, 2027
  short: { month: 'short', day: 'numeric', year: 'numeric' }, // Jan 15, 2027
  monthDay: { month: 'short', day: 'numeric' },               // Jan 15
}

export const BUSINESS_TIME_ZONE = 'America/Chicago'

export function billDate(value: unknown, style: BillDateStyle = 'long'): string | null {
  if (value == null || value === '') return null
  if (typeof value === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
    if (m) {
      // Calendar day: format at UTC noon in UTC so no zone can shift it.
      const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12))
      return Number.isNaN(dt.getTime()) ? null : dt.toLocaleDateString('en-US', { ...OPTS[style], timeZone: 'UTC' })
    }
  }
  let dt: Date
  if (value instanceof Date) dt = value
  else if (typeof value === 'number' && Number.isFinite(value)) dt = new Date(value < 1e12 ? value * 1000 : value)
  else if (typeof value === 'string') dt = new Date(value)
  else return null
  if (Number.isNaN(dt.getTime())) return null
  return dt.toLocaleDateString('en-US', { ...OPTS[style], timeZone: BUSINESS_TIME_ZONE })
}

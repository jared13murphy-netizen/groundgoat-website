// Christmas video on the home page (owner 12/17): from Dec 18 2026 8:00 am
// Central until Dec 26 2026 8:00 am Central the promo band shows the
// Christmas video, then switches back by itself. Both switch times are fixed
// instants (8:00 CST = 14:00 UTC; Central is on standard time all of that
// week), so every visitor flips at the same moment whatever their own time
// zone. Decided on the server per request (the home page renders on every
// request), so there is no placeholder and no layout shift; an open page
// re-checks once a minute against the server's clock. Import-free so node
// can test it directly.

export const HOLIDAY_START = Date.UTC(2026, 11, 18, 14, 0) // Dec 18 2026 08:00 CST
export const HOLIDAY_END = Date.UTC(2026, 11, 26, 14, 0)   // Dec 26 2026 08:00 CST

/** ?holiday=preview forces it on (checking before the 18th), ?holiday=off
 *  forces it off; anything else follows the clock. */
export function holidayOn(nowMs: number, holidayParam?: string | string[] | null): boolean {
  const q = Array.isArray(holidayParam) ? holidayParam[0] : holidayParam
  if (q === 'preview') return true
  if (q === 'off') return false
  return nowMs >= HOLIDAY_START && nowMs < HOLIDAY_END
}

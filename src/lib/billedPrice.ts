// What a plan row really costs (round two 12/16): the backend now sends
// `billed_price` (what Stripe bills per cycle after the plan's coupon) next
// to `list_price` / `monthly_price` (before any coupon). Show billed_price
// when present, else today's field; the list price only beside it, labelled.
// Import-free for node tests.

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

export interface RowPrice {
  /** What this row bills per cycle (billed_price, else today's field). */
  pays: number | null
  /** The list price, only when it differs from what is billed. */
  list: number | null
}

/** `fallbackKey`: today's field for this response (monthly_price for
 *  /api/subscriptions*, price for admin user details). */
export function rowPrice(row: unknown, fallbackKey: 'monthly_price' | 'price' = 'monthly_price'): RowPrice {
  if (!row || typeof row !== 'object') return { pays: null, list: null }
  const r = row as Record<string, unknown>
  const billed = num(r.billed_price)
  const today = num(r[fallbackKey])
  const pays = billed ?? today
  const listRaw = num(r.list_price) ?? (fallbackKey === 'monthly_price' ? today : null)
  const list = pays != null && listRaw != null && Math.abs(listRaw - pays) > 0.004 ? listRaw : null
  return { pays, list }
}

/** Sum of what the rows bill (null rows count as 0). */
export function rowsBilledTotal(rows: unknown[]): number {
  return Math.round(rows.reduce((t: number, r) => t + (rowPrice(r).pays ?? 0), 0) * 100) / 100 // num-ok: bill amount (cents)
}

/** Billed total and, when any row's list price differs, the list total. */
export function rowsTotals(rows: unknown[]): RowPrice {
  const pays = rowsBilledTotal(rows)
  const listSum = Math.round(rows.reduce((t: number, r) => {
    const p = rowPrice(r)
    return t + (p.list ?? p.pays ?? 0)
  }, 0) * 100) / 100
  return { pays, list: Math.abs(listSum - pays) > 0.004 ? listSum : null }
}

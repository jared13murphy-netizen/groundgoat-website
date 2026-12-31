// The server's "9 of 10 counted", sent when total-price sales are left out of a
// per-acre average. Shown beside that average; nothing sent, nothing shown.

export const countedNote = (s: { avg_price_per_acre?: number | null; counted_note?: string | null } | null | undefined): string | null =>
  s?.avg_price_per_acre ? s.counted_note || null : null

/** The county detail's overall $/acre: the server's (it leaves total-price sales
 *  out), or, from an older server, total dollars over total acres. */
export const countyPpa = (d: { avg_price_per_acre?: number; total_sale_amount: number; total_acres_sold: number }): number =>
  d.avg_price_per_acre ?? (d.total_acres_sold > 0 ? d.total_sale_amount / d.total_acres_sold : 0)

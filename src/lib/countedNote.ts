// The server's "9 of 10 counted", sent when total-price sales are left out of a
// per-acre average. Shown beside that average; nothing sent, nothing shown.

export const countedNote = (s: { avg_price_per_acre?: number | null; counted_note?: string | null } | null | undefined): string | null =>
  s?.avg_price_per_acre ? s.counted_note || null : null

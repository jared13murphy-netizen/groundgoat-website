// THE acreage a listing's card and page print, and its label. "Sold Acres" is only ever
// the saved sold_acres, never total acres standing in for it (owner 12/31). `total` is
// the screen's own total-acres figure.
const CLOSED = ['sold', 'no_sale', 'pending']

export function shownAcres(listing: { status?: string | null; sold_acres?: number | string | null } | null | undefined, total: number | null | undefined) {
  const closed = CLOSED.includes(String(listing?.status || '').toLowerCase())
  const sold = Number(listing?.sold_acres)
  if (closed && sold > 0) return { acres: sold, label: 'Sold Acres', sold: true }
  return { acres: total ?? null, label: closed ? 'Acres' : 'Total Acres', sold: false }
}

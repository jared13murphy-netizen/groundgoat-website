// Owner 12/23: "we are not just an auction site". A Goat Search answer never
// prints a zero auction / listing / tract count — "Auctions: 0 · Tracts: 0"
// next to hundreds of parcel sales reads as missing data. The server already
// leaves them out (main.py _goat_hide_zero_counts); this is the same rule on
// the screen, so no answer — old server, cached reply — can show one.
// Import-free for its node test.

const COUNT_WORDS = ['auctions', 'listings', 'tracts']

/** "Auctions", "Tracts", "Sullivan Auctioneers auctions" -> true. */
export function isCountLabel(label: unknown): boolean {
  const low = String(label ?? '').trim().toLowerCase()
  return COUNT_WORDS.some((w) => low === w || low.endsWith(' ' + w))
}

/** A printed count that is zero ("0", "0.00", "—" is not a count). */
export function isZeroCount(value: unknown): boolean {
  const s = String(value ?? '').trim().replace(/,/g, '')
  return s !== '' && /^-?\d+(\.\d+)?$/.test(s) && Number(s) === 0
}

/** Leave this "Label: value" out of an answer? */
export function hideCountPart(label: unknown, value: unknown): boolean {
  return isCountLabel(label) && isZeroCount(value)
}

/** The cells of one table row to leave out: every zero auction / listing /
 *  tract count, and the auction-acres cell right after a hidden tracts
 *  count ("Tracts: 0 · Acres: 0.00"). */
export function hiddenCells(cols: unknown[], row: unknown[]): Set<number> {
  const out = new Set<number>()
  cols.forEach((c, j) => {
    if (hideCountPart(c, row[j])) out.add(j)
  })
  cols.forEach((c, j) => {
    const low = String(c ?? '').trim().toLowerCase()
    const prev = String(cols[j - 1] ?? '').trim().toLowerCase()
    if ((low === 'acres' || low.endsWith(' acres')) && out.has(j - 1) && prev.endsWith('tracts') && isZeroCount(row[j])) out.add(j)
  })
  return out
}

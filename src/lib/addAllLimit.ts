/**
 * "Add All to Report" has a ceiling (owner 11/29).
 *
 * An app customer pressed it on "UNITED STATES OF AMERICA" — 2,810 parcels,
 * 2,828 single-parcel lookups — and the app closed. The website button did
 * the same unlimited work. No report can use thousands of rows, so the button
 * adds at most ADD_ALL_LIMIT parcels: the ones closest to `center` (the
 * parcel the person asked from, else the middle of the result), and its label
 * says so. Same rule and number as the app (src/utils/addAllLimit.js there).
 */
/** Owner 11/29: a report holds at most 50 sales — however they are added. */
export const REPORT_MAX = 50
export const ADD_ALL_LIMIT = REPORT_MAX

/** How many more sales a report with `count` rows can take. */
export function reportRoom(count: number | null | undefined): number { return Math.max(0, REPORT_MAX - (Number(count) || 0)) }

type Dot = { lat: number; lng: number }

export function pickDotsToAdd<T extends Dot>(
  dots: readonly T[] | null | undefined,
  center: [number, number] | null | undefined, // [lng, lat]
  limit: number = ADD_ALL_LIMIT,
): T[] {
  const list = (dots || []).filter((d) => typeof d?.lat === 'number' && typeof d?.lng === 'number')
  if (limit <= 0) return []
  if (list.length <= limit) return list
  let c = center
  if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) {
    // No anchor: the middle of the result itself.
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (const d of list) { if (d.lng < minX) minX = d.lng; if (d.lng > maxX) maxX = d.lng; if (d.lat < minY) minY = d.lat; if (d.lat > maxY) maxY = d.lat }
    c = [(minX + maxX) / 2, (minY + maxY) / 2]
  }
  const [clng, clat] = c
  const k = Math.cos((clat * Math.PI) / 180) || 1
  const d2 = (d: Dot) => { const dx = (d.lng - clng) * k; const dy = d.lat - clat; return dx * dx + dy * dy }
  return list.map((d) => [d2(d), d] as const).sort((a, b) => a[0] - b[0]).slice(0, limit).map((x) => x[1])
}

export function addAllLabel(total: number, progress: { done: number; total: number } | null, limit: number = ADD_ALL_LIMIT): string {
  if (progress) return `Adding ${progress.done}/${progress.total}…`
  if (limit <= 0) return `Report is full (${REPORT_MAX})`
  return total > limit ? `Add ${limit} Closest to Report` : 'Add All to Report'
}

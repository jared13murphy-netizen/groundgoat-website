// What one Goat Search put on screen, told to the server (POST
// /api/map/chat-filter/shown) so a search that showed nothing is a known
// failure. Only the search id, a count and whether the map moved are sent.
// Once per search, never waited for, a failure (an older server's 404
// included) is ignored and never retried. App twin: src/lib/goatShown.js.

import type { AreaBounds } from './countySearchArea.ts'

export interface ShownBody { search_id: string; shown_count: number; map_moved?: boolean }

const told = new Set<string>()

/** `post(body)` sends it. `mapMoved` only for an answer that should move the
 *  map; left out otherwise. */
export function reportShown(post: (body: ShownBody) => unknown, searchId: string | null | undefined, shownCount: number, mapMoved?: boolean): void {
  if (!searchId || told.has(searchId)) return
  told.add(searchId)
  const body: ShownBody = { search_id: searchId, shown_count: shownCount }
  if (typeof mapMoved === 'boolean') body.map_moved = mapMoved
  Promise.resolve().then(() => post(body)).catch(() => {})
}

/** Did the map go there: is the middle of `area` on screen? */
export function viewHolds(view: AreaBounds | null | undefined, area: AreaBounds | null | undefined): boolean {
  if (!view || !area) return false
  const lat = (area.south + area.north) / 2
  const lng = (area.west + area.east) / 2
  return view.south <= lat && lat <= view.north && view.west <= lng && lng <= view.east
}

/** The box around an answer's dots; null when it has none. */
export function dotsArea(dots: Array<{ lat: number; lng: number }> | null | undefined): AreaBounds | null {
  const pts = (dots || []).filter(d => Number.isFinite(d?.lat) && Number.isFinite(d?.lng))
  if (!pts.length) return null
  return {
    south: Math.min(...pts.map(d => d.lat)), north: Math.max(...pts.map(d => d.lat)),
    west: Math.min(...pts.map(d => d.lng)), east: Math.max(...pts.map(d => d.lng)),
  }
}

/** Rows of a report-panel answer: its table, else its chart, else its figures. */
export function answerRows(a: { table?: { rows: unknown[] } | null; chart?: { data: unknown[] } | null; stats?: unknown[] } | null | undefined): number {
  return a?.table?.rows?.length || a?.chart?.data?.length || a?.stats?.length || 0
}

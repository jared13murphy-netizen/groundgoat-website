// County count circles by map view (backend c89ccaf): GET
// /api/map/county-tract-counts takes min_lat/max_lat/min_lng/max_lng (all
// four, same as /api/map/tracts) and answers `scope`: "view" (only the
// counties the bounds touch), "all" (every county), "states" (the caller's
// own states while the shared copy builds — ask once more ~3 s later).
// An older server ignores the bounds and sends no `scope`: its answer is the
// whole set, exactly as today, so the map never asks again on a pan.
// Import-free for node tests.

export interface ViewBounds { min_lat: number; max_lat: number; min_lng: number; max_lng: number }
export interface CountyCount { state: string; county: string; count: number; lat: number; lng: number; dot_count?: number | null }
export type CountScope = 'view' | 'all' | 'states' | 'partial'

/** Round to 4 decimals (about 11 m): the same view gives the same URL. */
const r4 = (n: number) => Math.round(n * 10000) / 10000

/** The URL, state scope first exactly as today, then the bounds, then the filters. */
export function countyCountsUrl(apiUrl: string, opts: { stateFilter: string; filterParamString: string; bounds: ViewBounds | null }): string {
  const stateScope = opts.stateFilter ? `state=${opts.stateFilter}&` : ''
  const b = opts.bounds
  const view = b ? `min_lat=${r4(b.min_lat)}&max_lat=${r4(b.max_lat)}&min_lng=${r4(b.min_lng)}&max_lng=${r4(b.max_lng)}&` : ''
  return `${apiUrl}/api/map/county-tract-counts?${stateScope}${view}${opts.filterParamString}`
}

/** The view grown by `frac` on each side (clamped), so small pans are covered. */
export function padBounds(b: ViewBounds, frac = 0.25): ViewBounds {
  const dLat = (b.max_lat - b.min_lat) * frac
  const dLng = (b.max_lng - b.min_lng) * frac
  return {
    min_lat: Math.max(-90, b.min_lat - dLat), max_lat: Math.min(90, b.max_lat + dLat),
    min_lng: Math.max(-180, b.min_lng - dLng), max_lng: Math.min(180, b.max_lng + dLng),
  }
}

/** Is the whole view inside one already-answered area? (then no request) */
export function boundsCovered(view: ViewBounds, done: ViewBounds[]): boolean {
  return done.some((d) => d.min_lat <= view.min_lat && d.max_lat >= view.max_lat
    && d.min_lng <= view.min_lng && d.max_lng >= view.max_lng)
}

/** Circles show only with a filter on and below the tract tier. */
export function circlesShown(zoom: number, hasActiveFilters: boolean, tractTierMin: number): boolean {
  return hasActiveFilters && zoom < tractTierMin
}

/** The answer's scope; null = an older server (no field). */
export function answerScope(body: unknown): CountScope | null {
  const s = body && typeof body === 'object' ? (body as Record<string, unknown>).scope : undefined
  return s === 'view' || s === 'all' || s === 'states' || s === 'partial' ? s : null
}

/** What the map does after an answer.
 *  - `remember`: add the asked area to the answered list (view answers).
 *  - `complete`: this filter set's whole answer is in; no pan asks again
 *    (older server, or "all").
 *  - `reask`: ask once more in ~3 s ("states", not asked again yet). */
export function afterAnswer(scope: CountScope | null, alreadyReasked: boolean): { remember: boolean; complete: boolean; reask: boolean } {
  if (scope === 'view') return { remember: true, complete: false, reask: false }
  // "partial": listing counts without dot counts while the server warms.
  if (scope === 'states' || scope === 'partial') return { remember: false, complete: false, reask: !alreadyReasked }
  return { remember: false, complete: true, reask: false }
}

export const REASK_MS = 3000

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The number on a circle: listings + dots; a null dot_count ("partial")
 *  adds nothing. null = no circle (never "0" or NaN). */
export function countyCircleCount(c: { count?: unknown; dot_count?: unknown }): number | null {
  const n = (finite(c.count) ?? 0) + (finite(c.dot_count) ?? 0)
  return n > 0 ? n : null
}

const key = (c: { state: string; county: string }) => `${c.state}|${String(c.county).toLowerCase()}`

/** Merge a new answer into what is on screen (same filter set): counties in
 *  the answer take its figures, the rest stay, so circles never blink out
 *  while a new view loads. */
export function mergeCountyCounts(prev: CountyCount[], next: unknown): CountyCount[] {
  if (!Array.isArray(next)) return prev
  const out = new Map(prev.map((c) => [key(c), c]))
  for (const c of next) {
    if (c && typeof c === 'object' && typeof (c as CountyCount).state === 'string' && (c as CountyCount).county != null) {
      out.set(key(c as CountyCount), c as CountyCount)
    }
  }
  return Array.from(out.values())
}

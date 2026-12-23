// County count circles by map view: GET /api/map/county-tract-counts takes
// min_lat/max_lat/min_lng/max_lng (all four, as /api/map/tracts). Server
// contract (review 12/16):
//   - no `scope` and no `view_honoured` (nationwide OFF, or a caller scoped
//     the old way): the whole answer, exactly as the live site today -> one
//     request per filter change, no refetch on pan, no re-ask.
//   - `view_honoured: true`: the answer was cut to the bounds -> ask again
//     when a pan leaves the area already answered.
//   - scope "all" without view_honoured: complete for every view.
//   - scope "states" / "partial" (server warming; partial = listing counts,
//     dot_count null): incomplete -> re-ask after `retry_after_ms` (else 3 s),
//     at most MAX_REASKS times per view with back-off.
// The loader below holds every decision so node can test it; ExploreMap
// only does the I/O. Import-free for node tests.

export interface ViewBounds { min_lat: number; max_lat: number; min_lng: number; max_lng: number }
export interface CountyCount { state: string; county: string; count: number; lat: number; lng: number; dot_count?: number | null }
export type CountScope = 'view' | 'all' | 'states' | 'partial'

/** Round to 4 decimals (about 11 m): the same view gives the same URL. */
const r4 = (n: number) => Math.round(n * 10000) / 10000

/** Four finite numbers with min < max on both axes (copy of lib/mapBox.ts
 *  isUsableBox — this file stays import-free for its node test). */
export function usableView(b: ViewBounds | null | undefined): b is ViewBounds {
  if (!b) return false
  const v = [b.min_lat, b.max_lat, b.min_lng, b.max_lng]
  return v.every((x) => typeof x === 'number' && Number.isFinite(x)) && b.min_lat < b.max_lat && b.min_lng < b.max_lng
}

/** The URL, state scope first exactly as today, then the bounds, then the filters. */
export function countyCountsUrl(apiUrl: string, opts: { stateFilter: string; filterParamString: string; bounds: ViewBounds | null }): string {
  const stateScope = opts.stateFilter ? `state=${opts.stateFilter}&` : ''
  // An inside-out, zero-area or non-number view is never sent (owner 12/23,
  // same rule as lib/mapBox.ts): the request falls back to the state scope.
  const b = usableView(opts.bounds) ? opts.bounds : null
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

/** The answer's scope; null = none sent. */
export function answerScope(body: unknown): CountScope | null {
  const s = body && typeof body === 'object' ? (body as Record<string, unknown>).scope : undefined
  return s === 'view' || s === 'all' || s === 'states' || s === 'partial' ? s : null
}

export interface AnswerPlan {
  /** The answer was cut to the bounds: pans outside the asked area ask again. */
  viewHonoured: boolean
  /** "states" / "partial": the server will have more; re-ask later. */
  incomplete: boolean
  /** Merge keeping what is on screen (partial answers never degrade it). */
  partial: boolean
  /** The server's suggested wait, ms (null = not sent). */
  retryAfterMs: number | null
}

export function planAnswer(body: unknown): AnswerPlan {
  const b = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  const scope = answerScope(b)
  const ra = b.retry_after_ms
  return {
    // scope "view" was the first server's way of saying the same thing
    viewHonoured: b.view_honoured === true || scope === 'view',
    incomplete: scope === 'states' || scope === 'partial',
    partial: scope === 'partial',
    retryAfterMs: typeof ra === 'number' && Number.isFinite(ra) && ra > 0 ? ra : null,
  }
}

export const REASK_MS = 3000
export const MAX_REASKS = 5
const MAX_REASK_DELAY_MS = 60000

/** Wait before re-ask number `attempt` (0-based) for one view: the
 *  server's retry_after_ms (else 3 s), doubled each time, capped at 60 s;
 *  null once MAX_REASKS re-asks were made. */
export function reaskDelay(retryAfterMs: number | null, attempt: number): number | null {
  if (attempt >= MAX_REASKS) return null
  const base = Math.min(Math.max(retryAfterMs ?? REASK_MS, 250), MAX_REASK_DELAY_MS)
  return Math.min(base * 2 ** attempt, MAX_REASK_DELAY_MS)
}

/**
 * Every request decision for one filter set (a filter change = a new
 * loader). Usage: on filter change `start()` -> request; on a settled pan
 * `onPan(view, shown)` -> request or not (it also cancels a pending
 * re-ask: the caller clears its timer whenever `cancelReask` is true);
 * on an answer `onAnswer(id, body)` -> the merge mode and an optional
 * re-ask delay; a re-ask timer firing calls `onReask()`.
 */
export class CountyCountsLoader {
  private answered: ViewBounds[] = []
  /** null = the first answer is not in yet. */
  private mode: 'whole' | 'view' | null = null
  private lastIncomplete = false
  private lastRetryAfter: number | null = null
  private reasks = 0
  private reqId = 0
  private inflight: { id: number; asked: ViewBounds | null; reask: boolean } | null = null

  /** The request on a filter change (always one, as today). */
  start(view: ViewBounds | null): { id: number; bounds: ViewBounds | null } {
    return this.begin(view, false)
  }

  /** A settled pan/zoom. A pan always cancels a pending re-ask; it asks
   *  again only for a view-cut answer whose area the view has left, or to
   *  replace a pending re-ask (same budget). */
  onPan(view: ViewBounds | null, shown: boolean): { cancelReask: true; request: { id: number; bounds: ViewBounds | null } | null; reaskIn: number | null } {
    if (this.mode === null) {
      // the first answer is on its way: nothing new until we know its kind
      return { cancelReask: true, request: null, reaskIn: null }
    }
    if (this.inflight) {
      // A view-cut request on its way: replace it (the caller aborts the
      // older one) only when the view has left both it and what is answered.
      const covered = view && boundsCovered(view, this.inflight.asked ? [...this.answered, this.inflight.asked] : this.answered)
      if (this.mode === 'view' && shown && view && !covered) {
        this.reasks = 0
        return { cancelReask: true, request: this.begin(view, false), reaskIn: null }
      }
      return { cancelReask: true, request: null, reaskIn: null }
    }
    if (this.mode === 'view' && shown && view && !boundsCovered(view, this.answered)) {
      this.reasks = 0   // a new view: its own re-ask budget
      return { cancelReask: true, request: this.begin(view, false), reaskIn: null }
    }
    // no request for this pan: re-arm the cancelled re-ask, if any is due
    return { cancelReask: true, request: null, reaskIn: this.lastIncomplete ? reaskDelay(this.lastRetryAfter, this.reasks) : null }
  }

  /** A re-ask timer fired: ask the same way again (never a second in flight). */
  onReask(view: ViewBounds | null): { id: number; bounds: ViewBounds | null } | null {
    if (this.inflight || !this.lastIncomplete || this.reasks >= MAX_REASKS) return null
    this.reasks += 1
    return this.begin(view, true)
  }

  /** An answer arrived. Stale ids (aborted/superseded) are ignored. */
  onAnswer(id: number, body: unknown): { apply: boolean; partial: boolean; reaskIn: number | null } {
    if (!this.inflight || this.inflight.id !== id) return { apply: false, partial: false, reaskIn: null }
    const asked = this.inflight.asked
    this.inflight = null
    const plan = planAnswer(body)
    this.mode = plan.viewHonoured ? 'view' : 'whole'
    if (plan.viewHonoured && asked) this.answered.push(asked)
    this.lastIncomplete = plan.incomplete
    this.lastRetryAfter = plan.retryAfterMs
    const reaskIn = plan.incomplete ? reaskDelay(plan.retryAfterMs, this.reasks) : null
    return { apply: true, partial: plan.partial, reaskIn }
  }

  /** The request failed or was aborted: free the slot (no retry storm). */
  onFailed(id: number): void {
    if (this.inflight && this.inflight.id === id) {
      this.inflight = null
      if (this.mode === null) this.mode = 'whole'   // as today: no refetch after a failed load
    }
  }

  private begin(view: ViewBounds | null, reask: boolean): { id: number; bounds: ViewBounds | null } {
    const asked = view ? padBounds(view) : null
    this.reqId += 1
    this.inflight = { id: this.reqId, asked, reask }
    return { id: this.reqId, bounds: asked }
  }
}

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
 *  while a new view loads. A PARTIAL answer never degrades what is shown:
 *  a county already on screen keeps its dot_count, lat and lng (the partial
 *  has null dots and may place the circle at an average tract position);
 *  only its listing count is updated. Nothing already shown is dropped. */
export function mergeCountyCounts(prev: CountyCount[], next: unknown, partial = false): CountyCount[] {
  if (!Array.isArray(next)) return prev
  const out = new Map(prev.map((c) => [key(c), c]))
  for (const c of next) {
    if (!(c && typeof c === 'object' && typeof (c as CountyCount).state === 'string' && (c as CountyCount).county != null)) continue
    const n = c as CountyCount
    const old = out.get(key(n))
    if (partial && old) {
      out.set(key(n), { ...old, count: finite(n.count) ?? old.count })
    } else {
      out.set(key(n), n)
    }
  }
  return Array.from(out.values())
}

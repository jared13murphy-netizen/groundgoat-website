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
//     MAX_REASKS times per view with back-off; "partial" then goes on every
//     REASK_STEADY_MS while the map is open and shows circles.
//   - a failed request is asked again by itself (RETRY_MS), as in the app.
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
/** A "partial" answer after MAX_REASKS re-asks: asked again this often,
 *  +/-30% so thousands of open maps do not ask in the same second. */
export const REASK_STEADY_MS = 30000
/** Waits before a FAILED request is asked again (server restart, lost signal). */
export const RETRY_MS = [2000, 5000, 10000, 20000]

/** Wait before retry number `failures` (0-based), +/-30% so browsers cut off
 *  together do not all come back together; null = no more tries. */
export function retryDelay(failures: number, random: () => number = Math.random): number | null {
  const ms = RETRY_MS[failures]
  return ms == null ? null : spread(ms, random)
}

const spread = (ms: number, random: () => number) => Math.round(ms * (0.7 + 0.6 * random()))

/** Not when the server refused the request itself (any 4xx but 408 / 429). */
export function failureRetryable(status: number | null | undefined): boolean {
  const s = Number(status)
  return !(s >= 400 && s < 500) || s === 408 || s === 429
}

/** Wait before re-ask number `attempt` (0-based) for one view: the
 *  server's retry_after_ms (else 3 s), doubled each time, capped at 60 s;
 *  once MAX_REASKS re-asks were made, REASK_STEADY_MS for a "partial"
 *  answer and null for any other. */
export function reaskDelay(retryAfterMs: number | null, attempt: number, partial = false, random: () => number = Math.random): number | null {
  if (attempt >= MAX_REASKS) return partial ? spread(REASK_STEADY_MS, random) : null
  const base = Math.min(Math.max(retryAfterMs ?? REASK_MS, 250), MAX_REASK_DELAY_MS)
  return Math.min(base * 2 ** attempt, MAX_REASK_DELAY_MS)
}

export interface CountyRequest { id: number; bounds: ViewBounds | null; /** a steady re-ask: no loading badge */ quiet: boolean }

/**
 * Every request decision for one filter set (a filter change = a new
 * loader). Usage: on filter change `start()` -> request; on a settled pan
 * `onPan(view, shown)` -> request or not (it also cancels a pending
 * re-ask: the caller clears its timer whenever `cancelReask` is true);
 * on an answer `onAnswer(id, body)` -> the merge mode and an optional
 * re-ask delay; on a failure `onFailed(id, status)` -> the same delay; a
 * re-ask timer firing calls `onReask()`.
 */
export class CountyCountsLoader {
  private random: () => number
  private answered: ViewBounds[] = []
  /** The area of the last answer when it was incomplete: its re-ask is due, so
   *  a pan inside it asks nothing new. Forgotten once another view is asked. */
  private waiting: ViewBounds | null = null
  /** null = the first answer is not in yet. */
  private mode: 'whole' | 'view' | null = null
  private lastIncomplete = false
  private lastPartial = false
  /** Failed requests in a row; null = refused, not asked again for this view. */
  private failures: number | null = 0
  private lastRetryAfter: number | null = null
  private reasks = 0
  private reqId = 0
  private inflight: { id: number; asked: ViewBounds | null; reask: boolean } | null = null

  constructor(random: () => number = Math.random) { this.random = random }

  /** The request on a filter change (always one, as today). */
  start(view: ViewBounds | null): CountyRequest {
    return this.begin(view, false)
  }

  /** A settled pan/zoom. A pan always cancels a pending re-ask; it asks
   *  again only for a view-cut answer whose area the view has left, or to
   *  replace a pending re-ask (same budget). */
  onPan(view: ViewBounds | null, shown: boolean): { cancelReask: true; request: CountyRequest | null; reaskIn: number | null } {
    if (this.inflight) {
      // A view-cut request on its way: replace it (the caller aborts the
      // older one) only when the view has left both it and what is answered.
      // The first answer of a filter set can take the server 20 s: asked for
      // a view, it counts as view-cut until it says otherwise.
      const cut = this.mode === 'view' || (this.mode === null && this.inflight.asked !== null)
      const covered = view && boundsCovered(view, this.inflight.asked ? [...this.answered, this.inflight.asked] : this.answered)
      if (cut && shown && view && !covered) {
        this.waiting = null
        this.reasks = 0
        this.failures = 0
        return { cancelReask: true, request: this.begin(view, false), reaskIn: null }
      }
      return { cancelReask: true, request: null, reaskIn: null }
    }
    if (this.mode === 'view' && shown && view && !boundsCovered(view, this.waiting ? [...this.answered, this.waiting] : this.answered)) {
      this.waiting = null
      this.reasks = 0   // a new view: its own re-ask budget
      this.failures = 0
      return { cancelReask: true, request: this.begin(view, false), reaskIn: null }
    }
    // no request for this pan: re-arm the cancelled re-ask, if any is due
    return { cancelReask: true, request: null, reaskIn: shown ? this.due() : null }
  }

  /** The wait before asking the same view again; null = no need, or no more. */
  private due(): number | null {
    if (this.failures === null) return null
    if (this.failures > 0) return retryDelay(this.failures - 1, this.random) ?? (this.lastPartial ? spread(REASK_STEADY_MS, this.random) : null)
    return this.lastIncomplete ? reaskDelay(this.lastRetryAfter, this.reasks, this.lastPartial, this.random) : null
  }

  /** A re-ask timer fired: ask the same way again (never a second in flight). */
  onReask(view: ViewBounds | null): CountyRequest | null {
    if (this.inflight || this.due() === null) return null
    const quiet = this.reasks >= MAX_REASKS
    if (!this.failures) this.reasks += 1
    return this.begin(view, true, quiet)
  }

  /** An answer arrived. Stale ids (aborted/superseded) are ignored. */
  onAnswer(id: number, body: unknown): { apply: boolean; partial: boolean; reaskIn: number | null } {
    if (!this.inflight || this.inflight.id !== id) return { apply: false, partial: false, reaskIn: null }
    const asked = this.inflight.asked
    this.inflight = null
    const plan = planAnswer(body)
    this.mode = plan.viewHonoured ? 'view' : 'whole'
    this.waiting = plan.viewHonoured && plan.incomplete ? asked : null
    if (plan.viewHonoured && asked && !plan.incomplete) this.answered.push(asked)
    this.lastIncomplete = plan.incomplete
    this.lastPartial = plan.partial
    this.lastRetryAfter = plan.retryAfterMs
    this.failures = 0
    return { apply: true, partial: plan.partial, reaskIn: this.due() }
  }

  /** The request failed: free the slot and say when to ask again. An aborted
   *  or superseded one changes nothing. */
  onFailed(id: number, status?: number | null): number | null {
    if (!this.inflight || this.inflight.id !== id) return null
    this.inflight = null
    // nothing is known for this view: a new view asks for itself
    if (this.mode === null) this.mode = 'view'
    this.failures = failureRetryable(status) ? (this.failures ?? 0) + 1 : null
    return this.due()
  }

  private begin(view: ViewBounds | null, reask: boolean, quiet = false): CountyRequest {
    const asked = view ? padBounds(view) : null
    this.reqId += 1
    this.inflight = { id: this.reqId, asked, reask }
    return { id: this.reqId, bounds: asked, quiet }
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

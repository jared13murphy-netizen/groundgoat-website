/**
 * Engine-shapes badge for the admin staging pages (auction staging +
 * private-treaty staging).
 *
 * Owner rule 2026-11-25: a tract in a mapped state has to have the engine
 * polygons. Which states are mapped is the server's answer, per tract (its
 * live check): never keep a list here, a state joins the moment it goes live.
 *
 * The backend adds a computed, response-only `engine_shapes` to every staged
 * tract returned by `GET /api/admin/staging` and `GET /api/admin/staging/{id}`:
 *
 *   ok                engine (or staff) shapes are there
 *   missing           the engine has not run, or failed, for this boundary
 *   empty             the engine ran and found nothing to draw
 *   no_data           the engine has no data at this place
 *   not_engine_state  the state is not mapped yet (with or without a boundary)
 *   no_boundary       the state is mapped and the tract has no boundary
 *
 * Older backends do not send the field: undefined (or any other value) is
 * "unknown" and shows nothing.
 *
 * Pure functions only (no React, no imports) so this file runs under plain
 * Node for its unit test: `node src/lib/engineShapes.test.ts`.
 */

export type EngineShapesStatus = 'ok' | 'missing' | 'empty' | 'no_data' | 'not_engine_state' | 'no_boundary'

const STATUSES: readonly string[] = ['ok', 'missing', 'empty', 'no_data', 'not_engine_state', 'no_boundary']

type Tract = Record<string, any>

/** The tract's `engine_shapes`, or null when the backend did not send one. */
export function engineShapesStatus(tract: unknown): EngineShapesStatus | null {
  const v = (tract as Tract | null | undefined)?.engine_shapes
  return typeof v === 'string' && STATUSES.includes(v) ? (v as EngineShapesStatus) : null
}

/** What the rule calls a problem: 'missing' or 'no_boundary'. null for
 *  everything else. */
export function engineShapesProblem(tract: unknown): 'missing' | 'no_boundary' | null {
  const s = engineShapesStatus(tract)
  return s === 'missing' || s === 'no_boundary' ? s : null
}

export interface EngineShapesBadge {
  status: EngineShapesStatus
  label: string
  tone: 'green' | 'red' | 'amber' | 'gray'
  title: string
}

/** The per-tract badge, or null for no badge (unknown, or a state that is
 *  not mapped). */
export function engineShapesBadge(tract: unknown): EngineShapesBadge | null {
  const status = engineShapesStatus(tract)
  switch (status) {
    case 'ok':
      return { status, label: 'Engine shapes', tone: 'green', title: 'This tract has its engine shapes.' }
    case 'missing':
      return { status, label: 'Engine shapes missing', tone: 'red', title: 'The engine has not run, or failed, for this boundary. Engine shapes are required in our mapped states.' }
    case 'no_boundary':
      return { status, label: "No boundary — engine can't run", tone: 'amber', title: 'Draw the tract boundary: engine shapes are required in our mapped states.' }
    case 'empty':
      return { status, label: 'Engine: nothing to draw', tone: 'gray', title: 'The engine ran and found nothing to draw inside this boundary.' }
    case 'no_data':
      return { status, label: 'Engine: no data here', tone: 'gray', title: 'The engine has no data for this place.' }
    default:
      return null
  }
}

/** Solid-fill pill classes per tone (readable on the dark tract cards). */
export const ENGINE_BADGE_CLASS: Record<EngineShapesBadge['tone'], string> = {
  green: 'bg-green-600 text-white',
  red: 'bg-red-600 text-white',
  amber: 'bg-amber-400 text-black',
  gray: 'bg-gray-500 text-white',
}

function tractLabel(tract: unknown, index: number): string {
  const n = (tract as Tract | null | undefined)?.tract_number
  return `Tract ${n ?? index + 1}`
}

/**
 * One line for the top of a staged auction card, or null when no tract
 * is `missing` / `no_boundary`:
 *   "2 of 6 tracts in our mapped states have no engine shapes (1 no boundary, 1 engine missing)"
 * The "of N" counts the tracts in mapped states.
 */
export function engineShapesSummary(tracts: unknown): string | null {
  const list: unknown[] = Array.isArray(tracts) ? tracts : []
  let inStates = 0
  let noBoundary = 0
  let missing = 0
  for (const t of list) {
    const s = engineShapesStatus(t)
    if (s == null || s === 'not_engine_state') continue
    inStates++
    if (s === 'no_boundary') noBoundary++
    else if (s === 'missing') missing++
  }
  const bad = noBoundary + missing
  if (bad === 0) return null
  const parts: string[] = []
  if (noBoundary) parts.push(`${noBoundary} no boundary`)
  if (missing) parts.push(`${missing} engine missing`)
  return `${bad} of ${inStates} ${inStates === 1 ? 'tract' : 'tracts'} in our mapped states ${bad === 1 ? 'has' : 'have'} no engine shapes (${parts.join(', ')})`
}

export interface EngineChecklistItem {
  scope: 'tract'
  code: 'engine_shapes_missing' | 'engine_shapes_no_boundary'
  tract_number: number | string
  message: string
}

/** Checklist lines for the "Incomplete fields" block, one per problem tract. */
export function engineShapesChecklistItems(tracts: unknown): EngineChecklistItem[] {
  const list: unknown[] = Array.isArray(tracts) ? tracts : []
  const out: EngineChecklistItem[] = []
  list.forEach((t, i) => {
    const problem = engineShapesProblem(t)
    if (!problem) return
    const label = tractLabel(t, i)
    const n = (t as Tract | null | undefined)?.tract_number ?? i + 1
    out.push(problem === 'missing'
      ? { scope: 'tract', code: 'engine_shapes_missing', tract_number: n, message: `${label} — engine shapes missing` }
      : { scope: 'tract', code: 'engine_shapes_no_boundary', tract_number: n, message: `${label} — no boundary, engine shapes required` })
  })
  return out
}

function hasRing(coords: unknown): boolean {
  if (!Array.isArray(coords)) return false
  const isPt = (p: unknown) => Array.isArray(p) && p.length >= 2 && typeof p[0] === 'number' && typeof p[1] === 'number'
  if (coords.filter(isPt).length >= 3) return true
  return coords.some((c) => Array.isArray(c) && !isPt(c) && hasRing(c))
}

/**
 * The fields a boundary save hands back (TractMapEditor onUpdate) carry no
 * `engine_shapes`, and the old value described the OLD boundary. Returns the
 * update with the value the page may show until the row is next read:
 *  - the update's own `engine_shapes` when the server sent one;
 *  - 'no_boundary' when the boundary was cleared, for a tract the server last
 *    said is in a mapped state ('not_engine_state' stays as it is);
 *  - otherwise unknown (no badge) — whether the engine has run for the new
 *    boundary is only known to the server.
 * An update that does not touch the boundary is returned unchanged.
 */
export function withEngineShapesAfterBoundaryUpdate<T extends Record<string, any>>(update: T, pageTract: unknown): T {
  if (!update || !Object.prototype.hasOwnProperty.call(update, 'polygon_coordinates')) return update
  if (engineShapesStatus(update)) return update
  const old = engineShapesStatus(pageTract)
  if (old === 'not_engine_state') return { ...update, engine_shapes: old }
  return { ...update, engine_shapes: old && !hasRing(update.polygon_coordinates) ? 'no_boundary' : undefined }
}

/**
 * A Workshop save returns the full tract without `engine_shapes`. Carry the
 * page's value onto it: a saved staff land cover counts as 'ok' (the backend
 * rule) when the tract is one the engine applies to; anything else keeps the
 * value from the last read. The server's own value, when sent, wins.
 */
export function withEngineShapesAfterWorkshopSave<T extends Record<string, any>>(serverTract: T, pageTract: unknown): T {
  if (!serverTract || typeof serverTract !== 'object') return serverTract
  if (engineShapesStatus(serverTract)) return serverTract
  const old = engineShapesStatus(pageTract)
  if (old == null) return serverTract
  const slc = serverTract.staff_land_cover
  const hasStaffCover = !!slc && typeof slc === 'object' && Array.isArray(slc.polygons)
  const applies = old === 'ok' || old === 'missing' || old === 'empty' || old === 'no_data'
  return { ...serverTract, engine_shapes: applies && hasStaffCover ? 'ok' : old }
}

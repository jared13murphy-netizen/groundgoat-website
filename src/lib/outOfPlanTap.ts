// Out-of-plan parcel click (owner 12/11): a subscriber who clicks land in a
// state their plan doesn't cover is offered that state through the existing
// Add a State flow (/account/subscription?add=<State>, the modal the app and
// /upgrade already open), instead of the click doing nothing.
//
// The backend decides: GET /api/regrid/parcel answers 404 with
// detail {code: 'state_not_in_plan', state: 'MN'}, by the click point's real
// state line. The map only asks it for an empty click its own (coarse) state
// outlines put outside the plan, so an ordinary click inside the plan costs
// nothing extra. A wrong guess either way falls back to what the map did before.

export const STATE_NOT_IN_PLAN = 'state_not_in_plan'

/** The two-letter state of a "not in your plan" answer body, or null. */
export function notInPlanState(body: unknown): string | null {
  const b = body && typeof body === 'object' ? (body as Record<string, any>) : null
  const d = b?.detail
  if (!d || typeof d !== 'object' || d.code !== STATE_NOT_IN_PLAN) return null
  const st = typeof d.state === 'string' ? d.state.trim().toUpperCase() : ''
  return /^[A-Z]{2}$/.test(st) ? st : null
}

type Ring = number[][]

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside
  }
  return inside
}

function inPolygon(x: number, y: number, rings: Ring[]): boolean {
  if (!Array.isArray(rings) || !rings.length || !inRing(x, y, rings[0])) return false
  for (let k = 1; k < rings.length; k++) if (inRing(x, y, rings[k])) return false // hole
  return true
}

/** properties.NAME of the /data/us-states.json feature containing the point, or null. */
export function stateNameAtPoint(geo: any, lng: number, lat: number): string | null {
  if (!geo || !Array.isArray(geo.features) || !Number.isFinite(lng) || !Number.isFinite(lat)) return null
  for (const f of geo.features) {
    const g = f?.geometry
    if (!g) continue
    const polys: Ring[][] = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
    if (polys.some((p) => inPolygon(lng, lat, p))) return f?.properties?.NAME ?? null
  }
  return null
}

/** Ask the server about an empty click? Only for a state-plan subscriber
 *  (allowedStates a non-empty list; null = every state) below the plan cap,
 *  at the zoom where parcels draw, on a spot the outlines put in a state
 *  they don't have. */
export function shouldAskAboutClick(opts: {
  allowedStates: string[] | null | undefined
  zoom: number
  minZoom: number
  pointState: string | null
  maxStates: number
}): boolean {
  const { allowedStates, zoom, minZoom, pointState, maxStates } = opts
  if (!Array.isArray(allowedStates) || allowedStates.length === 0) return false
  if (allowedStates.length >= maxStates) return false
  if (!Number.isFinite(zoom) || zoom < minZoom) return false
  if (!pointState) return false
  return !allowedStates.some((s) => String(s).toUpperCase() === pointState)
}

/** The existing Add a State modal, opened on that state. */
export function addStateHref(stateName: string): string {
  return `/account/subscription?add=${encodeURIComponent(stateName)}`
}

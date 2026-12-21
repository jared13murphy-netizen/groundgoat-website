/**
 * Pure helpers, types and map-source constants for Configurable Mapping
 * tract editing. Lifted out of ConfigureMap.tsx unchanged so the
 * /configure-map page and the Explore map's "Map It" editor
 * (useTractEditor) share one implementation.
 */
import type maplibregl from 'maplibre-gl'
import type { LandClass, ParcelDetail } from '@/lib/configurableMapping'
import { polygonAcres } from '@/lib/polygonGeometry'
import { parcelLayers } from '@/lib/parcelSources'
import { closeRing, openRing, simplifyRing, type Pt, type SnapTarget } from '@/lib/polygonEditing'

/** One drawn shape: a list of polygons, each [outerRing, ...holes].
 *  Holes are preserved — a pond inside a tillable field is a hole in
 *  that field, not a separate shape. Rings are stored OPEN. */
export interface Shape { id: string; cls: LandClass; polys: Pt[][][] }

/** ONE undo/redo history entry — shape edits, tract/boundary edits, and
 *  draft-point edits all live on the same stack, in the order they
 *  happened, so Undo always reverses the last thing done regardless of
 *  which kind it was. `tractId` on a 'shapes' entry is the tract that
 *  was open when it was taken — used to drop it if a different tract is
 *  open by the time Undo would otherwise apply it. */
export type HistEntry =
  | { kind: 'shapes'; prev: Shape[]; tractId: string }
  | { kind: 'tracts'; prev: Tract[] }
  | { kind: 'draft'; prev: Pt[] }

/** One tract: the owner's Stage 2/3 unit of ground. A project holds
 *  many; Stage 3 (land types) edits one at a time via `shapes`.
 *
 *  `source` records where the outline came from: a click on a Regrid
 *  parcel (one or more `ll_uuids` once a multi-parcel FRAME is combined
 *  into a reshape) or a free-hand draw with no parcel behind it.
 *  `boundary`/`shapes` are exactly the shape the old top-level
 *  `boundaryRings`/`shapes` state used to be — one tract's worth of
 *  what used to be the whole screen's state.
 *
 *  `savedId` is the server row id once this tract has been saved via
 *  /api/mapping/parcels (the old top-level `editingId`, now scoped to
 *  the tract it belongs to). `detail` is the parcel metadata + engine
 *  polygons the old top-level `detail` held.
 *
 *  There used to be a per-tract `editingTypes` view/edit toggle here — a
 *  tract opened from the portfolio without `&edit=1` opened read-only,
 *  land types visible but not draggable, with an "Edit this tract"
 *  button to unlock them. Owner ruling 2026-09-16: opening a tract on
 *  the build screen means editing it, full stop — every boot path opens
 *  fully interactive now, so that field is gone. */
export interface Tract {
  id: string
  name: string
  source: { kind: 'parcel'; ll_uuids: string[] } | { kind: 'drawn' }
  boundary: Pt[][][]
  shapes: Shape[]
  acres: number | null
  dirty: boolean
  saved: boolean
  savedId: string | null
  detail: ParcelDetail | null
  /** Soil rating for the tract's tillable ground, in the state's native
   *  index — from the saved record's stats, the save response, or the
   *  live query while the tract is open, whichever is newest (owner
   *  9/16: the tract rows showed a dash for every tract but the open
   *  one). */
  soilRating: number | null
  soilRatingType: string | null
  /** County and state of the ground (from the saved record's stats or the
   *  save response) — shown on the Tract data card for hand-drawn tracts
   *  too (owner 10/1: always County, State). */
  county?: string | null
  state?: string | null
  /** Has this tract's `shapes` been fitted against the engine for its
   *  CURRENT boundary? False for a brand-new tract and again after any
   *  boundary change ('Snap tracts' rewrites `boundary`) — Stage 3
   *  re-classifies lazily, the first time the tract is opened there. */
  classified: boolean
}

// A module-level counter here (`tract${++seq}`) produced duplicate ids —
// and duplicate React keys, both in Stage 2/3's lists and in the map
// source features — the moment two tracts were created across separate
// renders that both read the same pre-increment value (seen in the
// console as two "tract1"s after a fit/undo/hot reload). crypto.randomUUID
// has no shared counter to race on; the timestamp+random fallback is for
// an http:// context (or a very old browser) where it is unavailable.
export const nextTractId = () => (
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tract-${Date.now()}-${Math.random().toString(36).slice(2)}`
)

export function newTract(overrides: Partial<Tract> = {}): Tract {
  return {
    id: nextTractId(),
    name: '',
    source: { kind: 'drawn' },
    boundary: [],
    shapes: [],
    acres: null,
    soilRating: null,
    soilRatingType: null,
    dirty: false,
    saved: false,
    savedId: null,
    detail: null,
    classified: false,
    ...overrides,
  }
}

export const SRC = {
  boundary: 'cm-boundary', shapes: 'cm-shapes', verts: 'cm-verts',
  dots: 'cm-dots', draft: 'cm-draft', comps: 'cm-comps',
  cut: 'cm-cut', marq: 'cm-marq',
  // The rest of the project, drawn around whatever is open.
  peerFill: 'cm-peer-shapes', peerLine: 'cm-peer-bounds', peerLabel: 'cm-peer-labels',
  // Stage 2's multi-parcel FRAME — either being built (raw parcel
  // outlines, one feature per click) or already combined (one feature,
  // the fit-tracts frame boundary).
  frame: 'cm-frame',
} as const
export const LYR_VERTS = 'cm-verts-circles'
export const LYR_FILL = 'cm-shapes-fill'

let idSeq = 0
export const nextId = () => `s${++idSeq}`

export function geometryToPolys(geom: any): Pt[][][] {
  if (!geom) return []
  const raw: any[] = geom.type === 'Polygon' ? [geom.coordinates]
    : geom.type === 'MultiPolygon' ? geom.coordinates : []
  return raw.map((rings: any[]) => rings.map((r: any) => openRing(r as Pt[])).filter((r) => r.length >= 3))
             .filter((rings) => rings.length > 0)
}

/** One editable shape per POLYGON PART.
 *
 *  The engine returns one geometry per land TYPE, so a class made of many
 *  separate pieces arrived as a single MultiPolygon. Clicking it selected
 *  every piece and Delete removed every piece — there was no way to act
 *  on one. Splitting the parts here makes each piece independently
 *  selectable and deletable. normalizeGeometry returns one row per input
 *  polygon in order, so the pieces survive editing. */
export function explodeShapes(polys: { cls: LandClass; geometry: any }[]): Shape[] {
  const out: Shape[] = []
  for (const p of polys) {
    for (const part of geometryToPolys(p.geometry)) {
      if (part.length) out.push({ id: nextId(), cls: p.cls, polys: [part] })
    }
  }
  return out
}

/** Fewer dots, same shape — run once at LOAD time so a freshly-traced
 *  engine polygon (which follows the painted raster contour and comes
 *  back with far more vertices than the corner actually needs) does not
 *  put a wall of drag handles on screen before anyone has touched it.
 *
 *  This used to be a manual "Simplify polygon" button the user pressed
 *  per shape; the owner's process assumes it already happened, so it now
 *  runs automatically wherever a shape is first built from server
 *  geometry — never on the result of a user's own edit (enforceNoOverlap
 *  re-normalizes after every drag and must NOT run this, or a shape
 *  would quietly lose precision on every single move).
 *
 *  Identical maths to the old button: Douglas-Peucker at 0.5% of the
 *  ring's own bbox diagonal, so it behaves the same at any acreage or
 *  zoom. Every ring is done, holes included; a ring too small to thin is
 *  left alone. */
export function simplifyShapes(shapes: Shape[]): Shape[] {
  return shapes.map((sh) => ({
    ...sh,
    polys: sh.polys.map((rings) => rings.map((ring) => {
      if (ring.length < 5) return ring
      const lngs = ring.map((pt) => pt[0])
      const lats = ring.map((pt) => pt[1])
      const diag = Math.hypot(
        Math.max(...lngs) - Math.min(...lngs),
        Math.max(...lats) - Math.min(...lats),
      )
      // Owner 11/2: 0.5% of the diagonal (~8 m on a quarter section) was
      // moving the engine's tillable edge enough to add ~3% of acres over
      // what the server measures (153.1 vs 148.3 on one parcel). Keep the
      // vertex thinning for the editor, but at a tolerance the acres do not
      // notice (~0.03% of the diagonal, under half a metre on a field).
      return simplifyRing(ring, diag * 0.0003)
    })),
  }))
}

/** Map It "Simplify" button (owner 11/15, back by request). Thins the dots
 *  on a land-type polygon as far as it can WITHOUT the acres noticing:
 *  tries the coarsest tolerance first (2 m), then finer ones, and keeps the
 *  first that changes the polygon by no more than 0.02 ac (0.1% on small
 *  ones) and leaves every ring a simple, non-crossing shape. If none
 *  qualifies the polygon is returned unchanged. */
const SIMPLIFY_METRES = [2, 1.5, 1, 0.6, 0.3]
export function simplifyShapeKeepAcres(sh: Shape): Shape {
  const before = shapeAcres(sh)
  const limit = Math.min(0.02, Math.max(0.002, before * 0.001))
  const count = (x: Shape) => x.polys.reduce((n, rings) => n + rings.reduce((m, r) => m + r.length, 0), 0)
  for (const m of SIMPLIFY_METRES) {
    const tol = m / 111320
    const next: Shape = { ...sh, polys: sh.polys.map((rings) => rings.map((ring) => simplifyRing(ring, tol))) }
    if (count(next) >= count(sh)) continue
    if (next.polys.some((rings) => rings.some((r) => r.length < 3 || ringSelfCrosses(r)))) continue
    if (Math.abs(shapeAcres(next) - before) > limit) continue
    return next
  }
  return sh
}

/** Map It "Simplify" pressed AGAIN (owner 12/7: "a simplify button that
 *  will simplify it even more"). The safe pass above already ran when the
 *  land types were filled in, so this one goes further: coarser steps
 *  (6 m down to 3 m) and it may move the polygon's acres a little — at most
 *  0.5% (never more than 0.25 ac, never less than 0.02 ac of room). Rings
 *  must stay simple. Returns the polygon unchanged when nothing qualifies. */
const SIMPLIFY_MORE_METRES = [6, 5, 4, 3]
export function simplifyShapeMore(sh: Shape): Shape {
  const before = shapeAcres(sh)
  const limit = Math.min(0.25, Math.max(0.02, before * 0.005))
  const count = (x: Shape) => x.polys.reduce((n, rings) => n + rings.reduce((m, r) => m + r.length, 0), 0)
  for (const m of SIMPLIFY_MORE_METRES) {
    const tol = m / 111320
    const next: Shape = { ...sh, polys: sh.polys.map((rings) => rings.map((ring) => simplifyRing(ring, tol))) }
    if (count(next) >= count(sh)) continue
    if (next.polys.some((rings) => rings.some((r) => r.length < 3 || ringSelfCrosses(r)))) continue
    if (Math.abs(shapeAcres(next) - before) > limit) continue
    return next
  }
  return sh
}

/** What the owner's users did by hand every time (12/7): Fill Holes on the
 *  biggest polygon, then Simplify. Pure part of the automatic tidy — the
 *  caller re-fits the result on the server so nothing overlaps. Returns the
 *  shapes with the biggest one FIRST: the server lets later shapes win an
 *  overlap, so every other land type sitting inside it (a pond is a water
 *  polygon, not a hole — owner 12/7) stays, and only truly empty holes are
 *  filled. Also says whether anything changed. */
export function autoTidyShapes(shapes: Shape[]): { shapes: Shape[]; changed: boolean } {
  if (!shapes.length) return { shapes, changed: false }
  const big = shapes.reduce((a, b) => (shapeAcres(b) > shapeAcres(a) ? b : a))
  const dots = (xs: Shape[]) => xs.reduce((n, sh) => n + sh.polys.reduce((m, rings) => m + rings.reduce((k, r) => k + r.length, 0), 0), 0)
  const hadHoles = big.polys.some((rings) => rings.length > 1)
  const filled: Shape = hadHoles ? { ...big, polys: big.polys.map((rings) => rings.slice(0, 1)) } : big
  const out = [filled, ...shapes.filter((sh) => sh.id !== big.id)].map(simplifyShapeKeepAcres)
  return { shapes: out, changed: hadHoles || dots(out) < dots(shapes) }
}

function ringSelfCrosses(r: Pt[]): boolean {
  const n = r.length
  const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  for (let i = 0; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n]
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue // neighbours through the closing edge
      const c = r[j], d = r[(j + 1) % n]
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true
    }
  }
  return false
}

/** After the server's overlap clean-up, drop ONLY the vertices PostGIS
 *  inserted along shared edges (points that were not in `original` and
 *  sit on a straight line between their neighbours). A dot the user placed
 *  is never removed (owner 11/2: only a right-click deletes a dot). */
export function stripInsertedVertices(shapes: Shape[], original: Shape[]): Shape[] {
  const keep = new Set<string>()
  for (const sh of original) for (const rings of sh.polys) for (const ring of rings)
    for (const pt of ring) keep.add(`${pt[0].toFixed(9)},${pt[1].toFixed(9)}`) // num-ok: map coordinate key
  const perp = (p: Pt, a: Pt, b: Pt) => {
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const len2 = dx * dx + dy * dy
    if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
  }
  return shapes.map((sh) => ({
    ...sh,
    polys: sh.polys.map((rings) => rings.map((ring) => {
      if (ring.length < 4) return ring
      const lngs = ring.map((pt) => pt[0]), lats = ring.map((pt) => pt[1])
      const tol = Math.hypot(Math.max(...lngs) - Math.min(...lngs), Math.max(...lats) - Math.min(...lats)) * 0.005
      let out = ring
      // repeat: dropping one inserted point can make the next one collinear
      for (let pass = 0; pass < 3; pass++) {
        const next = out.filter((pt, i) => {
          if (keep.has(`${pt[0].toFixed(9)},${pt[1].toFixed(9)}`)) return true // num-ok: map coordinate key
          const a = out[(i - 1 + out.length) % out.length], b = out[(i + 1) % out.length]
          return perp(pt, a, b) > tol
        })
        if (next.length === out.length || next.length < 3) break
        out = next
      }
      return out
    })),
  }))
}

/** Ray cast. Rings here are open — first point is not repeated. */
export function pointInRing(pt: Pt, ring: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > pt[1]) !== (yj > pt[1])
        && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Keeps the outer ring, throws away holes that are no longer a shape.
 *  A hole emptied by removing its points must actually disappear. */
export function dropDegenerateHoles(rings: Pt[][]): Pt[][] {
  return rings.filter((ring, i) => i === 0 || ring.length >= 3)
}

/** Is `pt` inside the tract boundary? `boundary` is an array of
 *  polygons, each [outerRing, ...holeRings]; a point counts as inside
 *  when it lands inside SOME polygon's outer ring and none of that
 *  polygon's holes. Used to keep land-type drawing inside the tract
 *  outline (owner spec) — a local ray-cast rather than a new dependency,
 *  since @turf/boolean-point-in-polygon is not in package.json. */
export function pointInBoundary(pt: Pt, boundary: Pt[][][]): boolean {
  return boundary.some((rings) => {
    const outer = rings[0]
    if (!outer || !pointInRing(pt, outer)) return false
    return !rings.slice(1).some((hole) => pointInRing(pt, hole))
  })
}

export function ringCentre(polys: Pt[][][]): Pt | null {
  const ring = polys[0]?.[0]
  if (!ring || !ring.length) return null
  let x = 0, y = 0
  for (const [a, b] of ring) { x += a; y += b }
  return [x / ring.length, y / ring.length]
}

export function polysToGeometry(polys: Pt[][][]): any {
  const cleaned = polys
    .map((rings) => rings.filter((r) => r.length >= 3).map(closeRing))
    .filter((rings) => rings.length > 0)
  if (!cleaned.length) return null
  return cleaned.length === 1
    ? { type: 'Polygon', coordinates: cleaned[0] }
    : { type: 'MultiPolygon', coordinates: cleaned }
}

/** Outer rings minus their holes. */
export function shapeAcres(s: Shape): number {
  return s.polys.reduce((sum, rings) => {
    if (!rings.length) return sum
    const holes = rings.slice(1).reduce((h, r) => h + polygonAcres(r), 0)
    return sum + Math.max(polygonAcres(rings[0]) - holes, 0)
  }, 0)
}

/** A tract's boundary acreage, live — same maths as `shapeAcres`, for
 *  the outline instead of a land-type polygon. Used for the Stage 2
 *  tract-list row whenever a tract has not been fit yet (`acres` null) —
 *  the server figure from 'Snap tracts' or a save always wins once it
 *  exists, this is only ever a browser estimate. */
export function boundaryAcresOf(boundary: Pt[][][]): number {
  return boundary.reduce((sum, rings) => {
    if (!rings.length) return sum
    const holes = rings.slice(1).reduce((h, r) => h + polygonAcres(r), 0)
    return sum + Math.max(polygonAcres(rings[0]) - holes, 0)
  }, 0)
}

export function bboxOf(coords: any): [[number, number], [number, number]] | null {
  let w = 180, s = 90, e = -180, n = -90, seen = false
  const walk = (a: any) => {
    if (typeof a?.[0] === 'number' && typeof a?.[1] === 'number') {
      seen = true
      w = Math.min(w, a[0]); e = Math.max(e, a[0])
      s = Math.min(s, a[1]); n = Math.max(n, a[1])
      return
    }
    if (Array.isArray(a)) a.forEach(walk)
  }
  walk(coords)
  return seen ? [[w, s], [e, n]] : null
}

/** Magnet-snap targets for the Stage 2 "Draw a tract" tool: every other
 *  tract's boundary rings, plus whatever Regrid parcel edges are on
 *  screen near the click (queried live off the rendered tile, since we
 *  do not have Regrid's own polygon geometry loaded client-side). */
export function snapTargetsNear(
  map: maplibregl.Map, screenPt: { x: number; y: number }, tracts: Tract[],
): SnapTarget[] {
  const targets: SnapTarget[] = []
  for (const t of tracts) {
    for (const rings of t.boundary) for (const ring of rings) targets.push({ ring })
  }
  // Every parcel source's line layer (legacy or per-state, 11/22).
  const lineIds = parcelLayers(map, 'line')
  if (lineIds.length) {
    const pad = 40
    const feats = map.queryRenderedFeatures(
      [[screenPt.x - pad, screenPt.y - pad], [screenPt.x + pad, screenPt.y + pad]] as any,
      { layers: lineIds })
    for (const f of feats) {
      const g: any = f.geometry
      if (g.type === 'LineString') targets.push({ ring: g.coordinates as Pt[] })
      else if (g.type === 'MultiLineString') for (const l of g.coordinates) targets.push({ ring: l as Pt[] })
      else if (g.type === 'Polygon') for (const r of g.coordinates) targets.push({ ring: r as Pt[] })
      else if (g.type === 'MultiPolygon') for (const poly of g.coordinates) for (const r of poly) targets.push({ ring: r as Pt[] })
    }
  }
  return targets
}

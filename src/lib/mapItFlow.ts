/**
 * Map It project workflow (owner 12/1) — the pure pieces, node-tested.
 *
 *   + New → name → Create  → "Add a tract to <project>" prompt
 *   Add a New Tract        → the same prompt
 *   Save                   → "<tract> saved to <project>" → Add another / I'm finished
 *
 * The prompt is docked over the map (never a modal): the user can pan and
 * zoom while it is up, search for the spot (owner, parcel ID, county,
 * township, section, lat/lng — GET /api/mapping/search), then Draw a tract
 * or Choose a parcel.
 */

/** Which start a Map It session has, as one string. A NEW value = a NEW
 *  tract: the editor resets (forgets the tract it saved) whenever it
 *  changes. Two empty sessions for the same project differ only by key —
 *  without it "Add another tract" re-used the session and the next Save
 *  overwrote the tract just saved. */
export type SessionStartLike =
  | { kind: 'parcel'; ll_uuid: string }
  | { kind: 'tract'; id: string }
  | { kind: 'empty'; key?: string }
  | { kind: 'boundary'; key: string }
  | { kind: 'staff'; key: string }
  | null
  | undefined

export function tractSessionId(start: SessionStartLike): string | null {
  if (!start) return null
  switch (start.kind) {
    case 'parcel': return `parcel:${start.ll_uuid}`
    case 'tract': return `tract:${start.id}`
    case 'empty': return `empty:${start.key ?? ''}`
    case 'boundary': return `boundary:${start.key}`
    case 'staff': return `staff:${start.key}`
    default: return null
  }
}

let seq = 0
/** A fresh key for an empty session (unique within the page). */
export function newSessionKey(now: number = Date.now()): string {
  seq += 1
  return `${now.toString(36)}-${seq}`
}

/** A tract name the project does not already use. The server refuses a
 *  duplicate name in one project (409), so the name box starts with one
 *  that will save: the editor's own suggestion ("Parcel 13-19-613-000")
 *  when free, else "<it> 2", "<it> 3"…; with no suggestion "Tract N" (N =
 *  one more than the tracts already there, bumped past any taken). */
export function uniqueTractName(suggested: string | null | undefined, taken: ReadonlyArray<string | null | undefined>): string {
  const used = new Set<string>()
  let count = 0
  for (const t of taken) {
    if (t == null) continue
    count += 1
    used.add(String(t).trim().toLowerCase())
  }
  const base = String(suggested ?? '').trim()
  if (base) {
    if (!used.has(base.toLowerCase())) return base
    for (let i = 2; i < 1000; i++) {
      const c = `${base} ${i}`
      if (!used.has(c.toLowerCase())) return c
    }
    return base
  }
  for (let i = count + 1; i < count + 1000; i++) {
    const c = `Tract ${i}`
    if (!used.has(c.toLowerCase())) return c
  }
  return `Tract ${count + 1}`
}

// ── search answers (GET /api/mapping/search) ──────────────────────────
export interface FoundParcel {
  id: string
  path?: string | null
  parcelnumb?: string | null
  owner?: string | null
  county?: string | null
  state?: string | null
  lat: number | null
  lng: number | null
  acres?: number | null
  geometry?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null
}

export interface MapItSearchAnswer {
  kind: 'place' | 'point' | 'parcels' | 'owner' | 'section' | 'pick' | 'message' | 'outside'
  title?: string | null
  message: string
  bounds?: [[number, number], [number, number]] | null
  center?: [number, number] | null
  zoom?: number | null
  outline?: GeoJSON.Geometry | null
  parcels?: FoundParcel[] | null
  choices?: { label: string; q: string }[] | null
  add_state?: string | null
  state?: string | null
  county?: string | null
}

/** Parcel lines (and so Choose a parcel) show from this zoom on the
 *  Explore map (REGRID_MIN_ZOOM). */
export const PARCEL_LINES_ZOOM = 11

export type Camera =
  | { kind: 'fit'; bounds: [[number, number], [number, number]]; maxZoom: number }
  | { kind: 'center'; center: [number, number]; zoom: number }
  | null

/** Where the map goes for an answer. Parcels land close enough for their
 *  lines to show; a whole county fits as it is (the line then says to
 *  zoom in). A single small parcel is not zoomed past 17. */
export function cameraFor(a: MapItSearchAnswer | null | undefined): Camera {
  if (!a) return null
  if (a.kind === 'point' && a.center) return { kind: 'center', center: a.center, zoom: Math.max(a.zoom ?? 16, PARCEL_LINES_ZOOM) }
  if (!a.bounds) return null
  const b = a.bounds
  const ok = b.length === 2 && b.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && isFinite(n)))
  if (!ok) return null
  // A point-sized box (one parcel's label point) still needs a frame.
  const pad = 0.002
  const bounds: [[number, number], [number, number]] = (b[0][0] === b[1][0] && b[0][1] === b[1][1])
    ? [[b[0][0] - pad, b[0][1] - pad], [b[1][0] + pad, b[1][1] + pad]] : b
  const maxZoom = a.kind === 'parcels' ? 17 : a.kind === 'place' ? 15 : 16
  return { kind: 'fit', bounds, maxZoom }
}

/** After the camera settles: does the user need to zoom in to see parcel
 *  lines? (Choose a parcel needs them; highlighted results are clickable
 *  at any zoom.) */
export function zoomHint(zoom: number, a: MapItSearchAnswer | null | undefined): string | null {
  if (zoom >= PARCEL_LINES_ZOOM) return null
  if (a && (a.kind === 'owner' || a.kind === 'parcels')) return 'Click a highlighted parcel, or zoom in to see every parcel line.'
  return 'Zoom in until parcel lines show to choose a parcel.'
}

/** GeoJSON for the highlight layer: every found parcel's outline (when it
 *  came back) and a dot on every one (so a county-wide owner search is
 *  visible zoomed out). Each feature carries id + path for Choose. */
export function highlightFeatures(parcels: FoundParcel[] | null | undefined): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const p of parcels || []) {
    const props = { id: p.id, path: p.path ?? '', owner: p.owner ?? '', parcelnumb: p.parcelnumb ?? '' }
    if (p.geometry && (p.geometry.type === 'Polygon' || p.geometry.type === 'MultiPolygon')) {
      features.push({ type: 'Feature', properties: { ...props, shape: 1 }, geometry: p.geometry })
    }
    if (typeof p.lat === 'number' && typeof p.lng === 'number' && isFinite(p.lat) && isFinite(p.lng)) {
      features.push({ type: 'Feature', properties: { ...props, shape: 0 }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })
    }
  }
  return { type: 'FeatureCollection', features }
}

/** The id Choose loads for a clicked highlight / parcel feature: the
 *  vector tiles carry `path`, our highlight carries both. */
export function chosenParcelId(props: Record<string, unknown> | null | undefined): string | null {
  if (!props) return null
  for (const k of ['ll_uuid', 'id', 'path']) {
    const v = props[k]
    const s = v == null ? '' : String(v).trim()
    if (s) return s
  }
  return null
}

/** The prompt card's words for an answer. */
export function promptText(projectName: string, a: MapItSearchAnswer | null | undefined): { title: string; line: string } {
  const base = { title: `Add a tract to ${projectName || 'this project'}`, line: 'Go to the spot, then draw it or choose a parcel.' }
  if (!a) return base
  if (a.kind === 'message' || a.kind === 'outside') return { title: base.title, line: a.message }
  return { title: a.title || base.title, line: a.message }
}

/** The after-save popup's words. */
export function savedText(tractName: string | null | undefined, projectName: string | null | undefined) {
  const t = (tractName || '').trim() || 'Your tract'
  const p = (projectName || '').trim() || 'your project'
  return { title: `${t} saved to ${p}`, line: 'Add another tract to this project?' }
}

export const SEARCH_PLACEHOLDER = 'Owner, parcel ID, county, township, section, or lat/lng'
export const SEARCH_EXAMPLES = 'Examples: John Smith, Hancock IL · 4-5N-6W Hancock IL · Walker Township IL · 40.41, -91.13 — or just move the map'

/** The state an "outside your plan" answer offers to add, or null. Only a
 *  plan limited to its states (switch OFF) gets the offer; a plan that
 *  covers every state (nationwide, firm, staff) never does, even if an
 *  older server still names one (CONTRACT §1: no add-a-state anywhere). */
export function addStateOffer(answer: MapItSearchAnswer | null | undefined, stateLimited: boolean): string | null {
  if (!stateLimited || !answer || answer.kind !== 'outside' || !answer.add_state) return null
  return answer.add_state
}

/** A state code → its name, for the Add a State hand-off. */
export const STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
}

const SEARCH_FAILED = "That search didn't go through. Please try it again, or move the map to the spot."

/** A thrown search error → a sentence the user can act on. A server
 *  sentence (an upgrade message, "Sign in again…") passes through; a
 *  status code or a browser error never does. */
export function searchErrorText(e: unknown): string {
  const m = String((e as any)?.message ?? '').trim()
  if (!m || /^Request failed \(\d+\)$/.test(m) || /^[a-z]+(_[a-z]+)+$/.test(m)
      || /signal|aborted|failed to fetch|load failed|networkerror|typeerror|\[object object\]/i.test(m)) return SEARCH_FAILED
  return m
}

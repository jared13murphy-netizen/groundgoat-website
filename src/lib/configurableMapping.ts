/**
 * Configurable Mapping — API client and shared types.
 *
 * Backend lives at /api/mapping (see configurable_mapping.py). Access is
 * firm-only for now; `fetchMappingAccess` drives whether the two menu
 * links render at all.
 */
import { fetchDownloadWithAuth, fetchWithAuth } from '@/lib/fetchWithAuth'
import type { MapItSearchAnswer } from '@/lib/mapItFlow'
import { REPORT_ENDED_TEXT, reportErrorText, reportPollDelayMs, reportPollStop, reportStillWaiting, reportStopText } from '@/lib/reportWait'
import { openReportUpgrade } from '@/lib/reportGate'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

/** The land types a user can assign.
 *
 *  There is deliberately NO waterway type. The engine's grassed waterway
 *  is a mown drainage run through a field — it is grass, not water.
 *  Owner rule 2026-08-28: it gets no polygon and no colour, and counts as
 *  untillable. The backend drops the class, so its acreage arrives inside
 *  "unclassified". It was briefly teal, and before that blue, and neither
 *  is wanted — do not re-add it without asking. */
export const LAND_CLASSES = ['tillable', 'pasture', 'timber', 'water', 'other'] as const
export type LandClass = (typeof LAND_CLASSES)[number]

export const CLASS_LABEL: Record<LandClass, string> = {
  tillable: 'Tillable',
  pasture: 'Pasture',
  timber: 'Timber',
  water: 'Water',
  other: 'Other',
}

/** Owner-specified 2026-08-26: tillable green, timber red, pasture
 *  orange, water blue. The polygon IS the colour — no text labels on the
 *  map — and a legend on the panel says what each colour means. */
export const CLASS_COLOR: Record<LandClass, string> = {
  tillable: '#22c55e',
  timber: '#ef4444',
  pasture: '#f97316',
  water: '#3b82f6',
  other: '#9ca3af',
}

export const PARCEL_LINE = '#ff33cc'    // bright brand pink outer boundary (owner 2026-09-29; brighter than gg-pink so it reads on imagery)
export const VERTEX_LINE = '#111827'    // ring around a draggable handle
export const SEARCH_DOT = '#2563eb'     // blue search dots, per spec

export interface ParcelSummary {
  ll_uuid: string
  /** The parcel's national id: the same however it was looked up (12/21). */
  regrid_uuid?: string | null
  parcelnumb: string | null
  owner: string | null
  county: string | null
  state: string | null
  lat: number
  lng: number
  acres: number | null
}

export interface EnginePolygon {
  cls: LandClass
  engine_class: string
  acres: number
  geometry: any // GeoJSON Polygon | MultiPolygon
}

export interface ParcelDetail {
  parcel: Record<string, any>
  boundary: any
  polygons: EnginePolygon[]
  source: 'engine' | 'none'
  /** false = part of the parcel sits on ground the engine has not
   *  published; do not present the gap as unclassified ground. */
  engine_covered?: boolean
  unclassified_acres: number
}

/** The Map It search answer (GET /api/mapping/search) — see mapItFlow.ts. */
export type SearchResult = MapItSearchAnswer

// Owner 12/1: a slow Map It answer showed the browser's raw "signal is aborted
// without reason" in the edit box. Map It's geometry math (classify, fit,
// soil, cut...) only computes and never saves, so it gets a longer wait and
// one automatic retry; anything that still fails shows a plain sentence,
// never a browser error.
const GEOMETRY_TIMEOUT_MS = 60_000
const SLOW_MSG = 'The map is taking longer than usual to answer.'
function isAbortOrNetwork(e: any) {
  return e?.name === 'AbortError' || e?.name === 'TimeoutError' || e instanceof TypeError
    || /aborted|signal|network|failed to fetch|load failed/i.test(String(e?.message || ''))
}
async function j<T>(path: string, init?: RequestInit): Promise<T> {
  const pure = path.startsWith('/api/mapping/geometry/')
  let res: Response
  try {
    res = await fetchWithAuth(`${API_URL}${path}`, init, pure ? GEOMETRY_TIMEOUT_MS : undefined)
  } catch (e: any) {
    if (!isAbortOrNetwork(e)) throw e
    if (!pure) throw new Error(SLOW_MSG)
    try {
      res = await fetchWithAuth(`${API_URL}${path}`, init, GEOMETRY_TIMEOUT_MS)
    } catch (e2: any) {
      throw isAbortOrNetwork(e2) ? new Error(SLOW_MSG) : e2
    }
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = body.detail
    } catch {
      /* non-JSON error body — keep the status message */
    }
    // status: report waits stop at once on 401 / 403 (12/28).
    throw Object.assign(new Error(detail), { status: res.status })
  }
  return res.json()
}

/** Whether the signed-in user may use Configurable Mapping.
 *
 *  Returns null when we could NOT find out — an expired session, a
 *  network failure. That case used to collapse into `false`, which told
 *  a paying customer the feature "isn't enabled on your account" when
 *  the truth was that their token had lapsed. Callers must treat null
 *  as "ask them to sign in again", not as "not entitled".
 */
export async function fetchMappingAccessState(): Promise<boolean | null> {
  try {
    const r = await j<{ enabled: boolean }>('/api/mapping/access')
    return !!r.enabled
  } catch (e: any) {
    const msg = String(e?.message || '')
    if (/\(401\)|\(403\)|Not authenticated|credentials/i.test(msg)) return null
    return null
  }
}

/** Convenience for places that only decide whether to render a link —
 *  there, "could not check" and "not entitled" both mean "hide it". */
export async function fetchMappingAccess(): Promise<boolean> {
  return (await fetchMappingAccessState()) === true
}

/** Counties are proper nouns. Tracts saved before the API started
 *  tidying them still carry whatever the county typed, so anything that
 *  puts a county on screen goes through here. */
export function niceCounty(name?: string | null): string {
  if (!name) return ''
  return String(name).trim().replace(/\S+/g, (w) =>
    w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
}

/** The Map It "Add a tract" search box (owner 12/1): owner name, parcel ID,
 *  county, township, section/township/range or lat/lng. `view` is the map's
 *  centre + zoom: an owner name with no county searches the county the map
 *  is zoomed into. Every answer carries a plain `message`. */
export function searchMap(
  q: string, view?: { lat: number; lng: number; zoom: number } | null,
): Promise<SearchResult> {
  const qs = new URLSearchParams({ q })
  if (view && isFinite(view.lat) && isFinite(view.lng)) {
    qs.set('lat', view.lat.toFixed(5)) // num-ok: map coordinate in URL
    qs.set('lng', view.lng.toFixed(5)) // num-ok: map coordinate in URL
    qs.set('zoom', view.zoom.toFixed(1)) // num-ok: map zoom in URL
  }
  return j<SearchResult>(`/api/mapping/search?${qs}`)
}

/** Counties in a state, for the search filter. */
export function listCounties(state: string) {
  return j<{ counties: string[] }>(
    `/api/mapping/counties?state=${encodeURIComponent(state)}`)
}

/** Look a parcel up by whichever id the caller has.
 *  The map's vector tiles carry `path`, never `ll_uuid`, so a click can
 *  only supply the former — sending it as ll_uuid found nothing and the
 *  click silently did nothing. */
/** `engine: false` = outline + figures only (no engine land types) — the
 *  Map It editor loads that first so the outline is on screen at once
 *  (owner 10/30), then classifies through classifyBoundary. */
export function fetchParcel(id: string, opts: { engine?: boolean } = {}): Promise<ParcelDetail> {
  const key = id.startsWith('/') ? 'path' : 'll_uuid'
  const eng = opts.engine === false ? '&engine=false' : ''
  return j<ParcelDetail>(`/api/mapping/parcel?${key}=${encodeURIComponent(id)}${eng}`)
}

export interface SaveBody {
  name: string
  boundary: any
  polygons: { cls: LandClass; geometry: any }[]
  source_ll_uuids: string[]
  /** Auction tract(s) the outline came from: their stated acres are THE acres
   *  while the outline is unchanged (owner 11/5). */
  source_tract_ids?: string[]
  /** Omit to have a project created automatically — a single-parcel user
   *  never has to think about projects. */
  project_id?: string | null
  project_name?: string | null
}

export interface ProjectSummary {
  parcels: number
  acres: number
  tillable_acres: number
}

export interface Project {
  id: string
  name: string
  state: string | null
  county: string | null
  summary: ProjectSummary
  thumb_key: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
  /** True when a colleague shared this with you rather than you making it. */
  shared?: boolean
  /** Who shared it. Null on your own projects. */
  shared_by?: string | null
  /** On YOUR projects: who you have shared it with. Empty when nobody. */
  shared_with?: { id: string; name: string }[]
  /** Esri Wayback archive year the Configure Map + Aerial Map report use
   *  for this project. Null = "Latest" (the current mosaic). */
  aerial_year?: number | null
  /** My Maps (owner 11/15): whose project; mine = false for one a colleague shared. */
  owner_id?: string
  mine?: boolean
  /** The project's first live map (its card picture), or null when empty. */
  cover_parcel_id?: string | null
  /** Every "County, ST" its tracts are in (owner 12/1, for search; the
   *  card itself no longer prints a place). Absent on older APIs. */
  places?: string[]
}

/** The numbers beside each My Maps row; null = the account can't use it. */
export interface MyMapsCounts { projects: number | null; saved_reports: number | null; notes: number | null; products: number | null; pins?: number | null }
export function myMapsCounts() {
  return j<MyMapsCounts>('/api/my-maps/counts')
}

// ── Saved pins (owner 11/23): a dropped pin saved with a name, private to
// the user; shown on the map while My Maps' "My Pins" toggle is on. ──────
export const SAVED_PIN_NAME_MAX = 80
export interface SavedPin { id: string; name: string; lat: number; lng: number; created_at: string | null; updated_at: string | null }
async function pinReq<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithAuth(`${API_URL}/api/my-maps/pins${path}`, init)
  if (!res.ok) {
    let detail = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (typeof body?.detail === 'string') detail = body.detail
      else if (Array.isArray(body?.detail) && body.detail[0]?.msg) detail = String(body.detail[0].msg).replace(/^Value error, /, '')
    } catch { /* keep the status message */ }
    throw new Error(detail)
  }
  return res.json()
}
const JSON_HEADERS = { 'Content-Type': 'application/json' }
export function listSavedPins() {
  return pinReq<{ pins: SavedPin[] }>('').then(r => r.pins)
}
export function createSavedPin(name: string, lat: number, lng: number) {
  return pinReq<{ pin: SavedPin }>('', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name, lat, lng }) }).then(r => r.pin)
}
export function renameSavedPin(id: string, name: string) {
  return pinReq<{ pin: SavedPin }>(`/${encodeURIComponent(id)}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify({ name }) }).then(r => r.pin)
}
export function deleteSavedPin(id: string) {
  return pinReq<{ ok: boolean }>(`/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface SavedParcelRow {
  id: string
  name: string
  state: string | null
  county: string | null
  stats: Record<string, any>
  source_ll_uuids: string[]
  updated_at: string
  /** v2 (owner 11/10): a farm can be in many projects. Every project
   *  linking this farm that the caller can open. Absent on older APIs. */
  projects?: FarmProjectRef[]
  owner_id?: string | null
}

/** A project a farm (one saved drawing) is linked to. */
export interface FarmProjectRef {
  id: string
  name: string
  owned?: boolean
  shared?: boolean
}

/** ?farms=1 on every farm write: the backend gives the farms-in-many-
 *  projects meaning (merge into the one drawing, link instead of move, delete
 *  = everywhere) ONLY to callers that send it; an old tab without it keeps
 *  the old meaning (owner 11/10). */
const FARMS = 'farms=1'

export function saveParcel(body: SaveBody) {
  return j<{ id: string; project_id: string; name: string; stats: any
             project_summary: ProjectSummary; merged?: boolean }>(`/api/mapping/parcels?${FARMS}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function updateParcel(id: string, body: SaveBody) {
  return j<{ id: string; name: string; stats: any
             project_summary: ProjectSummary }>(`/api/mapping/parcels/${id}?${FARMS}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function listParcels(projectId?: string) {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''
  return j<{ parcels: SavedParcelRow[] }>(`/api/mapping/parcels${qs}`)
}

// ── Projects / Map Portfolio ────────────────────────────────────────

export function listProjects(includeArchived = false) {
  return j<{ projects: Project[] }>(
    `/api/mapping/projects${includeArchived ? '?include_archived=true' : ''}`)
}

export function createProject(name: string, aerialYear?: number | null) {
  const body: Record<string, any> = { name }
  // Omit entirely when not given, rather than sending `undefined` —
  // the backend treats a present `null` as "Latest", so leaving the
  // key out entirely must mean "not set" (default), not "Latest".
  if (aerialYear !== undefined) body.aerial_year = aerialYear
  return j<{ id: string; name: string }>('/api/mapping/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function getProject(id: string) {
  return j<{ project: Project; parcels: SavedParcelRow[] }>(`/api/mapping/projects/${id}`)
}

export interface ProjectTractGeometry {
  id: string
  name: string
  acres: number | null
  boundary: any
  label_point: any
  polygons: { cls: LandClass; geometry: any }[]
}

export interface PortfolioTract extends ProjectTractGeometry {
  /** The farm's first project (by name) — back-compat. Use `projects` for membership. */
  project_id: string
  project_name: string
  /** v2: ONE entry per farm; every project it is in. Absent on older APIs. */
  projects?: FarmProjectRef[]
  /** Carried so the Explore map can build a comparable from a tract
   *  without a second request per tract. */
  tillable_acres?: number | null
  county?: string | null
  state?: string | null
  soil_rating?: number | null
  soil_rating_type?: string | null
}

/** Every saved tract across every project — outline and label only.
 *  Land-type polygons come from projectGeometry when one is opened. */
export function allTractsGeometry(includePolygons = false) {
  const qs = includePolygons ? '?include_polygons=1' : ''
  return j<{ tracts: PortfolioTract[] }>(`/api/mapping/tracts/geometry${qs}`)
}

/** Every tract in a project with its geometry — drawn as context around
 *  whatever the editor currently has open. */
export function projectGeometry(id: string) {
  return j<{ tracts: ProjectTractGeometry[] }>(
    `/api/mapping/projects/${id}/geometry`)
}

export interface FirmMember {
  id: string
  email: string
  full_name: string | null
  role: string | null
}

/** Everyone in the caller's firm — who a project can be shared with. */
export function firmMembers() {
  return j<{ members: FirmMember[] }>('/api/mapping/firm/members')
}

export function projectShares(id: string) {
  return j<{ user_ids: string[]; owned: boolean }>(`/api/mapping/projects/${id}/shares`)
}

/** Sends the COMPLETE set, not a delta — what the dialog shows is what
 *  it saves, so a stale checkbox cannot silently re-share. */
export function setProjectShares(id: string, userIds: string[]) {
  return j<{ user_ids: string[] }>(`/api/mapping/projects/${id}/shares`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_ids: userIds }),
  })
}

/** `aerial_year` omitted = unchanged, `null` = Latest, a number = that
 *  Wayback year. Callers that only want to touch the year should use
 *  `updateProjectAerialYear` below rather than build this patch by hand. */
export function updateProject(
  id: string, patch: { name?: string; archived?: boolean; aerial_year?: number | null },
) {
  return j<{ ok: true }>(`/api/mapping/projects/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
}

/** Persist the Configure Map imagery-year choice on a project. Split out
 *  from `updateProject` so a caller that only has a year in hand (no
 *  name/archived state to preserve) cannot accidentally send those keys
 *  as `undefined` and have `JSON.stringify` silently drop them wrong. */
export function updateProjectAerialYear(id: string, aerialYear: number | null) {
  return updateProject(id, { aerial_year: aerialYear })
}

export function duplicateProject(id: string) {
  return j<{ id: string; name: string; parcels: number }>(
    `/api/mapping/projects/${id}/duplicate`, { method: 'POST' })
}

/** Rename a tract. Does not touch its geometry — the full save
 *  recomputes acreage and soil, which is far too much for a name. */
export function renameParcel(id: string, name: string) {
  return j<{ id: string; name: string }>(`/api/mapping/parcels/${id}?${FARMS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
}

/** v2: PATCH project_id LINKS the farm to that project; with
 *  `fromProjectId` it also unlinks it from that one (= a move). The UI no
 *  longer offers Move (owner 11/10) — kept for callers that need it. */
export function moveParcel(id: string, projectId: string, fromProjectId?: string | null) {
  const body: Record<string, any> = { project_id: projectId }
  if (fromProjectId) body.from_project_id = fromProjectId
  return j<{ id: string; name: string; project_id: string }>(`/api/mapping/parcels/${id}?${FARMS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** Add to project: LINK farms to a project (they keep their one drawing). */
export function linkParcels(projectId: string, parcelIds: string[]) {
  return j<{ ok: true; linked: number; already: number }>(
    `/api/mapping/projects/${encodeURIComponent(projectId)}/parcels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parcel_ids: parcelIds }),
    })
}

/** Remove from project: unlinks only — the farm, its drawing and its other
 *  projects are untouched. */
export function unlinkParcel(projectId: string, parcelId: string) {
  return j<{ ok: true; remaining_projects: FarmProjectRef[] }>(
    `/api/mapping/projects/${encodeURIComponent(projectId)}/parcels/${encodeURIComponent(parcelId)}`,
    { method: 'DELETE' })
}

/** EVERY project a farm is in (for the Delete farm confirm). `can_open`
 *  false = a teammate's project the caller cannot open (name still listed). */
export interface FarmProjectListing { id: string; name: string; owner_name: string | null; owned: boolean; can_open: boolean }
export function parcelProjects(id: string) {
  return j<{ projects: FarmProjectListing[]; count: number }>(
    `/api/mapping/parcels/${encodeURIComponent(id)}/projects`)
}

/** Delete farm: removes it from EVERY project (archived server-side). */
export function deleteFarm(id: string) {
  return j<{ ok: true; removed_from?: FarmProjectRef[] }>(
    `/api/mapping/parcels/${encodeURIComponent(id)}?${FARMS}`, { method: 'DELETE' })
}

/** Same call as deleteFarm (v2: removes the farm from every project). */
export const archiveParcel = deleteFarm

export function getSavedParcel(id: string) {
  return j<{
    id: string; project_id: string; name: string; boundary: any
    state?: string | null; county?: string | null
    polygons: { cls: LandClass; acres: number; geometry: any }[]
    stats: Record<string, any>; source_ll_uuids: string[]
    projects?: FarmProjectRef[]
  }>(`/api/mapping/parcels/${id}`)
}

// ── Geometry ops, done server-side in PostGIS ───────────────────────
// Combining parcels and splitting a boundary with a drawn line are the
// 20-tract auction workflow. PostGIS already has a polygon clipper;
// re-implementing one in the browser would be a source of quiet errors.

export function combineGeometry(geometries: any[]) {
  return j<{ geometry: any; acres: number }>('/api/mapping/geometry/combine', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geometries }),
  })
}

/** Map It "Add parcels" (owner 12/21): the tract outline (`base`) with
 *  whole parcels added / taken away. Parcels that touch merge into one
 *  piece with the shared line gone (no slivers); one that does not touch
 *  stays its own piece of the same tract. */
export function mergeParcels(base: any | null, add: any[], remove: any[]) {
  return j<{ geometry: any; acres: number; pieces: number }>('/api/mapping/geometry/merge-parcels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base, add, remove }),
  })
}

export function splitGeometry(geometry: any, line: any) {
  return j<{ pieces: { geometry: any; acres: number }[] }>('/api/mapping/geometry/split', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geometry, line }),
  })
}

export interface FitTractsResult {
  tracts: { id: string; geometry: any; acres: number }[]
  frame_acres: number
  /** Ground inside the frame no sketch drew (a tract drawn over half a
   *  parcel stays half a parcel — the fit only absorbs THIN gaps between
   *  a rough edge and the parcel line, owner 9/16). Tell the user. */
  unassigned_acres: number
  /** Sketch ids that ended with no ground after the fit — tell the
   *  user; never drop their tract without saying so. */
  dropped: string[]
}

/** 'Snap tracts' / 'Snap to Parcel' (owner spec 2026-09-15): fit a set
 *  of drawn tract sketches to a FRAME — a combined multi-parcel
 *  boundary for a reshape, or a single parcel for 'Snap to Parcel' on
 *  one drawn tract — and to each other, so shared edges align and
 *  acreage reconciles to the frame's true area rather than the sum of
 *  independently-drawn sketches (which double-counts or leaves gaps on
 *  any tile-overlap boundary — never sum client acres for a frame
 *  total; read it off this response instead).
 *
 *  NEW backend endpoint (POST /api/mapping/geometry/fit-tracts) — not
 *  called from the UI yet; this is the client half only, landing ahead
 *  of the map-handler wiring so it can be reviewed on its own. */
export function fitTracts(frame: any, tracts: { id: string; geometry: any }[], parts: any[] = []) {
  // `parts`: the individual parcels the frame was combined from, so the
  // server can judge each sketch's claim on EACH parcel (a strip that
  // strayed over the line into the neighbour is drawing slop, not a claim).
  return j<FitTractsResult>('/api/mapping/geometry/fit-tracts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ frame, tracts, parts }),
  })
}

export interface ParcelUnder { ll_uuid: string; geometry: any; acres: number }

/** Every Regrid parcel actually underneath a set of tract boundaries —
 *  the automatic replacement for the old "Select frame parcels" pick
 *  (owner 2026-09-16: the manual tool read as confusing). `snapTracts`
 *  calls this to build the fit-tracts FRAME without making the user
 *  click every parcel first; zero parcels back means fall through to
 *  the tracts' own boundaries. */
export function parcelsUnder(geometries: any[]) {
  return j<{ parcels: ParcelUnder[] }>('/api/mapping/geometry/parcels-under', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geometries }),
  })
}

/** A parcel's ground not already covered by this project's OTHER
 *  tracts — lets a second click on the same parcel fill in what a
 *  first tract left over instead of re-selecting the whole parcel
 *  (owner spec 2026-09-16, "remainder fill"). Null geometry means
 *  nothing is left uncovered. */
export function differenceGeometry(geometry: any, subtract: any[]) {
  return j<{ geometry: any | null; acres: number }>('/api/mapping/geometry/difference', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ geometry, subtract }),
  })
}

// ── Reports ─────────────────────────────────────────────────────────
// The API only queues; a worker renders. The UI polls until a report
// reports itself done, then downloads it through the API — the storage
// bucket is private, so there is no direct link to hand out.

/** The report buttons on the Reports card. 'tillable' still exists on
 *  the API (old rows keep their label below) but is no longer offered —
 *  owner 2026-09-24: "remove the Tillable Map report". */
export const REPORT_KINDS =
  ['aerial', 'soil_map', 'ground_goat', 'elevation_3d', 'applicator', 'plat_map'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

/** Reports queued at the PROJECT level (no parcel_id) rather than per
 *  tract — right now just the Aerial Map, which prints the whole
 *  project's ground at the chosen imagery year in one PDF. */
export const PROJECT_REPORT_KINDS: readonly string[] = ['aerial']

export const REPORT_LABEL: Record<string, string> = {
  aerial: 'Aerial Map',
  soil_map: 'Soil Map',
  tillable: 'Tillable Map',
  // Owner 12/1: shown as "Summary Report"; the key stays ground_goat.
  ground_goat: 'Summary Report',
  elevation_3d: '3D Elevation Map',
  cma: 'Market Analysis',
  applicator: 'Applicator Report',
  plat_map: 'Plat Map',
}

/** What a report button says while it is building.
 *
 *  Rendering happens on a worker and can take a while, so the button
 *  needs to say something. Kept short so the button does not jump width,
 *  and kept dry rather than jokey — this is a tool a farm manager shows
 *  to a client. */
export const REPORT_BUSY_LABEL: Record<string, string> = {
  aerial: 'Framing the ground…',
  soil_map: 'Reading the soils…',
  tillable: 'Counting rows…',
  ground_goat: 'Rounding it up…',
  elevation_3d: 'Climbing the hill…',
  cma: 'Reading the market…',
  applicator: 'Laying out the fields…',
  plat_map: 'Drawing the neighbors…',
}

/** The Plat Map's four check boxes (owner 12/21). Sent as
 *  params.plat; the server stores them on the report row. */
export interface PlatOptions { parcel_lines: boolean; labels: boolean; streets: boolean; satellite: boolean }
export const PLAT_DEFAULTS: PlatOptions = { parcel_lines: true, labels: true, streets: true, satellite: false }
export const PLAT_OPTION_LABELS: [keyof PlatOptions, string][] = [
  ['parcel_lines', 'Parcel lines'],
  ['labels', 'Owner name and acre labels'],
  ['streets', 'Streets'],
  ['satellite', 'Satellite view'],
]

export interface ReportRow {
  id: string
  /** Null on a project-level report (e.g. `aerial`) — those print the
   *  whole project rather than one tract. */
  parcel_id: string | null
  project_id: string
  kind: string
  status: 'queued' | 'running' | 'done' | 'failed'
  error: string | null
  ready: boolean
  created_at: string
  updated_at: string
}

/** Reports that read the elevation slider. */
export const USES_ELEVATION: readonly string[] = ['elevation_3d']

/** What a report is about: a Map It farm (parcelId) or project (projectId),
 *  or — owner 11/16 — ANY auction tract (tractId) or Regrid parcel (llUuid,
 *  or the parcel under lat/lng). The API resolves a tract's drawn tillable
 *  polygons and a parcel's engine polygons itself. */
export interface ReportTarget {
  parcelId?: string
  projectId?: string
  tractId?: string
  llUuid?: string
  lat?: number
  lng?: number
}

export function queueReport(
  target: ReportTarget,
  kind: ReportKind,
  params: Record<string, any> = {},
) {
  const body: Record<string, any> = { kind, params }
  if (target.parcelId) body.parcel_id = target.parcelId
  if (target.projectId) body.project_id = target.projectId
  if (target.tractId) body.tract_id = target.tractId
  if (target.llUuid) body.ll_uuid = target.llUuid
  if (target.lat != null && target.lng != null) { body.lat = target.lat; body.lng = target.lng }
  return j<{ id: string; kind: string; status: string }>('/api/mapping/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function listReports(opts: { parcelId?: string; projectId?: string } = {}) {
  const qs = new URLSearchParams()
  if (opts.parcelId) qs.set('parcel_id', opts.parcelId)
  if (opts.projectId) qs.set('project_id', opts.projectId)
  const s = qs.toString()
  return j<{ reports: ReportRow[] }>(`/api/mapping/reports${s ? `?${s}` : ''}`)
}

/** Removes one built report — the row and the stored PDF. */
export function deleteReport(id: string) {
  return j<{ ok: boolean }>(`/api/mapping/reports/${id}`, { method: 'DELETE' })
}

/** Pulls the PDF through the authenticated API and hands it to the
 *  browser as a download. */
/** Letters and digits kept; every other run of characters becomes one
 *  underscore, none leading or trailing. */
function filenameSlug(value: string | null | undefined): string {
  return String(value || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

/** The saved PDF's name (owner 2026-09-24): project name, then report
 *  type, then the date — underscores only, no dashes or periods, e.g.
 *  "Smith_Estate_Auction_Summary_Report_2026_09_24.pdf". The API
 *  sends the same name in Content-Disposition; this is the fallback
 *  when that header cannot be read. */
export function reportFilename(projectName: string | null | undefined, kind: string, when = new Date()): string {
  const d = `${when.getFullYear()}_${String(when.getMonth() + 1).padStart(2, '0')}_${String(when.getDate()).padStart(2, '0')}`
  return `${filenameSlug(projectName) || 'Project'}_${filenameSlug(REPORT_LABEL[kind] || kind) || 'Report'}_${d}.pdf`
}

/** The finished PDF's bytes and the name the API gave it. */
/** ONE try at a finished report's PDF: 120 s for the answer to start, then
 *  cut only after 60 s with no bytes (lib/downloadStream); never re-asked
 *  underneath — the callers try it 4 times in all (owner 12/26). */
export async function fetchReportPdf(id: string): Promise<{ bytes: ArrayBuffer; filename: string | null }> {
  const { res, body } = await fetchDownloadWithAuth(`${API_URL}/api/mapping/reports/${id}/download`,
    async (r) => (r.ok ? r.arrayBuffer() : null))
  if (!res.ok || !body) throw new Error(`That report could not be downloaded (${res.status}).`)
  const disposition = res.headers.get('content-disposition') || ''
  const m = /filename="?([^";]+)"?/i.exec(disposition)
  return { bytes: body, filename: m?.[1] || null }
}

export async function downloadReport(id: string, fallbackFilename: string): Promise<void> {
  // Prefer the name the API chose (one rule, one place); fall back to
  // the same rule computed here if the header is not readable.
  const got = await fetchReportPdf(id)
  const filename = got.filename || fallbackFilename
  const blob = new Blob([got.bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** Owner 10/2: a project's built reports are thrown away when the editor
 *  closes — they are rebuilt on demand, never kept. `keepalive` so the
 *  request survives a tab close / navigation. */
export function clearProjectReports(projectId: string) {
  return j<{ ok: true; deleted: number }>(
    `/api/mapping/reports?project_id=${encodeURIComponent(projectId)}`,
    { method: 'DELETE', keepalive: true })
}

export interface LibraryLogo { id: string; name: string; selected: boolean; scope: 'mine' | 'firm'; url: string }
export function getBranding() {
  return j<{ name: string | null; has_logo: boolean; firm_logo_url?: string | null
             logo_source?: 'report' | 'firm' | 'library' | null
             logos?: LibraryLogo[]; selected_logo_id?: string | null; logo_url?: string | null }>('/api/mapping/branding')
}

/** Owner 10/2 logo library: upload one more logo (becomes the pick unless
 *  select=false); remove one; pick which prints with setBranding({logo_id}). */
export function addLibraryLogo(name: string, logo_base64: string, select = true) {
  return j<LibraryLogo>('/api/mapping/branding/logos', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, logo_base64, select }),
  })
}
export function deleteLibraryLogo(id: string) {
  return j<{ ok: true }>(`/api/mapping/branding/logos/${id}`, { method: 'DELETE' })
}
export async function fetchLibraryLogoUrl(id: string): Promise<string | null> {
  try {
    const res = await fetchWithAuth(`${API_URL}/api/mapping/branding/logos/${id}.png`)
    if (!res.ok) return null
    return URL.createObjectURL(await res.blob())
  } catch { return null }
}

export function setBranding(patch: { name?: string; logo_base64?: string; logo_id?: string }) {
  return j<{ ok: true }>('/api/mapping/branding', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
}

/** The firm's current logo, as a local blob URL — the endpoint is
 *  authenticated, so a plain `<img src>` can't carry the bearer token.
 *  Null on any failure (no logo yet, 404, network) — callers treat that
 *  as "no preview available", never as an error to surface. Caller must
 *  revoke the returned URL when done with it. */
export async function fetchBrandingLogoUrl(cacheBust?: number): Promise<string | null> {
  try {
    const qs = cacheBust ? `?v=${cacheBust}` : ''
    const res = await fetchWithAuth(`${API_URL}/api/mapping/branding/logo${qs}`)
    if (!res.ok) return null
    const blob = await res.blob()
    return URL.createObjectURL(blob)
  } catch {
    return null
  }
}

/** Force drawn polygons to be non-overlapping and inside the boundary.
 *  Order matters: later shapes win, the way painting over something
 *  works. Run in PostGIS — boolean polygon algebra done by hand in the
 *  browser produces slivers you only notice later. */
export function normalizeGeometry(boundary: any, polygons: { cls: LandClass; geometry: any }[]) {
  return j<{ polygons: { cls: LandClass; acres: number; geometry: any }[] }>(
    '/api/mapping/geometry/normalize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boundary, polygons }),
    })
}

/** Re-fill a boundary with the ENGINE'S land types.
 *  Confirming a boundary used to trim whatever polygons the parcel first
 *  loaded with, so an enlarged boundary could never gain ground. This
 *  asks the engine about the boundary the user actually drew.
 *  `engine_covered` false = part of it sits on ground the engine has not
 *  published; say so rather than drawing it as bare. */
/** Quick Draw stats (owner 10/2): engine land-type acres + the state soil
 *  rating over the tillable ground for ANY drawn polygon; `covered` is
 *  false where the state is not mapped yet (then only `acres` is real). */
export interface DrawStats {
  acres: number; state: string | null; county: string | null; covered: boolean
  tillable_acres: number | null; timber_acres: number | null; pasture_acres: number | null
  water_acres: number | null; rating: number | null; rating_type: string | null
}
export function drawStats(boundary: any) {
  return j<DrawStats>('/api/mapping/geometry/draw-stats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boundary }),
  })
}

/** `parcelId`: the parcel Map It was opened on (see `parcel` in the answer).
 *  `tractId`: the auction tract Map It was opened on. When that tract has
 *  saved land types and `boundary` is still its outline, the server answers
 *  with them (source 'saved', figures in `saved`). `coverage`,
 *  `state_name` and `state_mapped` say how much of the outline is mapped;
 *  older servers leave them out (see mapItCoverage.ts). */
export function classifyBoundary(boundary: any, state?: string | null, tractId?: string | null, parcelId?: string | null) {
  return j<{ polygons: { cls: LandClass; acres?: number; geometry: any }[]
             source: string; engine_covered: boolean; state: string | null
             coverage?: 'full' | 'part' | 'none'; state_name?: string | null; state_mapped?: boolean
             saved?: { source?: string; shapes?: boolean; acres: Record<string, number>
                       soil_rating: number | null; soil_rating_type: string | null }
             parcel?: { acres: Record<string, number>; soil_rating: number | null; soil_rating_type: string | null } | null }>(
    '/api/mapping/geometry/classify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        boundary, state: state || null,
        ...(tractId ? { tract_id: tractId } : {}),
        // the parcel Map It was opened on: while `boundary` is still exactly
        // its outline the server adds the parcel panel's figures (`parcel`)
        ...(parcelId ? { parcel_id: parcelId } : {}),
      }),
    })
}

/** Weighted soil rating for a tillable selection, for live display while
 *  polygons are being dragged. Narrow on purpose so the round trip stays
 *  short enough to run on every edit. */
export function previewSoil(tillable: any[], state: string | null, boundary?: any) {
  return j<{ rating: number | null; rating_type: string | null; acres: number
             breakdown: { name: string; rating: number; acres: number }[] }>(
    '/api/mapping/geometry/soil', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tillable, state, boundary }),
    })
}

// ── CMA ─────────────────────────────────────────────────────────────
// One analysis can carry several subject parcels, each with its own
// chosen comparables, combined into a single report.

export interface CmaSubject {
  parcel_id: string
  name: string | null
  comps: string[]
  stats?: Record<string, any>
  county?: string | null
  state?: string | null
}

export interface Cma {
  id: string
  project_id: string
  name: string
  subjects: CmaSubject[]
  criteria?: Record<string, any>
}

export interface CompCandidate {
  id: string
  name: string | null
  total_acres: number | null
  tillable_acres: number | null
  soil_rating: number | null
  price_per_acre: number | null
  sale_price: number | null
  county: string | null
  state: string | null
  auction_date: string | null
  company_name: string | null
  latitude: number | null
  longitude: number | null
  selected: boolean
}

export function createCma(projectId: string, name: string, parcelIds: string[]) {
  return j<Cma>('/api/mapping/cma', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project_id: projectId, name, parcel_ids: parcelIds }),
  })
}

export function listCmas(projectId?: string) {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''
  return j<{ cmas: Cma[] }>(`/api/mapping/cma${qs}`)
}

export function getCma(id: string) {
  return j<Cma>(`/api/mapping/cma/${id}`)
}

export function cmaCandidates(cmaId: string, parcelId: string, monthsBack = 24) {
  return j<{ comparables: CompCandidate[]; summary: any; criteria: any }>(
    `/api/mapping/cma/${cmaId}/candidates?parcel_id=${encodeURIComponent(parcelId)}`
    + `&months_back=${monthsBack}`)
}

export function setCmaComps(cmaId: string, parcelId: string, comps: string[]) {
  return j<{ ok: true; comps: number }>(
    `/api/mapping/cma/${cmaId}/subjects/${encodeURIComponent(parcelId)}/comps`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comps }),
    })
}

export function updateCma(id: string, patch: { name?: string; archived?: boolean; parcel_ids?: string[] }) {
  return j<{ ok: true }>(`/api/mapping/cma/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
}

export function queueCmaReport(cmaId: string) {
  return j<{ id: string; kind: string; status: string }>('/api/mapping/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'cma', cma_id: cmaId }),
  })
}

// ── Saved tract detail (slide-out panel on the Explore map) ────────
// Owner 11/2: tapping a saved tract opens a panel like Tract Details.
// Every field is optional on the client: the panel renders whatever the
// API sent and leaves the rest out.

export interface SavedTractSoil {
  name: string
  acres: number | null
  rating: number | null
  pct_of_tillable: number | null
}

export interface SavedTractDetail {
  id: string
  name: string | null
  /** The farm's first project (back-compat). */
  project?: { id: string; name: string | null } | null
  /** v2: every project this farm is in (the chips on its panel). */
  projects?: FarmProjectRef[] | null
  project_tract_count?: number | null
  county?: string | null
  state?: string | null
  acres?: number | null
  tillable_acres?: number | null
  pasture_acres?: number | null
  timber_acres?: number | null
  water_acres?: number | null
  other_acres?: number | null
  unclassified_acres?: number | null
  soil?: {
    rating: number | null
    rating_type: string | null
    breakdown?: SavedTractSoil[] | null
  } | null
  centroid?: { lat: number; lng: number } | null
  bbox?: [[number, number], [number, number]] | null
  boundary?: any
  tillable_polygon?: any
  source_parcels?: { ll_uuid: string; owner: string | null; acres: number | null; parcelnumb: string | null }[] | null
  /** The server's figures for this tract (owner 11/19) — read through
   *  src/lib/parcelFigures.ts savedTractFigures, never recomputed. */
  figures?: import('@/lib/parcelFigures').ServerParcelFigures | null
  created_at?: string
  updated_at?: string
}

export function getSavedTractDetail(id: string) {
  return j<SavedTractDetail>(`/api/mapping/parcels/${encodeURIComponent(id)}/detail`)
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const reportListFor = (target: ReportTarget) => listReports(
  target.parcelId ? { parcelId: target.parcelId } : target.projectId ? { projectId: target.projectId } : {})

/** Queue a report so a dropped connection can never lose it or build it
 *  twice (owner 12/7: "it needs to always work" — a user got "4 of 5 done"
 *  although the server had built all five). If the answer to the request is
 *  lost, look for the row the server may have made anyway before asking
 *  again. Real answers from the server (a plan limit, "already 4 building")
 *  pass straight through. */
export async function queueReportSafely(
  target: ReportTarget, kind: ReportKind, params: Record<string, any> = {},
): Promise<{ id: string; kind: string; status: string }> {
  let known: Set<string> | null = null
  try { known = new Set(((await reportListFor(target)).reports || []).map((r) => r.id)) } catch { /* decided below */ }
  let last: any = null
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await pause(2000 * attempt)
    try {
      return await queueReport(target, kind, params)
    } catch (e: any) {
      if (e?.message !== SLOW_MSG) throw e
      last = e
      // Without the "before" list a retry could build it twice — stop here.
      if (!known) throw e
      try {
        const made = ((await reportListFor(target)).reports || [])
          .find((r) => r.kind === kind && !known!.has(r.id) && r.status !== 'failed')
        if (made) return { id: made.id, kind: made.kind, status: made.status }
      } catch { /* still offline — the next attempt waits longer */ }
    }
  }
  throw last
}

/** Queue one report, wait for the worker, then download it. Lives outside
 *  any component so a download the user asked for still lands if they
 *  close the panel while it builds (~5 min cap, polled every 3 s). A check
 *  or a download that fails on the connection is simply tried again. */
export async function queueAndDownloadReport(
  target: ReportTarget,
  kind: ReportKind,
  projectName: string | null | undefined,
  params: Record<string, any> = {},
): Promise<void> {
  await queueAndFinishReport(target, kind, params, (id) => downloadReport(id, reportFilename(projectName, kind)))
}

async function queueAndFinishReport<T>(
  target: ReportTarget,
  kind: ReportKind,
  params: Record<string, any>,
  finish: (id: string) => Promise<T>,
): Promise<T> {
  const id = await queueAndAwaitBuilt(target, kind, params)
  for (let attempt = 0; ; attempt++) {
    try {
      return await finish(id)
    } catch (e) {
      if (attempt >= 3) throw e
      await pause(2000 * (attempt + 1))
    }
  }
}

/** Queue one report and resolve with its id once it is BUILT and ready —
 *  nothing is downloaded. The Reports panel's batch frees the report's slot
 *  here and fetches the PDF on its own (owner 12/26). */
export async function queueAndAwaitBuilt(
  target: ReportTarget,
  kind: ReportKind,
  params: Record<string, any> = {},
): Promise<string> {
  const q = await queueReportSafely(target, kind, params)
  // Never given up for being slow (owner 12/28): the SAME report is checked
  // until it is built or really ends — every 3 s, then every 15 s after five
  // minutes, for up to an hour (lib/reportWait). A dropped check is simply
  // checked again; the report is still there on the server.
  const started = Date.now()
  while (reportStillWaiting(Date.now() - started)) {
    await pause(reportPollDelayMs(Date.now() - started, 3000))
    // A tract/parcel report belongs to no farm or project: it is in the
    // caller's own unfiltered list.
    let reports: ReportRow[]
    try {
      reports = (await reportListFor(target)).reports || []
    } catch (e: any) {
      // Signed out / no report access: stop now (12/28) — fetchWithAuth
      // sends a truly signed-out person to /signin; 403 opens the upgrade.
      const stop = typeof e?.status === 'number' && e.status !== 404 ? reportPollStop(e.status) : null
      if (stop) {
        if (stop === 'upgrade') openReportUpgrade()
        throw Object.assign(new Error(reportStopText(stop)), { status: e.status })
      }
      continue
    }
    const row = reports.find((r) => r.id === q.id)
    if (!row) throw new Error(REPORT_ENDED_TEXT)
    if (row.status === 'failed') throw new Error(reportErrorText(row.error))
    if (row.status === 'done' && row.ready) return row.id
  }
  // Past the hour: a Map It report has no list a customer can open later, so
  // the page says plainly it did not finish (the app says the same).
  throw new Error(REPORT_ENDED_TEXT)
}

// ── Saved reports (owner 2026-11-03) ───────────────────────────────────
// A report saved as its recipe (subject + item ids + notes), never figures
// or a PDF. Every emailed/downloaded comp report is saved automatically by
// the API; the panel's Save button saves one explicitly.
export interface SavedReportItem {
  source: 'tract' | 'parcel' | 'saved'
  tract_id?: string | null
  ll_uuid?: string | null
  cm_id?: string | null
  county?: string | null
  state?: string | null
  notes?: string | null
  latitude?: number | null
  longitude?: number | null
  sale_price?: number | null
  total_acres?: number | null
  price_per_acre?: number | null
}
export interface SavedReportRow {
  id: string
  user_id: string
  kind: string
  name: string
  subject: Record<string, any>
  items: SavedReportItem[]
  /** Stored at save time: sales, priced, total_acres, avg_price_per_acre (acre-weighted). */
  summary?: { sales?: number; priced?: number; total_acres?: number | null; avg_price_per_acre?: number | null }
  item_count: number
  parcel_id: string | null
  project_id: string | null
  created_at: string | null
  updated_at: string | null
  last_opened_at: string | null
  mine?: boolean
}
export function listSavedReports(opts: { parcelId?: string } = {}) {
  const s = opts.parcelId ? `?parcel_id=${encodeURIComponent(opts.parcelId)}` : ''
  return j<{ reports: SavedReportRow[] }>(`/api/mapping/saved-reports${s}`)
}
export function getSavedReport(id: string) {
  return j<{ report: SavedReportRow; tracts: any[] }>(`/api/mapping/saved-reports/${encodeURIComponent(id)}`)
}
export function saveReport(body: { name?: string | null; subject: Record<string, any>; items: SavedReportItem[] }) {
  return j<{ report: SavedReportRow }>('/api/mapping/saved-reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}
export function renameSavedReport(id: string, name: string) {
  return j<{ report: SavedReportRow }>(`/api/mapping/saved-reports/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
  })
}
export function deleteSavedReport(id: string) {
  return j<{ ok: boolean }>(`/api/mapping/saved-reports/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

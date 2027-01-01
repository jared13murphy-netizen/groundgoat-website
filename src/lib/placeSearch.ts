/**
 * Places (owner 12/30): where the map goes when a kind is chosen, and the
 * search box on top of the Places panel. The app's src/utils/placeSearch.js
 * holds the same rules. Import-free of the app's own `@/` names (node runs the tests directly).
 */
// @ts-ignore — .ts so node runs the tests directly
import { PLACE_CATS, PLACE_GROUPS, placeAddressLine, type PlacesChoice } from './places.ts'
// @ts-ignore — .ts so node runs the tests directly
import { fmtMiles } from './numberFormat.ts'
// @ts-ignore — .ts so node runs the tests directly
import { keepTrying, noAnswer } from './keepTrying.ts'

type LngLat = [number, number]

// ── Choosing a kind ──────────────────────────────────────────────────────
/** Close enough to see a town's places: a map already here or closer is left alone. */
export const TOWN_ZOOM = 12.5
/** A fix this old is still where the person is; a new one gets this long. */
export const FIX_MAX_AGE_MS = 120_000
export const FIX_BUDGET_MS = 4_000

/** Where to go for a choice, or null = stay. No location: the middle of the map, closer. */
export function townView(choice: PlacesChoice, at: { zoom: number; center: LngLat }, me: LngLat | null): { center: LngLat; zoom: number } | null {
  return choice === 'none' || !(at.zoom < TOWN_ZOOM) ? null : { center: me ?? at.center, zoom: TOWN_ZOOM }
}

/** What the browser offers; a stand-in in the tests. */
export interface Locator {
  geolocation?: Pick<Geolocation, 'getCurrentPosition'>
  permissions?: { query: (d: { name: 'geolocation' }) => Promise<{ state: string }> }
}
/** Remembers that this browser was asked, and whether it said yes: a question closed without an answer is not put again. */
const ASKED = 'gg_places_location'

/** The person's [lng, lat], or null (not allowed, off, or too slow): never an error.
 *  `ask` false = only when it is already allowed. The browser asks once at most. */
export async function whereAmI(nav: Locator, store: Pick<Storage, 'getItem' | 'setItem'> | null, ask: boolean, budgetMs = FIX_BUDGET_MS): Promise<LngLat | null> {
  try {
    if (!nav.geolocation) return null
    const before = store?.getItem(ASKED) ?? null
    const state = nav.permissions ? (await nav.permissions.query({ name: 'geolocation' }).catch(() => null))?.state : undefined
    const allowed = state === 'granted' || (state === undefined && before === 'yes')
    if (state === 'denied' || (!allowed && (!ask || before))) return null
    if (!allowed) store?.setItem(ASKED, 'asked')
    // The browser's own time limit starts once the person has answered.
    return await new Promise<LngLat | null>((resolve) => nav.geolocation!.getCurrentPosition(
      (p) => { store?.setItem(ASKED, 'yes'); resolve([p.coords.longitude, p.coords.latitude]) },
      () => resolve(null), { maximumAge: FIX_MAX_AGE_MS, timeout: budgetMs },
    ))
  } catch { return null }
}

// ── The search box ───────────────────────────────────────────────────────
/** The box is there only when the server says so (GET /api/regrid/config
 *  `places_search`), so the pins can go live before the search data does. */
export const placesSearchOn = (config: unknown): boolean => (config as { places_search?: unknown } | null | undefined)?.places_search === true
export const SEARCH_MIN = 2
export const SEARCH_WAIT_MS = 250
/** Under the box when Return or the button gave nothing (`unfound`): about the search, not our data. */
export const SEARCH_HINT = 'Check the spelling, or use a shorter name.'
/** How close the map goes: to a place, to an address, and to a town without a box. */
export const SEARCH_ZOOM = { place: 15, address: 16, area: 12 }

type Box = [number, number, number, number]
/** One entry of GET /api/places/search. */
export interface SearchHit {
  type: 'place' | 'address' | 'town' | 'county' | 'zip' | 'state' | 'category' | 'coordinate'
  label: string; lat: number | null; lng: number | null
  kind?: string | null; address?: string | null; city?: string | null; distance_miles?: number | null
  /** [west, south, east, north], for a town, county, zip or state. */
  bbox?: Box | null
  /** Shown in place of what was typed. */
  fallback?: boolean
}
export interface PlaceQuery { q: string; lat: number | null; lng: number | null; limit: number; submit: boolean }
interface RowBase { key: string; cat: string; title: string; where: string; distance: string | null }
export interface PinRow extends RowBase { does: 'pin'; at: LngLat; zoom: number; type: string; name: string; street: string; city: string }
export interface AreaRow extends RowBase { does: 'area'; at: LngLat | null; box: Box | null; fallback?: boolean }
export interface KindRow extends RowBase { does: 'kind'; choice: PlacesChoice }
export type SearchRow = PinRow | AreaRow | KindRow
/** What the box shows: `rows` null = nothing to show (the grid of kinds stays). */
export interface SearchState { rows: SearchRow[] | null; busy: boolean; waiting: boolean; unfound: boolean }
export const SEARCH_IDLE: SearchState = { rows: null, busy: false, waiting: false, unfound: false }

/** The address asked for. */
export function placeSearchPath({ q, lat, lng, limit, submit }: PlaceQuery): string {
  const query = new URLSearchParams({ q, limit: String(limit) })
  if (lat != null && lng != null) { query.set('lat', lat.toFixed(5)); query.set('lng', lng.toFixed(5)) } // num-ok: a request, not shown
  if (submit) query.set('submit', 'true')
  return `/api/places/search?${query}`
}

/** The server showed a town, county or state in place of what was typed: the map says the
 *  row's words until the next search or ×. `fallback` says so; the wording test is for a
 *  server that does not send it ("“x” not found, …", "Couldn't pin “x” on the map, …"). */
export const fallbackNote = (row: SearchRow): string | null =>
  (row.does === 'area' && (row.fallback || /not found|^Couldn.t pin /.test(row.title)) ? row.title : null)

/** Towns, counties, ZIPs and states: the map shows the whole of it, no pin. */
const AREAS: Record<string, string> = { town: 'Town', county: 'County', zip: 'ZIP Code', state: 'State' }
const finite = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const boxOf = (b: unknown): Box | null => {
  const [w, s, e, n] = Array.isArray(b) && b.length === 4 ? b.map(finite) : []
  return w != null && s != null && e != null && n != null && w <= e && s <= n && s >= -90 && n <= 90 ? [w, s, e, n] : null
}

/**
 * One answer of GET /api/places/search as a row, in the server's order; null when nothing
 * can be done with it. `does`: 'pin' (place, address, coordinate), 'area' (town, county,
 * zip, state; `box` [west, south, east, north] or null) or 'kind' (a category: `choice`).
 * `kind` is a key of the Places grid (backend places_search.py) or a `cat` of the files.
 */
export function searchRow(r: Partial<SearchHit> | null | undefined, i = 0): SearchRow | null {
  if (!r) return null
  const { type = '', label, address, city, kind } = r
  const lng = finite(r.lng), lat = finite(r.lat)
  const at: LngLat | null = lng != null && lat != null && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? [lng, lat] : null
  const text = String(label || '').trim()
  const miles = finite(r.distance_miles)
  const row = { key: `${type}:${i}`, at, distance: miles == null ? null : `${fmtMiles(Math.max(miles, 0.1))} mi` }
  if (type === 'category') {
    const choice: PlacesChoice | undefined = kind === 'all' ? 'all' : (PLACE_GROUPS.find((g) => g.key === kind)?.key || PLACE_CATS.find((c) => c.cat === kind)?.group)
    if (!choice) return null
    const cat = PLACE_CATS.find((c) => c.cat === kind) || PLACE_CATS.find((c) => c.group === choice)
    return { ...row, does: 'kind', choice, cat: cat?.cat || 'area', title: text || cat?.label || 'Places', where: '', distance: null }
  }
  if (AREAS[type]) {
    const box = boxOf(r.bbox)
    return text && (box || at) ? { ...row, does: 'area', box, cat: 'area', title: text, where: AREAS[type], ...(r.fallback === true ? { fallback: true } : {}) } : null
  }
  if (!at) return null
  if (type === 'place') {
    // A grid key says no more than its group ("Medical" may be a clinic), so its label is the group's.
    const group = PLACE_GROUPS.find((g) => g.key === kind)
    const cat = PLACE_CATS.find((c) => c.cat === kind) || PLACE_CATS.find((c) => c.group === group?.key)
    const what = group?.label || cat?.label || 'Place'
    const where = placeAddressLine({ street: address, city })
    return { ...row, at, does: 'pin', zoom: SEARCH_ZOOM.place, cat: cat?.cat || 'address', type: what, name: text, street: address || '', city: city || '',
      title: text || what, where: where || what }
  }
  if (type !== 'address' && type !== 'coordinate') return null
  // The title is the address itself. A label that says anything else (an owner's name) is never shown.
  const street = type === 'address' ? String(address || '').trim() : ''
  const title = !street || text.toLowerCase().startsWith(street.toLowerCase()) ? text : street
  const what = type === 'address' ? 'Address' : 'Map Point'
  return title ? { ...row, at, does: 'pin', zoom: SEARCH_ZOOM.address, cat: 'address', type: what, name: title, street: '', city: '', title, where: what } : null
}

/** The chosen place or address as a pin of its own: it has every field a pop-up needs. */
export const foundPlace = ({ key, cat, at, type, name, street, city }: PinRow): GeoJSON.Feature<GeoJSON.Point> => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: at },
  properties: { id: key, cat, type, name, street, city, lat: at[1], lng: at[0], found: true },
})

/**
 * The box's own logic: type() asks once the typing rests, submit() at once, and
 * only the newest question is ever answered. A lost connection is waited out.
 * submit() without a chosen row takes the server's best: onBest(row). It is always asked with
 * `submit`, also when the typing's rows are in: only then does the server look up street addresses.
 * origin() → [lng, lat] or null, whatever is known right now.
 */
export function createPlaceSearch({ ask, origin, onChange, onBest, waitMs = SEARCH_WAIT_MS, retry = keepTrying }: {
  ask: (q: PlaceQuery, signal: AbortSignal) => Promise<SearchHit[]>
  origin: () => LngLat | null
  onChange: (s: SearchState) => void
  onBest?: (row: SearchRow) => void
  waitMs?: number
  retry?: typeof keepTrying
}) {
  let state = SEARCH_IDLE
  let turn: AbortController | null = null // the question being asked
  let timer: ReturnType<typeof setTimeout> | undefined
  let asked: string | null = null // its words, or those of the rows now shown
  let best = false // submitted: its first row will be taken
  let shownFor = '' // the words the rows now shown answered
  const set = (next: Partial<SearchState>) => { state = { ...state, ...next }; onChange(state) }
  const stop = () => { clearTimeout(timer); turn?.abort(); turn = null; asked = null; best = false; }
  const run = async (q: string, take: boolean) => {
    stop()
    const mine = new AbortController()
    turn = mine
    asked = q
    best = take
    set({ busy: true, waiting: false, unfound: false })
    let rows: SearchRow[] = []
    // A busy answer from our server (503) is asked again without a word: the
    // line is only for a question that got no answer at all.
    let lost = false
    try {
      const at = origin()
      const list = await retry(async () => {
        try { return await ask({ q, lat: at ? at[1] : null, lng: at ? at[0] : null, limit: 10, submit: take }, mine.signal) }
        catch (e) { lost = noAnswer(e); throw e }
      }, { alive: () => turn === mine, onWaiting: () => { if (turn === mine) set({ waiting: lost }); } })
      rows = (Array.isArray(list) ? list : []).map(searchRow).filter((r): r is SearchRow => !!r)
    } catch { /* stopped, or refused: no rows */ }
    if (turn !== mine) return
    turn = null
    const go = best && rows[0]
    best = false
    // Nothing for more of the same words (the server may not have read it all in time): what
    // was shown stays. Otherwise the kinds come back. Never a word about finding nothing.
    const more = !!state.rows && q.toLowerCase().startsWith(shownFor)
    if (rows.length) shownFor = q.toLowerCase()
    set({ rows: rows.length ? rows : more ? state.rows : null, busy: false, waiting: false, unfound: take && !rows.length })
    if (go) onBest?.(go)
  }
  const words = (text: string) => text.trim()
  return {
    type(text: string) {
      const q = words(text)
      if (q === asked) return // a space more: the same question
      stop()
      if (q.length < SEARCH_MIN) { set(SEARCH_IDLE); return; }
      set({ busy: true, waiting: false, unfound: false })
      timer = setTimeout(() => run(q, false), waitMs)
    },
    submit(text: string) {
      const q = words(text)
      if (q.length < SEARCH_MIN) return
      if (q === asked && best) return // on its way
      void run(q, true)
    },
    stop() { stop(); state = SEARCH_IDLE; },
  }
}

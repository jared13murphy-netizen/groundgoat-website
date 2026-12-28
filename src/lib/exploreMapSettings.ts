/**
 * Saved Explore map switches (owner 12/24): "when a user turns things on or
 * off, I want it to save so that everytime they go to the explore map, then
 * it shows their last saved settings. But I want to keep the app settings
 * and website settings separated."
 *
 * The website's copy lives on our server at
 *   GET / PUT /api/users/me/map-settings/web
 * (the app uses .../app; the two never touch each other). A copy is kept in
 * this browser too, per signed-in person, so the map opens in the right state
 * at once; the server's answer then wins unless the person already changed
 * something. A failed server call changes nothing on screen.
 *
 * Import-free (node runs the tests directly).
 *
 * THE KEYS (the mobile app mirrors these names for its own copy):
 *   showParcels    bool  parcel boundary lines, fills and their labels   default true
 *   showSales      bool  parcel sale dots + the pink tract boundaries    default true
 *   showPlaces     bool  fuel, food, sale barns, boat ramps, …           default false
 *   showLabels     bool  "Show labels" (parcel and tract text)           default true
 *   showSavedMaps  bool  "Show My Saved Maps"                            default true
 *   showMyPins     bool  "My Pins"                                       default true
 *   showElevators  bool  "Grain Elevators"                               default true
 *   baseOverlay    str   the one Soil / crop / rain layer: 'none' or one
 *                        of BASE_OVERLAYS                                default 'none'
 *   overlay_<k>    bool  each stacking Layers overlay, k in
 *                        NATIONAL_OVERLAYS (flood, wetlands, …)          default false
 *   places_<k>     bool  each kind under Show Places, k in
 *                        PLACE_GROUP_KEYS                                default: the
 *                        first seven on, the rest off
 */

export const MAP_SETTINGS_PLATFORM = 'web'
export const MAP_SETTINGS_PATH = `/api/users/me/map-settings/${MAP_SETTINGS_PLATFORM}`
export const MAP_SETTINGS_LOCAL_PREFIX = 'gg_explore_map_settings_web:'
export const MAP_SETTINGS_SAVE_DELAY_MS = 800

export const BASE_OVERLAYS = ['crops', 'csb', 'ssurgo', 'nccpi', 'fsa', 'engine', 'precip', 'slope', 'hel'] as const
export type BaseOverlay = typeof BASE_OVERLAYS[number]

/** = components/map/nationalLayers NATIONAL_OVERLAY_KEYS (a test holds them equal). */
export const NATIONAL_OVERLAYS = [
  'flood', 'wetlands', 'public', 'protected', 'tribal', 'plss', 'grazing', 'airports', 'light',
  'transmission', 'railroads',
] as const
export type NationalOverlay = typeof NATIONAL_OVERLAYS[number]

/** = lib/places PLACE_GROUPS (a test holds them equal). */
export const PLACE_GROUP_KEYS = [
  'fuel', 'food', 'groceries', 'lodging', 'farm_supply', 'sale_barns', 'boat_ramps',
  'hardware', 'banks', 'vets', 'medical', 'community',
] as const
export type PlaceGroupKey = typeof PLACE_GROUP_KEYS[number]
const PLACE_GROUPS_ON: readonly PlaceGroupKey[] = PLACE_GROUP_KEYS.slice(0, 7)

export interface ExploreMapSettings {
  showParcels: boolean
  showSales: boolean
  showPlaces: boolean
  showLabels: boolean
  showSavedMaps: boolean
  showMyPins: boolean
  showElevators: boolean
  baseOverlay: BaseOverlay | null
  overlays: Record<NationalOverlay, boolean>
  places: Record<PlaceGroupKey, boolean>
}

export function defaultMapSettings(): ExploreMapSettings {
  return {
    showParcels: true,
    showSales: true,
    showPlaces: false,
    showLabels: true,
    showSavedMaps: true,
    showMyPins: true,
    showElevators: true,
    baseOverlay: null,
    overlays: Object.fromEntries(NATIONAL_OVERLAYS.map((k) => [k, false])) as Record<NationalOverlay, boolean>,
    places: Object.fromEntries(PLACE_GROUP_KEYS.map((k) => [k, PLACE_GROUPS_ON.includes(k)])) as Record<PlaceGroupKey, boolean>,
  }
}

const BOOL_KEYS = ['showParcels', 'showSales', 'showPlaces', 'showLabels', 'showSavedMaps', 'showMyPins', 'showElevators'] as const

/** The stored object (flat key → bool / string), exactly what is sent. */
export function toStored(s: ExploreMapSettings): Record<string, boolean | string> {
  const out: Record<string, boolean | string> = {}
  for (const k of BOOL_KEYS) out[k] = !!s[k]
  out.baseOverlay = s.baseOverlay ?? 'none'
  for (const k of NATIONAL_OVERLAYS) out[`overlay_${k}`] = !!s.overlays[k]
  for (const k of PLACE_GROUP_KEYS) out[`places_${k}`] = !!s.places[k]
  return out
}

/** A stored object (server or this browser) → settings. Anything missing,
 *  unknown or of the wrong type falls back to the default. */
export function fromStored(raw: unknown, base: ExploreMapSettings = defaultMapSettings()): ExploreMapSettings {
  const out: ExploreMapSettings = { ...base, overlays: { ...base.overlays }, places: { ...base.places } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const r = raw as Record<string, unknown>
  for (const k of BOOL_KEYS) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean
  if (typeof r.baseOverlay === 'string') {
    out.baseOverlay = (BASE_OVERLAYS as readonly string[]).includes(r.baseOverlay) ? r.baseOverlay as BaseOverlay : null
  }
  for (const k of NATIONAL_OVERLAYS) {
    const v = r[`overlay_${k}`]
    if (typeof v === 'boolean') out.overlays[k] = v
  }
  for (const k of PLACE_GROUP_KEYS) {
    const v = r[`places_${k}`]
    if (typeof v === 'boolean') out.places[k] = v
  }
  return out
}

export function sameSettings(a: ExploreMapSettings, b: ExploreMapSettings): boolean {
  return JSON.stringify(toStored(a)) === JSON.stringify(toStored(b))
}

/** The signed-in person's id from the sign-in token (its `sub`), or null.
 *  Only used to keep two people's copies apart in one browser. */
export function userIdFromToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json = typeof atob === 'function'
      ? atob(b64 + '==='.slice((b64.length + 3) % 4))
      : ''
    const sub = JSON.parse(json)?.sub
    return typeof sub === 'string' && sub ? sub : null
  } catch {
    return null
  }
}

type GetItem = (key: string) => string | null

/** The switches the page remembered on this device before 12/24 (one key
 *  each, device-wide). Used when this person has no copy here yet. */
export const LEGACY_KEYS = {
  showLabels: 'gg_map_labels',
  showSavedMaps: 'gg_saved_maps_layer',
  showMyPins: 'gg_my_pins_layer',
  showElevators: 'gg_grain_elevators_layer',
} as const

export function fromLegacy(getItem: GetItem): ExploreMapSettings {
  const s = defaultMapSettings()
  for (const [k, key] of Object.entries(LEGACY_KEYS) as Array<[keyof typeof LEGACY_KEYS, string]>) {
    let v: string | null = null
    try { v = getItem(key) } catch { /* private mode */ }
    if (v === 'off') s[k] = false
  }
  return s
}

/** What the map opens with: this person's copy in this browser, else the
 *  device's old per-switch choices, else the defaults. */
export function loadLocalSettings(userId: string | null, getItem: GetItem): ExploreMapSettings {
  const legacy = fromLegacy(getItem)
  if (!userId) return legacy
  let raw: string | null = null
  try { raw = getItem(MAP_SETTINGS_LOCAL_PREFIX + userId) } catch { /* private mode */ }
  if (!raw) return legacy
  try { return fromStored(JSON.parse(raw), legacy) } catch { return legacy }
}

export function saveLocalSettings(userId: string | null, s: ExploreMapSettings, setItem: (k: string, v: string) => void): void {
  if (!userId) return
  try { setItem(MAP_SETTINGS_LOCAL_PREFIX + userId, JSON.stringify(toStored(s))) } catch { /* private mode / full */ }
}

/**
 * What Show Sales lets the map draw (owner 12/24: "With sales toggled off, no
 * pink dots should be showing" — the same rule as the app).
 *   sales                    parcel sale dots + pink tract boundaries
 *   soldPins                 the pink Sold listing pins (dot, "$/ac · ac"
 *                            label, click). Auction, Listed, Today's Auctions
 *                            and No Sale pins are not sales and always stay.
 *   countyCountCircles       the pink county count circles. Their number adds
 *                            sold parcels and sold tracts, so with Sales off
 *                            they show only when the Status filter itself
 *                            leaves sold out (the number is then all non-sale
 *                            tracts) — never a total that counts hidden sales.
 *   countyCountAddsSaleDots  add the sold-parcel dot_count into that number.
 * Find Comps (its "+" dots are the report) and a live Goat Search show their
 * results whatever the switch says; the saved switch is untouched.
 */
export function deriveSalesVisibility(opts: {
  showSales: boolean
  compMode?: boolean
  searchActive?: boolean
  statusFilter?: readonly string[] | null
}): { sales: boolean; soldPins: boolean; countyCountCircles: boolean; countyCountAddsSaleDots: boolean } {
  const sales = !!opts.showSales || !!opts.compMode || !!opts.searchActive
  const statuses = (Array.isArray(opts.statusFilter) ? opts.statusFilter : [])
    .flatMap((v) => String(v || '').split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean)
  const filterExcludesSold = statuses.length > 0 && !statuses.includes('sold')
  return { sales, soldPins: sales, countyCountCircles: sales || filterExcludesSold, countyCountAddsSaleDots: sales }
}

/** A tract pin's status is Sold (pink) — the pins Show Sales off hides. */
export function isSoldPinStatus(status: string | null | undefined): boolean {
  return String(status || '').trim().toLowerCase() === 'sold'
}

/** The server's answer to GET → settings to apply, or null when there is
 *  nothing saved (or the answer is not one we understand). */
export function settingsFromServer(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object') return null
  const s = (body as any).settings
  if (!s || typeof s !== 'object' || Array.isArray(s) || !Object.keys(s).length) return null
  return s as Record<string, unknown>
}

// ── Sync with the server ─────────────────────────────────────────────────
export interface SyncDeps {
  /** fetchWithAuth bound to our server's address. */
  request: (path: string, init?: { method?: string; body?: string; headers?: Record<string, string>; keepalive?: boolean }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (t: unknown) => void
  /** Apply settings the server had (only when the person changed nothing yet). */
  apply: (s: ExploreMapSettings) => void
  /** Keep this browser's copy. */
  storeLocal: (s: ExploreMapSettings) => void
}

export interface SettingsSync {
  /** Ask the server once, at open. Never throws, never reports. */
  load: (current: ExploreMapSettings) => Promise<void>
  /** The person changed something: keep it here at once, send it shortly. */
  changed: (s: ExploreMapSettings) => void
  /** Send what is waiting now (page hidden / closing). */
  flush: () => void
  /** Stop: no more requests; anything waiting is sent first. */
  stop: () => void
}

export function createSettingsSync(deps: SyncDeps): SettingsSync {
  let touched = false
  let stopped = false
  let pending: ExploreMapSettings | null = null
  let lastSent: string | null = null
  let timer: unknown = null

  const send = (s: ExploreMapSettings, keepalive = false) => {
    const body = JSON.stringify({ settings: toStored(s) })
    if (body === lastSent) return
    lastSent = body
    deps.request(MAP_SETTINGS_PATH, {
      method: 'PUT', body, headers: { 'Content-Type': 'application/json' }, ...(keepalive ? { keepalive: true } : {}),
    }).then((r) => { if (!r.ok && lastSent === body) lastSent = null })
      .catch(() => { if (lastSent === body) lastSent = null })
  }
  const flush = (keepalive = false) => {
    if (timer != null) { deps.clearTimer(timer); timer = null }
    const s = pending
    pending = null
    if (s) send(s, keepalive)
  }

  return {
    async load(current) {
      try {
        const r = await deps.request(MAP_SETTINGS_PATH)
        if (stopped || touched || !r.ok) return
        const saved = settingsFromServer(await r.json())
        if (stopped || touched || !saved) return
        const next = fromStored(saved, defaultMapSettings())
        lastSent = JSON.stringify({ settings: toStored(next) })
        deps.storeLocal(next)
        if (!sameSettings(next, current)) deps.apply(next)
      } catch { /* the map keeps this browser's copy */ }
    },
    changed(s) {
      if (stopped) return
      touched = true
      deps.storeLocal(s)
      pending = s
      if (timer != null) deps.clearTimer(timer)
      timer = deps.setTimer(() => { timer = null; flush() }, MAP_SETTINGS_SAVE_DELAY_MS)
    },
    flush() { flush(true) },
    stop() { if (!stopped) { flush(true); stopped = true } },
  }
}

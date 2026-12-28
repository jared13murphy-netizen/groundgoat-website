// Saved Explore map switches (owner 12/24). node src/lib/exploreMapSettings.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PLACE_GROUP_KEYS, MAP_SETTINGS_PATH, MAP_SETTINGS_LOCAL_PREFIX, MAP_SETTINGS_SAVE_DELAY_MS, NATIONAL_OVERLAYS, BASE_OVERLAYS,
  defaultMapSettings, toStored, fromStored, sameSettings, userIdFromToken, fromLegacy, loadLocalSettings,
  saveLocalSettings, settingsFromServer, createSettingsSync, LEGACY_KEYS,
  deriveSalesVisibility, isSoldPinStatus,
  type ExploreMapSettings,
} from './exploreMapSettings.ts'
import { relaySitePath } from './authRelay.ts'
import { PLACE_GROUPS } from './places.ts'

// ---- the stored keys (the app mirrors these names) -----------------------------
const d = defaultMapSettings()
assert.deepEqual(toStored(d), {
  showParcels: true, showSales: true, showPlaces: false, showLabels: true, showSavedMaps: true, showMyPins: true, showElevators: true,
  baseOverlay: 'none',
  overlay_flood: false, overlay_wetlands: false, overlay_public: false, overlay_protected: false,
  overlay_tribal: false, overlay_plss: false, overlay_grazing: false, overlay_airports: false,
  overlay_light: false, overlay_transmission: false, overlay_railroads: false,
  places_fuel: true, places_food: true, places_groceries: true, places_lodging: true, places_farm_supply: true,
  places_sale_barns: true, places_boat_ramps: true,
  places_hardware: false, places_banks: false, places_vets: false, places_medical: false, places_community: false,
})
// fits the server's limits: at most 64 keys, keys <= 64 chars, <= 4 KB
{
  const st = toStored({ ...d, baseOverlay: 'precip' })
  assert.ok(Object.keys(st).length <= 64)
  assert.ok(Object.keys(st).every((k) => k.length >= 1 && k.length <= 64))
  assert.ok(JSON.stringify(st).length <= 4096)
  assert.ok(Object.values(st).every((v) => typeof v === 'boolean' || typeof v === 'string'))
}
assert.equal(MAP_SETTINGS_PATH, '/api/users/me/map-settings/web')

// the overlay list is the map's own list
{
  const src = readFileSync(new URL('../components/map/nationalLayers.ts', import.meta.url), 'utf8')
  const m = src.match(/NATIONAL_OVERLAY_KEYS: NationalOverlayKey\[\] = \[([^\]]+)\]/)
  assert.ok(m)
  const keys = [...m![1].matchAll(/'([a-z]+)'/g)].map((x) => x[1])
  assert.deepEqual(keys, [...NATIONAL_OVERLAYS])
  // and the base overlays are the map's BaseOverlayValue
  const lp = readFileSync(new URL('../components/map/LayersPanel.tsx', import.meta.url), 'utf8')
  const bm = lp.match(/export type BaseOverlayValue = ([^\n]+)/)
  assert.ok(bm)
  assert.deepEqual([...bm![1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]), [...BASE_OVERLAYS])
}

assert.deepEqual(PLACE_GROUPS.map((g) => g.key), [...PLACE_GROUP_KEYS])

// ---- reading a stored object -----------------------------------------------------
assert.ok(sameSettings(fromStored(null), d))
assert.ok(sameSettings(fromStored([]), d))
assert.ok(sameSettings(fromStored('x'), d))
{
  const s = fromStored({ showParcels: false, showSales: 'no', baseOverlay: 'nccpi', overlay_flood: true, overlay_bogus: true, extra: 1 })
  assert.equal(s.showParcels, false)
  assert.equal(s.showSales, true)          // wrong type -> default
  assert.equal(s.baseOverlay, 'nccpi')
  assert.equal(s.overlays.flood, true)
  // Show Places: the switch and each kind are kept; the retired layer's key is ignored
  const pl = fromStored({ showPlaces: true, places_food: false, places_banks: true, places_vets: 'yes', overlay_poi: true })
  assert.equal(pl.showPlaces, true)
  assert.equal(pl.places.food, false); assert.equal(pl.places.banks, true); assert.equal(pl.places.vets, false)
  assert.equal(pl.places.fuel, true)
  assert.equal(fromStored({ overlay_poi: true }).showPlaces, false)
  assert.ok(sameSettings(fromStored(toStored(pl)), pl)); assert.ok(!sameSettings(pl, d))
  assert.equal(fromStored({ baseOverlay: 'none' }).baseOverlay, null)
  assert.equal(fromStored({ baseOverlay: 'lava' }).baseOverlay, null)
  // round trip
  assert.ok(sameSettings(fromStored(toStored(s)), s))
}

// ---- who is signed in (only to keep two people's copies apart) ----------------------
{
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  assert.equal(userIdFromToken(`h.${b64({ sub: 'u-1', exp: 1 })}.sig`), 'u-1')
  assert.equal(userIdFromToken(`h.${b64({ sub: 'ab?' })}.s`), 'ab?')
  assert.equal(userIdFromToken(null), null)
  assert.equal(userIdFromToken(''), null)
  assert.equal(userIdFromToken('nodots'), null)
  assert.equal(userIdFromToken('a.!!!.c'), null)
  assert.equal(userIdFromToken(`h.${b64({ nosub: 1 })}.s`), null)
}

// ---- this browser's copy ---------------------------------------------------------
{
  const store = new Map<string, string>()
  const get = (k: string) => store.get(k) ?? null
  const set = (k: string, v: string) => { store.set(k, v) }
  // nothing anywhere -> defaults
  assert.ok(sameSettings(loadLocalSettings('u1', get), d))
  // the old per-switch keys carry over for someone with no copy yet
  store.set(LEGACY_KEYS.showLabels, 'off'); store.set(LEGACY_KEYS.showMyPins, 'off')
  store.set(LEGACY_KEYS.showElevators, 'on')
  const legacy = loadLocalSettings('u1', get)
  assert.equal(legacy.showLabels, false); assert.equal(legacy.showMyPins, false); assert.equal(legacy.showElevators, true)
  assert.equal(legacy.showParcels, true); assert.equal(legacy.showSales, true)
  // signed out: exactly what the page did before (old keys, new switches default on)
  assert.ok(sameSettings(loadLocalSettings(null, get), legacy))
  assert.ok(sameSettings(fromLegacy(() => { throw new Error('private') }), d))
  // a person's own copy wins; another person in the same browser keeps theirs
  saveLocalSettings('u1', { ...d, showSales: false }, set)
  assert.equal(loadLocalSettings('u1', get).showSales, false)
  assert.equal(loadLocalSettings('u2', get).showSales, true)
  assert.ok(store.has(MAP_SETTINGS_LOCAL_PREFIX + 'u1'))
  // signed out never writes
  const before = store.size
  saveLocalSettings(null, d, set)
  assert.equal(store.size, before)
  // a broken copy -> the old keys / defaults, never a throw
  store.set(MAP_SETTINGS_LOCAL_PREFIX + 'u3', '{nope')
  assert.ok(sameSettings(loadLocalSettings('u3', get), legacy))
  // a full / private storage never throws
  saveLocalSettings('u1', d, () => { throw new Error('quota') })
}

// ---- the server's answer ---------------------------------------------------------
assert.equal(settingsFromServer({ platform: 'web', settings: {} }), null)
assert.equal(settingsFromServer(null), null)
assert.equal(settingsFromServer({ settings: [] }), null)
assert.deepEqual(settingsFromServer({ platform: 'web', settings: { showSales: false } }), { showSales: false })

// ---- syncing -------------------------------------------------------------------------
type Req = { path: string; method: string; body?: any; keepalive?: boolean }
function harness(opts: { get?: () => Promise<{ ok: boolean; json: () => Promise<unknown> }>; putOk?: boolean } = {}) {
  const reqs: Req[] = []
  const applied: ExploreMapSettings[] = []
  const local: ExploreMapSettings[] = []
  let timers: Array<{ fn: () => void; ms: number; id: number }> = []
  let nextId = 1
  const sync = createSettingsSync({
    request: async (path, init) => {
      reqs.push({ path, method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : undefined, keepalive: init?.keepalive })
      if ((init?.method || 'GET') === 'GET') {
        return opts.get ? opts.get() : { ok: true, json: async () => ({ platform: 'web', settings: {} }) }
      }
      if (opts.putOk === false) throw new Error('down')
      return { ok: true, json: async () => ({}) }
    },
    setTimer: (fn, ms) => { const id = nextId++; timers.push({ fn, ms, id }); return id },
    clearTimer: (t) => { timers = timers.filter((x) => x.id !== t) },
    apply: (s) => applied.push(s),
    storeLocal: (s) => local.push(s),
  })
  const runTimers = () => { const t = timers; timers = []; for (const x of t) x.fn() }
  return { sync, reqs, applied, local, runTimers, timers: () => timers }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

// nothing saved on the server: nothing applied, nothing sent
{
  const h = harness()
  await h.sync.load(d)
  assert.equal(h.applied.length, 0)
  assert.deepEqual(h.reqs.map((r) => `${r.method} ${r.path}`), [`GET ${MAP_SETTINGS_PATH}`])
}
// the server's copy is applied and kept here, and not sent straight back
{
  const h = harness({ get: async () => ({ ok: true, json: async () => ({ platform: 'web', settings: { showParcels: false } }) }) })
  await h.sync.load(d)
  assert.equal(h.applied.length, 1)
  assert.equal(h.applied[0].showParcels, false)
  assert.equal(h.applied[0].showSales, true)
  assert.equal(h.local.length, 1)
  h.sync.changed(h.applied[0]); h.runTimers(); await tick()
  assert.equal(h.reqs.filter((r) => r.method === 'PUT').length, 0)
}
// same as what is on screen: not re-applied
{
  const h = harness({ get: async () => ({ ok: true, json: async () => ({ settings: toStored(d) }) }) })
  await h.sync.load(d)
  assert.equal(h.applied.length, 0)
}
// a change made before the server answered wins over the server's copy
{
  let release: (v: any) => void = () => {}
  const h = harness({ get: () => new Promise((r) => { release = r }) })
  const p = h.sync.load(d)
  h.sync.changed({ ...d, showSales: false })
  release({ ok: true, json: async () => ({ settings: { showSales: true, showParcels: false } }) })
  await p
  assert.equal(h.applied.length, 0)
  h.runTimers(); await tick()
  const puts = h.reqs.filter((r) => r.method === 'PUT')
  assert.equal(puts.length, 1)
  assert.equal(puts[0].body.settings.showSales, false)
  assert.equal(puts[0].body.settings.showParcels, true)
}
// the server not answering / failing: nothing applied, never a throw
for (const get of [
  async () => { throw new Error('offline') },
  async () => ({ ok: false, json: async () => ({}) }),
  async () => ({ ok: true, json: async () => { throw new Error('bad json') } }),
] as const) {
  const h = harness({ get: get as any })
  await h.sync.load(d)
  assert.equal(h.applied.length, 0)
}
// many quick changes: kept here each time, ONE request with the last one
{
  const h = harness()
  await h.sync.load(d)
  h.sync.changed({ ...d, showSales: false })
  h.sync.changed({ ...d, showSales: false, showParcels: false })
  h.sync.changed({ ...d, showParcels: false })
  assert.equal(h.local.length, 3)
  assert.equal(h.timers().length, 1)
  assert.equal(h.timers()[0].ms, MAP_SETTINGS_SAVE_DELAY_MS)
  h.runTimers(); await tick()
  const puts = h.reqs.filter((r) => r.method === 'PUT')
  assert.equal(puts.length, 1)
  assert.equal(puts[0].path, MAP_SETTINGS_PATH)
  assert.deepEqual(puts[0].body, { settings: toStored({ ...d, showParcels: false }) })
  // the same settings again are not sent again
  h.sync.changed({ ...d, showParcels: false }); h.runTimers(); await tick()
  assert.equal(h.reqs.filter((r) => r.method === 'PUT').length, 1)
}
// a failed save: no error, and the same settings are sent again on the next change
{
  const h = harness({ putOk: false })
  h.sync.changed({ ...d, showSales: false }); h.runTimers(); await tick()
  h.sync.changed({ ...d, showSales: false }); h.runTimers(); await tick()
  assert.equal(h.reqs.filter((r) => r.method === 'PUT').length, 2)
}
// page hidden / leaving: what is waiting goes at once (keepalive); nothing after stop
{
  const h = harness()
  h.sync.changed({ ...d, showLabels: false })
  h.sync.flush(); await tick()
  const puts = h.reqs.filter((r) => r.method === 'PUT')
  assert.equal(puts.length, 1); assert.equal(puts[0].keepalive, true)
  assert.equal(h.timers().length, 0)
  h.sync.changed({ ...d, showElevators: false })
  h.sync.stop(); await tick()
  assert.equal(h.reqs.filter((r) => r.method === 'PUT').length, 2)
  h.sync.changed({ ...d }); h.runTimers(); await tick()
  assert.equal(h.reqs.filter((r) => r.method === 'PUT').length, 2)
  await h.sync.load(d)
}

// ---- Show Sales: what it lets the map draw (owner 12/24, same rule as the app) ------
{
  const off = deriveSalesVisibility({ showSales: false })
  assert.deepEqual(off, { sales: false, soldPins: false, countyCountCircles: false, countyCountAddsSaleDots: false })
  const on = deriveSalesVisibility({ showSales: true })
  assert.deepEqual(on, { sales: true, soldPins: true, countyCountCircles: true, countyCountAddsSaleDots: true })
  // Find Comps and a live Goat Search keep their sold results (switch untouched)
  assert.equal(deriveSalesVisibility({ showSales: false, compMode: true }).soldPins, true)
  assert.equal(deriveSalesVisibility({ showSales: false, searchActive: true }).soldPins, true)
  assert.equal(deriveSalesVisibility({ showSales: false, searchActive: true }).countyCountAddsSaleDots, true)
  // county circles with Sales off: only when the Status filter leaves sold out
  const circles = (statusFilter: string[]) => deriveSalesVisibility({ showSales: false, statusFilter }).countyCountCircles
  assert.equal(circles([]), false, 'all statuses = counts sold')
  assert.equal(circles(['sold']), false)
  assert.equal(circles(['listed', 'sold']), false)
  assert.equal(circles(['listed']), true)
  assert.equal(circles(['auction,live,pending']), true)
  assert.equal(deriveSalesVisibility({ showSales: false, statusFilter: ['listed'] }).countyCountAddsSaleDots, false)
  // only Sold pins are sales
  assert.equal(isSoldPinStatus('sold'), true)
  assert.equal(isSoldPinStatus('Sold'), true)
  for (const st of ['auction', 'listed', 'active', 'pending', 'live', 'no_sale', '', null, undefined]) {
    assert.equal(isSoldPinStatus(st), false, String(st))
  }
}

// ---- the requests go through the website's own route --------------------------------
assert.equal(relaySitePath('api', MAP_SETTINGS_PATH, 'GET'), '/api/relay/users/me/map-settings/web')
assert.equal(relaySitePath('api', MAP_SETTINGS_PATH, 'PUT'), '/api/relay/users/me/map-settings/web')

// ---- the Explore map uses all of it (source checks) -------------------------------
{
  const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
  // the two switches, in My Maps -> Show on Map, same switch look as the others
  assert.ok(src.includes("label: 'Show Parcels'") && src.includes("label: 'Show Sales'"))
  assert.ok(src.includes('data-testid={`mymaps-show-${row.id}`}'))
  assert.ok(src.indexOf("label: 'Show Parcels'") > src.indexOf('<MyMapsSectionLabel>Show on Map</MyMapsSectionLabel>'))
  // every switch opens from the saved copy
  for (const k of ['showParcels', 'showSales', 'showPlaces', 'showLabels', 'showMyPins', 'showElevators', 'baseOverlay']) {
    assert.ok(src.includes(`initialMapSettings.${k}`), k)
  }
  assert.ok(src.includes('initialMapSettings.overlays[k]'))
  assert.ok(src.includes('savedMapsPrefRef = useRef(initialMapSettings.showSavedMaps)'))
  // signed out: no requests
  assert.ok(/if \(!mapSettingsUser\) return\s+(\/\/[^\n]*\s+)*const stillThem[^\n]*\s+const sync = createSettingsSync/.test(src))
  // sales off: dots hidden, pink tract outlines hidden, no fetch on pans
  assert.ok(src.includes('|| nameDotsOn || !salesShown'))
  assert.ok(src.includes('ownerSearchActiveRef.current || !salesShownRef.current'))
  assert.ok(src.includes("const polyVis = (nameDotsOn || !salesShown) ? 'none' : 'visible'"))
  assert.ok(src.includes('    if (!salesShownRef.current) return\n'))
  // parcels off: fill, lines, hover and labels
  assert.ok(src.includes("for (const kind of ['fill', 'line', 'hover'] as const)"))
  assert.ok(src.includes('labelLayerVisibility(labelsOnRef.current, parcelsShownRef.current)'))
  // modes that need parcels show them (switch untouched): Find Comps, Map It / tract editor, Choose Parcel
  assert.ok(src.includes('const parcelsShown = showParcels || !!subjectTractId || !!mappingMode || chooseArmed'))
  // a live Goat Search shows its sale dots + pink boundaries; Find Comps always
  assert.ok(src.includes('const salesShown = deriveSalesVisibility({ showSales, compMode: !!subjectTractId, searchActive: searchActive || chatSearching }).sales'))
  // sales off: pink Sold listing pins dropped from the pin data (dot, label, click together)
  assert.ok(src.includes('if (!soldPinsOn && isSoldPinStatus(derivePinStatus(t.sale_status, t.listing_type))) return false'))
  assert.ok(src.includes('}, [tracts, todayTracts, subjectTractId, soldPinsOn])'))
  assert.ok(src.includes('statusFilter: appliedFilters.statuses,'))
  // sales off: county count circles never count hidden sales
  assert.ok(src.includes('if (!salesVis.countyCountCircles) return EMPTY_FC'))
  // no special "hidden sales" message or one-off download any more
  assert.ok(!src.includes('HIDDEN_SALES_MESSAGE') && !src.includes('Show Sales is off'))
  // staff parcel overlay follows Show Parcels
  assert.ok(src.includes('/^admin-parcel-(fill|line)-[a-z]{2}$/'))
  assert.ok((src.match(/labelLayerVisibility\(labelsOnRef\.current, parcelsShownRef\.current\)/g) || []).length === 2)
  // the copy is always the CURRENT token's person; nothing is sent or kept for anyone else
  assert.ok(src.includes("window.addEventListener('focus', check)"))
  assert.ok(src.includes('const stillThem = () => readMapSettingsUser() === mapSettingsUser'))
  assert.ok(src.includes(': Promise.resolve({ ok: false, json: async () => null })'))
}

console.log('exploreMapSettings: all passed')

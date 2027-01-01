// Places: where the map goes for a choice, and the search box. node src/lib/placeSearch.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { keepTrying, askAgainIfBusy } from './keepTrying.ts'
import { fallbackNote, SEARCH_IDLE, TOWN_ZOOM, createPlaceSearch, SEARCH_HINT, foundPlace, placeSearchPath, searchRow, townView, whereAmI, placesSearchOn } from './placeSearch.ts'

// ── the map for a choice (= the app's test)
const far = { zoom: 8, center: [-93, 42] as [number, number] }
assert.deepEqual(townView('all', far, [-91, 40]), { center: [-91, 40], zoom: 12.5 })
assert.deepEqual(townView('food', far, null), { center: [-93, 42], zoom: 12.5 }) // no location: closer, where the map is
assert.equal(townView('none', far, [-91, 40]), null) // Hide Places never moves the map
for (const zoom of [TOWN_ZOOM, 16]) assert.equal(townView('all', { ...far, zoom }, [-91, 40]), null) // already looking at something

// ── where the person is
const browser = (state: string | null, answer: [number, number] | null = [-91, 40]) => {
  const kept: Record<string, string> = {}; let asks = 0, options: any
  const nav: any = {
    ...(state ? { permissions: { query: async () => ({ state }) } } : {}),
    geolocation: { getCurrentPosition: (ok: any, no: any, o: any) => { asks++; options = o; if (answer) ok({ coords: { longitude: answer[0], latitude: answer[1] } }); else no({}) } },
  }
  return { nav, store: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v } }, get asks() { return asks }, get options() { return options } }
}
let w = browser('granted')
assert.deepEqual(await whereAmI(w.nav, w.store, false), [-91, 40]); assert.deepEqual(w.options, { maximumAge: 120000, timeout: 4000 })
w = browser('prompt')
assert.equal(await whereAmI(w.nav, w.store, false), null); assert.equal(w.asks, 0) // the search box and the pop-up never ask
assert.deepEqual(await whereAmI(w.nav, w.store, true), [-91, 40])
w = browser('prompt', null) // closed without an answer
assert.equal(await whereAmI(w.nav, w.store, true), null); assert.equal(await whereAmI(w.nav, w.store, true), null); assert.equal(w.asks, 1) // asked once, ever
w = browser('denied'); assert.equal(await whereAmI(w.nav, w.store, true), null); assert.equal(w.asks, 0)
w = browser(null) // a browser that cannot say: remembered
assert.equal(await whereAmI(w.nav, w.store, false), null); await whereAmI(w.nav, w.store, true); assert.deepEqual(await whereAmI(w.nav, w.store, false), [-91, 40])
assert.equal(await whereAmI({}, null, true), null)
assert.equal(placeSearchPath({ q: 'casey & co', lat: 40, lng: -91, limit: 10, submit: true }), '/api/places/search?q=casey+%26+co&limit=10&lat=40.00000&lng=-91.00000&submit=true')
assert.equal(placeSearchPath({ q: 'ab', lat: null, lng: null, limit: 10, submit: false }), '/api/places/search?q=ab&limit=10')

// `any`: the server's answer is checked at run time
const row_ = (r: any): any => searchRow(r);
// ── rows
const school = { type: 'place', label: 'Carthage Middle School', kind: 'school', address: '600 MILLER ST, CARTHAGE', lat: 40.41, lng: -91.13, distance_miles: 2.31 };
// the endpoint's own row (places_search.py _row): grid keys as kinds, the street and the town apart
const shop = { type: 'place', id: 'n1', label: 'Hy-Vee', name: 'Hy-Vee', kind: 'groceries', address: '12 MAIN ST', city: 'Carthage', state: 'IL', zip: '62321', lat: 40.41, lng: -91.13, distance_miles: 1.2, bbox: null };
assert.deepEqual([row_(shop).cat, row_(shop).type, row_(shop).where], ['grocery', 'Groceries', '12 Main St, Carthage']);
for (const [kind, cat, label] of [['banks', 'bank', 'Banks'], ['medical', 'hospital', 'Medical'], ['community', 'school', 'Community'], ['fuel', 'fuel', 'Fuel'], ['place', 'address', 'Place']]) assert.deepEqual([row_({ ...shop, kind }).cat, row_({ ...shop, kind }).type], [cat, label]);
const row = row_(school);
assert.deepEqual([row.does, row.cat, row.title, row.where, row.distance, row.at, row.zoom], ['pin', 'school', 'Carthage Middle School', '600 Miller St, Carthage', '2.3 mi', [-91.13, 40.41], 15]);
assert.equal(row_({ ...school, distance_miles: null }).distance, null); assert.equal(row_({ ...school, distance_miles: 0 }).distance, '0.1 mi');
assert.equal(row_({ ...school, label: '', address: null }).title, 'School'); assert.equal(row_({ ...school, address: null }).where, 'School');
assert.equal(row_({ ...school, kind: 'moon' }).cat, 'address'); // a kind we have no icon for: the neutral pin
for (const bad of [null, {}, { ...school, lat: null }, { ...school, lng: 'x' }, { ...school, lat: 95 }, { ...school, type: 'moon' }]) assert.equal(row_(bad), null);
// an address: its own words are the title, never an owner's name
const home = { type: 'address', label: '123 Main St, Carthage, IL 62321', address: '123 Main St', lat: 40.41, lng: -91.13 };
assert.deepEqual([row_(home).title, row_(home).where, row_(home).cat, row_(home).zoom], ['123 Main St, Carthage, IL 62321', 'Address', 'address', 16]);
assert.equal(row_({ ...home, label: 'SMITH JOHN' }).title, '123 Main St');
assert.ok(!JSON.stringify(foundPlace(row_({ ...home, label: 'SMITH JOHN', owner: 'SMITH JOHN' }))).includes('SMITH'));
assert.equal(row_({ type: 'coordinate', label: '40.41, -91.13', lat: 40.41, lng: -91.13 }).where, 'Map Point');
// a town, county or ZIP: its box, else its middle; no pin
const town = { type: 'town', label: 'Carthage, IL', lat: 40.41, lng: -91.13, bbox: [-91.17, 40.39, -91.09, 40.43] };
assert.deepEqual([row_(town).does, row_(town).box, row_(town).cat, row_(town).where], ['area', town.bbox, 'area', 'Town']);
for (const bbox of [null, [1, 2], [-91, 41, -92, 40], [-91, null, -90, 41]]) { const r = row_({ ...town, bbox }); assert.equal(r.box, null); assert.deepEqual(r.at, [-91.13, 40.41]); }
assert.equal(row_({ ...town, bbox: null, lat: null }), null); assert.deepEqual([row_({ ...town, type: 'state', label: 'Illinois' }).does, row_({ ...town, type: 'state' }).where], ['area', 'State']); assert.equal(row_({ ...town, type: 'zip' }).where, 'ZIP Code');
// a category: the kind to turn on, by a kind of the files or by the grid's own key
const gas = { type: 'category', label: 'Gas stations near you', kind: 'fuel' };
assert.deepEqual([row_(gas).does, row_(gas).choice, row_(gas).cat, row_(gas).title], ['kind', 'fuel', 'fuel', 'Gas stations near you']);
for (const [kind, choice, cat] of [['school', 'community', 'school'], ['banks', 'banks', 'bank'], ['all', 'all', 'area']]) assert.deepEqual([row_({ ...gas, kind }).choice, row_({ ...gas, kind }).cat], [choice, cat]);
assert.equal(row_({ ...gas, kind: 'moon' }), null);

// ── the box (the endpoint is a stand-in with its shape)
const rest = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
// Waits for the thing itself, not for a guessed time: a busy machine is slow.
const until = async (done: () => unknown) => { for (let i = 0; i < 2000 && !done(); i++) await rest(5); assert.ok(done()); };
const box = (answer: (q: any) => Promise<any>, at: [number, number] | null = [-91, 40]) => {
  const asked: any[] = [], best: string[] = []; let state: any = SEARCH_IDLE;
  const s = createPlaceSearch({ ask: (q, signal) => { asked.push({ ...q, signal }); return answer(q); }, origin: () => at, onChange: (n) => { state = n; }, onBest: (r) => best.push(r.title), waitMs: 10 });
  return { s, asked, best, get state() { return state; } };
};
let b = box(async () => [school]);
b.s.type('c'); await rest(20); assert.equal(b.asked.length, 0); assert.equal(b.state.rows, null); // one letter: nothing asked
b.s.type('ca'); b.s.type('car'); b.s.type('cart'); assert.ok(b.state.busy); await until(() => !b.state.busy);
assert.deepEqual(b.asked.map(({ signal, ...q }) => q), [{ q: 'cart', lat: 40, lng: -91, limit: 10, submit: false }]); // once, when the typing rests
assert.equal(b.state.rows.length, 1); assert.ok(!b.state.busy);
assert.deepEqual(b.best, []); b.s.submit(' cart '); b.s.submit('cart'); await until(() => !b.state.busy); assert.deepEqual(b.best, ['Carthage Middle School']); assert.deepEqual(b.asked.map((q) => q.submit), [false, true]); // Return or the button: asked as a submit, once, though the typing's rows are in
b.s.type(''); assert.equal(b.state.rows, null); // cleared: the kinds are back
b = box(async () => [], null);
b.s.submit('zzz'); await until(() => !b.state.busy); assert.equal(b.state.rows, null); assert.equal(b.asked[0].lat, null);
// Return while the typing still rests: one question, not two
b = box(async () => [school]); b.s.type('cart'); b.s.submit('cart'); await until(() => !b.state.busy); await rest(20); assert.equal(b.asked.length, 1); assert.equal(b.best.length, 1);
// Return while the typing's answer is on its way: that one is dropped, the submit's is taken; other words typed after that: not taken
b = box(({ submit }) => (submit ? Promise.resolve([town, school]) : new Promise(() => {}))); b.s.type('cart'); await until(() => b.asked.length); b.s.submit('cart'); await until(() => !b.state.busy); assert.ok(b.asked[0].signal.aborted); assert.deepEqual([b.asked.length, b.best], [2, ['Carthage, IL']]); // the server's order
b = box(async () => { await rest(10); return [school]; }); b.s.submit('cart'); b.s.type('carth'); await until(() => !b.state.busy); assert.deepEqual(b.best, []); assert.equal(b.state.rows.length, 1);
// a slow old answer never replaces a newer one
const wait: Record<string, (v: any) => void> = {}; b = box(({ q }) => new Promise((r) => { wait[q] = r; }));
b.s.submit('old'); b.s.submit('new'); assert.ok(b.asked[0].signal.aborted);
wait.new([school]); await rest(2); wait.old([]); await rest(2); assert.equal(b.state.rows.length, 1);
b.s.submit('more'); b.s.stop(); wait.more([]); await rest(2); assert.ok(b.asked[2].signal.aborted); assert.equal(b.state.rows.length, 1); // closed: nothing changes any more
// refused: quietly no rows; offline: waits and then answers by itself
b = box(async () => { throw new Error('HTTP 404'); }); b.s.submit('ab'); await until(() => !b.state.busy); assert.deepEqual(b.state, { rows: null, busy: false, waiting: false, unfound: true });
{
  let away = true, back = () => {}, state: any
  const s = createPlaceSearch({ ask: async () => { if (away) throw new TypeError('Failed to fetch'); return [school] }, origin: () => null, onChange: (n) => { state = n },
    retry: (run, o) => keepTrying(run, { ...o, deps: { wait: () => new Promise<void>((r) => { back = r }) } }) })
  s.submit('cart'); await until(() => state.waiting); assert.ok(state.waiting && state.busy)
  away = false; back(); await until(() => !state.busy); assert.equal(state.rows.length, 1); assert.ok(!state.waiting)
}
// Our server busy (503): asked again by itself, 2 s, 4 s, 8 s; the list shown
// stays, and no line, hint or empty list appears meanwhile.
for (const busy of [1, 3]) {
  let left = 0
  const waits: number[] = [], seen: any[] = [], best: string[] = []
  const s = createPlaceSearch({
    ask: async (q) => { if (q.q !== 'cart' && left > 0) { left--; askAgainIfBusy({ status: 503 }) } return q.q === 'cart' ? [school] : [town, school] },
    origin: () => null, onChange: (n) => seen.push(n), onBest: (r) => best.push(r.title), waitMs: 1,
    retry: (run, o) => keepTrying(run, { ...o, deps: { online: () => true, wait: async (ms: number) => { waits.push(ms) } } }),
  })
  s.type('cart'); await until(() => seen.at(-1)?.rows && !seen.at(-1).busy)
  for (const send of [() => s.type('carth'), () => s.submit('cartha')]) {
    left = busy; seen.length = 0; waits.length = 0
    send(); await until(() => seen.at(-1) && !seen.at(-1).busy)
    assert.deepEqual(waits, [2000, 4000, 8000].slice(0, busy))
    assert.ok(seen.every((n) => n.rows?.length && !n.waiting && !n.unfound), 'never a line, a hint or an emptied list')
    assert.equal(seen.at(-1).rows.length, 2)
  }
  assert.deepEqual(best, ['Carthage, IL'])
  s.stop()
}
{
  // Typing on while busy: the older words are never asked again.
  const asked: string[] = [], waiting: (() => void)[] = []; let state: any
  const s = createPlaceSearch({
    ask: async (q) => { asked.push(q.q); if (q.q === 'cart') askAgainIfBusy({ status: 503 }); return [school] },
    origin: () => null, onChange: (n) => { state = n }, waitMs: 1,
    retry: (run, o) => keepTrying(run, { ...o, deps: { online: () => true, wait: () => new Promise<void>((r) => { waiting.push(r) }) } }),
  })
  s.type('cart'); await until(() => waiting.length); assert.ok(!state.waiting && state.rows === null && !state.unfound)
  s.type('carthage'); await until(() => !state.busy); waiting.forEach((go) => go()); await rest(10)
  assert.deepEqual(asked, ['cart', 'carthage']); assert.equal(state.rows.length, 1)
}
assert.ok(readFileSync(new URL('../components/map/PlacesSearch.tsx', import.meta.url), 'utf8').includes('askAgainIfBusy(await fetchWithAuth('), 'the real ask hands a 503 to the retry')
// an empty answer for more of the same words keeps what was shown; for other words the kinds come back
b = box(async ({ q }) => (q === 'cart' || q === 'quincy' ? [school] : []))
b.s.type('cart'); await until(() => !b.state.busy)
b.s.type('carth'); await until(() => !b.state.busy); assert.equal(b.state.rows.length, 1)
b.s.type('carthag'); await until(() => !b.state.busy); assert.equal(b.state.rows.length, 1)
b.s.submit('carthage'); await until(() => !b.state.busy); assert.equal(b.state.rows.length, 1); assert.deepEqual(b.best, [])
b.s.type('zzz'); await until(() => !b.state.busy); assert.equal(b.state.rows, null)
b.s.type('zzzz'); await until(() => !b.state.busy); assert.equal(b.state.rows, null)
// Return that finds nothing says one line about the search; typing never does, and the next letters take it away
b = box(async () => []);
b.s.type('zzz'); await until(() => !b.state.busy); assert.equal(b.state.unfound, false);
b.s.submit('zzz'); await until(() => !b.state.busy); assert.equal(b.state.unfound, true); assert.equal(b.state.rows, null);
b.s.type('zzzz'); assert.equal(b.state.unfound, false); b.s.stop();
assert.equal(SEARCH_HINT, 'Check the spelling, or use a shorter name.');
// ── on the screens
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
const boxSrc = read('../components/map/PlacesSearch.tsx')
assert.ok(boxSrc.includes('placeholder="Search places or addresses"') && boxSrc.includes('${GOAT_SEND_BUTTON} ${GOAT_SEND_IDLE}') && read('../components/portal/MapChatPanel.tsx').includes('GOAT_SEND_IDLE'))
assert.ok(boxSrc.includes('gg-bare-input') && !/try again/i.test(boxSrc))
for (const c of ['address', 'area']) assert.ok(readFileSync(new URL(`../../public/map-icons/gg-poi-${c}.png`, import.meta.url)).length > 200, c)
// the box only when the server says so
assert.deepEqual([undefined, null, {}, { places_search: false }, { places_search: 'true' }, { places_search: true }].map(placesSearchOn),
  [false, false, false, false, false, true])
assert.ok(read('../components/map/ExploreMap.tsx').includes('searchable={placesSearch}') && read('../components/map/ExploreMap.tsx').includes('setPlacesSearch(placesSearchOn(data))'))
// the real panel, drawn: without the box every kind and Show All are still there, and nothing of the box
{
  const req = createRequire(import.meta.url)
  const ts = req('typescript'), React = req('react'), { renderToStaticMarkup } = req('react-dom/server')
  const stub = () => null
  const mod = { exports: {} as any }
  const js = ts.transpileModule(read('../components/map/PlacesPanel.tsx'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const places = await import('./places.ts')
  const fake: Record<string, unknown> = {
    react: React, 'react/jsx-runtime': req('react/jsx-runtime'), 'lucide-react': { EyeOff: stub, Grip: stub, createLucideIcon: () => stub }, '@/lib/places': places,
    './PlacesSearch': { __esModule: true, default: ({ children }: any) => React.createElement('form', { role: 'search' }, children) },
  }
  new Function('require', 'module', 'exports', js)((id: string) => fake[id], mod, mod.exports)
  const panel = (searchable: boolean) => renderToStaticMarkup(React.createElement(mod.exports.default, { choice: 'none', onChoose: stub, origin: () => null, onPick: stub, searchable }))
  const off = panel(false), on = panel(true)
  assert.ok(!off.includes('role="search"') && on.includes('role="search"'))
  for (const html of [off, on]) for (const label of [places.PLACE_LABELS.all, ...places.PLACE_GROUPS.map((g) => g.label)]) assert.ok(html.includes(`>${label}</span>`), label)
}
// The map note shows for a stand-in area whether the server flags it or only words it.
{
  const area = { type: 'town', lat: 40.4, lng: -91.1, bbox: null }
  const note = (extra: Record<string, unknown>) => fallbackNote(searchRow({ ...area, ...extra } as never)!)
  for (const label of ['“99999 Zzqq Rd” not found, showing Carthage, IL', 'Couldn’t pin “99999 Zzqq Rd” on the map, showing Carthage, IL', "Couldn't pin “99999 Zzqq Rd” on the map, showing Carthage, IL"]) assert.equal(note({ label }), label)
  assert.equal(note({ label: 'Other words', fallback: true }), 'Other words')
  assert.equal(note({ label: 'Carthage, IL' }), null)
}

console.log('placeSearch: all passed')

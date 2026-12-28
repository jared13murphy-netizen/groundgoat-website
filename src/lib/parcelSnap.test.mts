// Run: node src/lib/parcelSnap.test.mts
// Snap in the staff tract editor (12/28): small lots in town snap, no click is
// lost however fast, and no point is ever taken from the coarse drawn tiles.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Pbf from 'pbf'
import { createParcelOutlines } from './parcelOutlines.ts'
import { createParcelPicks, PICK_NOTES, PICK_LOCK_MS, PICK_LOOK_MS } from './parcelPicks.ts'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

// ---- a vector tile as our server cuts it: layer 'parcels', extent 4096, 64 over the edge
type Lot = { id: string; pn: string; owner: string; box: [number, number, number, number] } // w s e n
function tile(z: number, x: number, y: number, lots: Lot[]): ArrayBuffer {
  const X = (lng: number) => Math.round((((lng + 180) / 360) * 2 ** z - x) * 4096)
  const Y = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return Math.round(((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z - y) * 4096) }
  const cut = (v: number) => Math.min(4160, Math.max(-64, v))
  const zz = (n: number) => (n << 1) ^ (n >> 31)
  const pbf: any = new Pbf()
  const values: string[] = []
  const v = (s: string) => { let i = values.indexOf(s); if (i < 0) i = values.push(s) - 1; return i }
  const feats: { tags: number[]; geom: number[] }[] = []
  for (const l of lots) {
    const [w, e] = [cut(X(l.box[0])), cut(X(l.box[2]))], [n, s] = [cut(Y(l.box[3])), cut(Y(l.box[1]))]
    if (w >= e || n >= s) continue
    feats.push({ tags: [0, v(l.id), 1, v(l.pn), 2, v(l.owner)], geom: [9, zz(w), zz(n), 26, zz(e - w), 0, 0, zz(s - n), zz(w - e), 0, 15] })
  }
  if (feats.length) pbf.writeMessage(3, (_: any, p: any) => {
    p.writeVarintField(15, 2); p.writeStringField(1, 'parcels')
    for (const f of feats) p.writeMessage(2, (_f: any, q: any) => { q.writePackedVarint(2, f.tags); q.writeVarintField(3, 3); q.writePackedVarint(4, f.geom) }, null)
    for (const k of ['ll_uuid', 'parcelnumb', 'owner']) p.writeStringField(3, k)
    for (const s of values) p.writeMessage(4, (_v: any, q: any) => q.writeStringField(1, s), null)
    p.writeVarintField(5, 4096)
  }, null)
  const b = pbf.finish() as Uint8Array
  return b.slice().buffer as ArrayBuffer
}

// A 3-acre lot in town (~110 m square) and its neighbour, sharing a line.
const LOT: Lot = { id: 'lot', pn: '46-1', owner: 'A', box: [-86.8987654, 41.3721234, -86.8974321, 41.3731111] }
const NEXT: Lot = { id: 'next', pn: '46-2', owner: 'B', box: [LOT.box[2], LOT.box[1], -86.8961, LOT.box[3]] }
const UNIT: Lot = { ...LOT, id: 'unit-2', pn: '46-1-U2' } // stacked on LOT

{ // a small lot in town: its id comes from the staff read, never the customer one
  const asked: string[] = []
  const o = createParcelOutlines({ now: () => 0, read: async (z, x, y) => { asked.push(`${z}/${x}/${y}`); return tile(z, x, y, [LOT, NEXT, UNIT]) } })
  assert.equal(await o.at(-86.898, 41.3725, { parcelnumb: '46-1', owner: 'A' }), 'lot')
  assert.equal(await o.at(-86.897, 41.3725, { parcelnumb: '46-2' }), 'next')
  assert.equal(await o.at(-86.898, 41.3725, { parcelnumb: '46-1-U2' }), 'unit-2')
  assert.equal(await o.at(-86.8974321 + 1e-6, 41.3725, { parcelnumb: '46-1', owner: 'A' }), 'lot', 'a hair over the line')
  // nothing to go by: the smallest holding the point, whatever the order they come in
  const BIG: Lot = { id: 'a-big', pn: '9', owner: 'Z', box: [-86.90, 41.371, -86.895, 41.375] }
  for (const lots of [[BIG, UNIT, LOT], [LOT, UNIT, BIG]]) {
    const q = createParcelOutlines({ now: () => 0, read: async (z, x, y) => tile(z, x, y, lots) })
    assert.equal(await q.at(-86.898, 41.3725, {}), 'lot')
    assert.equal(await q.at(-86.898, 41.3725, { parcelnumb: 'other' }), 'lot')
    assert.equal(await q.at(-86.898, 41.3725, { parcelnumb: '9' }), 'a-big')
  }
  assert.equal(asked.length, new Set(asked).size, 'each tile is read once')
  const none = createParcelOutlines({ now: () => 0, read: async () => new ArrayBuffer(0) })
  await assert.rejects(none.at(-86.898, 41.3725, {}), 'an empty answer where the map draws a parcel is a failed read')
  const ed = read('../components/admin/TractMapEditor.tsx')
  assert.ok(!ed.includes('/api/regrid/parcel?'), 'the customer lookup leaves out small lots in town')
}
{ // exact points only: nothing that is saved reads the drawn tiles' shapes (z15, ~0.2 m steps)
  const ed = read('../components/admin/TractMapEditor.tsx')
  assert.equal(ed.split('queryRenderedFeatures(ev.point, { layers })').length, 2, 'the snap click only')
  assert.ok(!/queryRenderedFeatures\(\s*(box|\[)/.test(ed))
  assert.match(ed, /const path = pf\[0\]\?\.properties\?\.path/)
  assert.ok(!/pf\[0\]\??\.geometry/.test(ed))
  assert.match(ed, /const rings = neighborRingsRef\.current\n\s+if \(!rings\.length\) return null/)
}

// ---- clicks
function picker() {
  const w = {
    marks: new Map<string, boolean>(), notes: [] as string[], state: { count: 0, busy: false }, looks: [] as { c: string; ok: (id: string | null) => void; fail: () => void }[],
    applies: [] as { ids: string[]; done: () => void }[], tract: '', note: '', t: 0, timers: [] as { at: number; go: () => void }[],
    pass: async (ms: number) => { const end = w.t + ms; for (;;) { await tick(); const n = w.timers.filter((x) => x.at <= end).sort((p, q) => p.at - q.at)[0]; if (!n) break; w.timers.splice(w.timers.indexOf(n), 1); w.t = n.at; n.go() } w.t = end; await tick() },
  }
  const picks = createParcelPicks<string>({
    lookup: (c) => new Promise((ok, no) => w.looks.push({ c, ok, fail: () => no(new Error('x')) })),
    apply: (ids, current) => new Promise((r) => w.applies.push({ ids, done: () => { if (current()) w.tract = ids.join('+'); r(current()) } })),
    mark: (p, on) => { w.marks.set(p, on) }, onChange: (s) => { w.state = s }, note: (m) => { w.note = m; if (m) w.notes.push(m) },
    sleep: (ms) => new Promise((r) => w.timers.push({ at: w.t + ms, go: r })), now: () => w.t,
  })
  return { w, picks }
}
const tick = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

{ // three fast clicks: marked at once, answers in any order, one outline of all three
  const { w, picks } = picker()
  for (const p of ['a', 'b', 'c']) void picks.toggle(p, p)
  assert.deepEqual([...w.marks], [['a', true], ['b', true], ['c', true]])
  assert.deepEqual(w.state, { count: 3, busy: true })
  assert.equal(w.looks.length, 3)
  for (const i of [2, 0, 1]) { w.looks[i].ok(w.looks[i].c.toUpperCase()); await tick() }
  assert.deepEqual(w.applies.map((a) => a.ids), [['A', 'B', 'C']])
  w.applies[0].done(); await tick()
  assert.equal(w.tract, 'A+B+C')
  assert.deepEqual(w.state, { count: 3, busy: false })
}
{ // taking one back while it is looked up; a late outline never overwrites a newer one
  const { w, picks } = picker()
  void picks.toggle('a', 'a'); w.looks[0].ok('A'); await tick()
  void picks.toggle('b', 'b'); void picks.toggle('c', 'c'); void picks.toggle('b', 'b')
  assert.equal(w.marks.get('b'), false)
  w.applies[0].done(); w.looks[1].ok('B'); w.looks[2].ok('C'); await tick()
  assert.equal(w.tract, '', 'the outline of A alone came late')
  assert.deepEqual(w.applies.at(-1)!.ids, ['A', 'C'])
  w.applies.at(-1)!.done(); await tick()
  assert.equal(w.tract, 'A+C')
  assert.equal(w.state.busy, false)
}
{ // a lookup that fails: said at once, tried again by itself, in the end left out. The others
  // stay, and what was left out is still said after their outline is in.
  const { w, picks } = picker()
  void picks.toggle('a', 'a'); void picks.toggle('b', 'b')
  w.looks[1].ok('B'); w.looks[0].fail(); await tick()
  assert.equal(w.note, PICK_NOTES.slow)
  await w.pass(1000); w.looks[2].fail(); await w.pass(3000); w.looks[3].fail(); await tick()
  assert.equal(w.marks.get('a'), false)
  assert.deepEqual(w.applies.at(-1)!.ids, ['B'])
  w.applies.at(-1)!.done(); await tick()
  assert.equal(w.tract, 'B')
  assert.equal(w.note, PICK_NOTES.gaveUp, 'after the apply')
  assert.deepEqual(w.state, { count: 1, busy: false })
  void picks.toggle('c', 'c')
  assert.equal(w.note, '', 'the next click starts clean')
}
{ // the same for a spot with no record; a slow one that came after all leaves no note behind
  const { w, picks } = picker()
  void picks.toggle('a', 'a'); void picks.toggle('b', 'b')
  w.looks[0].ok(null); await tick(); w.looks[1].fail(); await w.pass(1000); w.looks[2].ok('B'); await tick()
  w.applies[0].done(); await tick()
  assert.equal(w.note, PICK_NOTES.none)
  const two = picker()
  void two.picks.toggle('a', 'a'); two.w.looks[0].fail(); await two.w.pass(1000); two.w.looks[1].ok('A'); await tick()
  two.w.applies[0].done(); await tick()
  assert.equal(two.w.note, '')
}
{ // nothing answers at all: the toolbar is free again in time, and a late outline changes nothing
  const { w, picks } = picker()
  void picks.toggle('a', 'a')
  await w.pass(PICK_LOOK_MS)
  assert.deepEqual(w.state, { count: 0, busy: false })
  assert.equal(w.note, PICK_NOTES.gaveUp)
  void picks.toggle('b', 'b'); await w.pass(5000); w.looks.at(-1)!.ok('B'); await tick()
  await w.pass(PICK_LOCK_MS - 5001)
  assert.equal(w.state.busy, true)
  await w.pass(1)
  assert.deepEqual(w.state, { count: 1, busy: false })
  assert.equal(w.note, PICK_NOTES.late)
  w.applies[0].done(); await tick()
  assert.equal(w.tract, '')
}
{ // no record there: said; snapping the same parcel again after Snap was off works
  const { w, picks } = picker()
  void picks.toggle('a', 'a'); w.looks[0].ok(null); await tick()
  assert.equal(w.note, PICK_NOTES.none)
  assert.deepEqual(w.state, { count: 0, busy: false })
  void picks.toggle('b', 'b'); w.looks[1].ok('B'); await tick()
  picks.clear()
  w.applies[0].done(); await tick()
  assert.equal(w.tract, 'B', 'the outline on its way still lands')
  void picks.toggle('b', 'b'); w.looks[2].ok('B'); await tick()
  assert.equal(w.applies.length, 2)
}
{ // the editor: the map stays open for the next click; Save waits; an ended sign-in is said plainly
  const ed = read('../components/admin/TractMapEditor.tsx')
  assert.ok(!/\{\(snapBusy \|\| snapping\) && \(/.test(ed), 'no overlay over the map during a parcel snap')
  assert.match(ed, /onClick=\{handleSave\}\s+disabled=\{[^}]*snapBusy/)
  assert.match(ed, /Your sign-in has ended\. Your drawing is kept/)
  const f = read('./fetchWithAuth.ts')
  // the double-click's second half; the points locked while a snap is on its way
  assert.match(ed, /originalEvent\.detail > 1\) return\s+const layers = parcelLayers/)
  for (const on of ["'mousedown', 'verts'", "'touchstart', 'verts'", "'dblclick', 'verts'"]) {
    assert.match(ed.slice(ed.indexOf(on), ed.indexOf(on) + 120), /if \(snapBusyRef\.current\) return/, on)
  }
  assert.match(f, /&& !hasUnsavedWork\(\)\) \{\s+window\.location\.href = '\/signin'/)
}
{ // the scraper path: an ended sign-in comes back as the 401 and the page stays; a refused one is
  // renewed and sent once more; a 401 from the scraper itself is never sent twice
  const src = read('./fetchWithAuth.ts')
  const cut = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to))
  const body = cut('type RefreshResult', '// Hard timeout on every fetchWithAuth') + cut('const SCRAPER_PROXY_TIMEOUT_MS', 'export async function fetchWithAuth(')
  const js = (await import('node:module')).stripTypeScriptTypes(body.replace(/export /g, ''))
  const run = async (answers: { status: number; mark?: boolean }[], refresh: number) => {
    const store: Record<string, string> = { auth_token: 'old', refresh_token: 'r' }
    const sent: string[] = [], events: string[] = [], went: string[] = []
    const win = { location: { pathname: '/admin/missing-boundaries', set href(v: string) { went.push(v) } }, dispatchEvent: (e: Event) => events.push(e.type) }
    const f = async (url: string, init: any) => {
      if (url.includes('/auth/refresh')) return new Response('{"access_token":"new"}', { status: refresh })
      sent.push(init.headers.get('Authorization'))
      const a = answers[sent.length - 1]
      return new Response('{}', { status: a.status, headers: a.mark ? { 'x-sign-in': 'refused' } : {} })
    }
    const ls = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v }, removeItem: (k: string) => { delete store[k] } }
    const call = new Function('fetch', 'localStorage', 'window', 'API_URL', 'SIGNIN_ENDED_EVENT', `${js}\nreturn fetchScraperProxy`)(f, ls, win, '', 'ended')
    return { status: (await call('/x', { method: 'POST' })).status, sent, events, went }
  }
  assert.deepEqual(await run([{ status: 401, mark: true }], 401), { status: 401, sent: ['Bearer old'], events: ['ended'], went: [] })
  assert.deepEqual(await run([{ status: 401, mark: true }, { status: 200 }], 200), { status: 200, sent: ['Bearer old', 'Bearer new'], events: [], went: [] })
  assert.deepEqual(await run([{ status: 401 }], 200), { status: 401, sent: ['Bearer old'], events: [], went: [] })
  assert.match(read('../app/api/scraper-proxy/[...path]/route.ts'), /refused: meRes\.status === 401/)
}
console.log('ok - parcel snap')

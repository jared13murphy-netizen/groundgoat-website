/** Run with: node src/lib/reportTracker.test.mts */
// 12/30: every report a person asked for is followed until it reached them,
// across reloads, with ONE poll, and a finished card is shown once. Runs the
// real tracker / delivery / cards against a small server and a fake browser.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { mock } from 'node:test'

const g = globalThis as any
registerHooks({
  resolve(spec, ctx, next) {
    if (/\/(fetchWithAuth|reportGate)$/.test(spec)) {
      return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(
        `export const fetchWithAuth = (u, i) => globalThis.__api(u, i); export default fetchWithAuth
         export const fetchDownloadWithAuth = async (u, read) => { const res = await globalThis.__api(u); return { res, body: await read(res) } }
         export const openReportUpgrade = () => {}; export const ensureReportAccess = async () => true`)}` }
    }
    if (/\/reportBundle$/.test(spec)) {
      return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(
        `export const savePdf = (b, name) => globalThis.__files.push(name)
         export const mergePdfs = async (l) => { if (globalThis.__noMerge) throw new Error('x'); return l[0] }
         export const bundleFilename = (n, c) => (n || 'Ground_Goat') + '_' + c`)}` }
    }
    // One "page load" = its own copy of the tracker (?page=n is passed down).
    const page = /[?]page=\d+/.exec(ctx.parentURL || '')?.[0] || ''
    const base = spec.startsWith('@/') ? new URL(`../${spec.slice(2)}`, import.meta.url)
      : spec.startsWith('.') && ctx.parentURL?.startsWith('file:') ? new URL(spec, ctx.parentURL) : null
    if (base && !existsSync(base)) return next(`${base.href}.ts${page}`, ctx)
    return next(base ? base.href : spec, ctx)
  },
})
mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 })
Math.random = () => 0.5

const store = new Map<string, string>()
let doc = new EventTarget() as any; doc.visibilityState = 'visible'
const win = new EventTarget() as any
win.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } }
g.window = win; g.document = doc
const locks = new Map<string, () => void>()
Object.defineProperty(g, 'navigator', { configurable: true, value: { locks: {
  request: async (name: string, _o: any, fn: (l: any) => any) => {
    if (locks.has(name)) return fn(null)
    locks.set(name, () => {})
    try { await fn({ name }) } finally { locks.delete(name) }
  },
  query: async () => ({ held: Array.from(locks.keys()).map((name) => ({ name })) }),
} } })
const signIn = (id: string) => store.set('auth_token', `x.${btoa(JSON.stringify({ sub: id }))}.x`)

// ── the server ──
type R = { id: string; q: 'job' | 'mapit'; status: string; delivery: string; seen?: boolean; who: string }
const S = { rows: [] as R[], calls: [] as string[], older: false, down: false, fileStatus: [] as number[], who: 'u1' }
g.__api = async (url: string, init?: any) => {
  const path = url.replace(/^https?:\/\/[^/]+/, '')
  S.calls.push(path)
  if (S.down) throw new TypeError('Failed to fetch')
  const ok = (b: any, status = 200) => new Response(JSON.stringify(b), { status })
  const mine = S.rows.filter((r) => r.who === S.who)
  const mapit = (r: R) => ({ id: r.id, kind: 'soil_map', label: 'Soil Map', name: 'North 80', delivery: r.delivery, status: r.status, ready: r.status === 'done', error: null })
  if (path.startsWith('/api/reports/jobs?')) {
    const jobs = mine.filter((r) => r.q === 'job' && !r.seen).map((r) => ({ job_id: r.id, job_type: 'tract', delivery: r.delivery, status: r.status === 'failed' ? 'error' : r.status, error: null }))
    return ok(S.older ? { jobs } : { jobs, mapit: mine.filter((r) => r.q === 'mapit' && !r.seen).map(mapit) })
  }
  if (path === '/api/reports/seen') {
    if (S.older) return ok({}, 404)
    const b = JSON.parse(init.body)
    for (const r of mine) if (b[r.q === 'job' ? 'jobs' : 'mapit'].includes(r.id)) r.seen = true
    return ok({ ok: true })
  }
  if (path.includes('/download')) {
    const st = S.fileStatus.shift() ?? 200
    return st === 200 ? new Response('%PDF', { status: 200, headers: { 'content-disposition': 'attachment; filename="a.pdf"' } }) : ok({}, st)
  }
  if (path.startsWith('/api/mapping/reports')) {
    return ok({ reports: mine.filter((r) => r.q === 'mapit').map(({ id, status }) => ({ id, kind: 'soil_map', status, ready: status === 'done', error: null })) })
  }
  const one = mine.find((r) => path === `/api/reports/jobs/${r.id}`)
  return one ? ok({ status: one.status }) : ok({}, 404)
}
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)) }
const pass = async (ms: number, step = 500) => { await flush(); for (let t = 0; t < ms; t += step) { mock.timers.tick(step); await flush() } }
const lists = () => S.calls.filter((c) => c.startsWith('/api/reports/jobs?')).length

let n = 0
const load = async () => {   // a page load: nothing in memory survives
  locks.clear()
  const page = `?page=${++n}`
  const t = await import(`./reportTracker.ts${page}`) as typeof import('./reportTracker')
  const d = await import(`./reportDelivery.ts${page}`) as typeof import('./reportDelivery')
  return { ...t, ...d }
}
const { toSaveNow, reportCards } = await import('./reportCards.ts')
const none = new Set<string>()
const cards = (l: readonly any[]) => reportCards(l, none, none, () => 'This report did not finish.')
// The last test's pages are closed first: signed out, they stop asking, and
// their listeners stay behind on the old document.
const reset = async () => {
  signIn('nobody'); S.who = 'nobody'; await pass(61_000, 5000)
  doc = new EventTarget() as any; doc.visibilityState = 'visible'; g.document = doc
  store.clear(); locks.clear(); signIn('u1'); g.__files = []; g.__noMerge = false; Object.assign(S, { rows: [], calls: [], older: false, down: false, fileStatus: [], who: 'u1' }) }
let passed = 0
async function test(name: string, fn: () => Promise<void> | void) { await reset(); await fn(); passed++; console.log('PASS ', name) }
const add = (id: string, o: Partial<R> = {}) => { const r: R = { id, q: 'mapit', status: 'queued', delivery: 'download', who: 'u1', ...o }; S.rows.push(r); return r }

await test('13 reports waited on = one poll, slower as time goes by', async () => {
  const p = await load()
  const built: string[] = []
  for (let i = 0; i < 13; i++) {
    add(`r${i}`)
    const key = await p.trackReport({ queue: 'mapit', id: `r${i}`, title: 'Soil Map', delivery: 'download', claim: true })
    void p.waitReportBuilt(key).then(() => built.push(key))
  }
  await flush(); S.calls = []
  await pass(180_000)
  assert.ok(lists() <= 46, `${lists()} checks in three minutes`)
  assert.equal(S.calls.length, lists(), 'nothing else asks')
  S.calls = []; await pass(30 * 60_000, 1000)
  assert.ok(lists() < 170, `${lists()} in the next half hour`)
  for (const r of S.rows) r.status = 'done'
  await pass(31_000)
  assert.equal(built.length, 13)
  S.calls = []; await pass(60_000)
  assert.equal(lists(), 0, 'nothing under way: nothing asked')
})
await test('a reload keeps a Map It report: queued, building, then ready, by name', async () => {
  const a = await load()
  const r = add('r1')
  await a.trackReport({ queue: 'mapit', id: 'r1', title: 'Soil Map', delivery: 'download' })
  const p = await load(); p.startReportTracker(); await flush()
  assert.deepEqual(cards(p.trackedReports()).map((c) => [c.kind, c.title, c.text.split(' ')[0], c.spin]), [['waiting', 'Soil Map · North 80', 'Queued', false]])
  r.status = 'running'; await pass(4000)
  assert.deepEqual(cards(p.trackedReports()).map((c) => [c.text.split(' ')[0], c.spin]), [['Building', true]])
  r.status = 'done'; await pass(4000)
  const l = p.trackedReports()
  assert.deepEqual(cards(l).map((c) => [c.kind, c.text]), [['ready', 'Ready.']])
  // Not clicked since the reload: the button, not a file the browser may block.
  assert.deepEqual(toSaveNow(l, none, false), { save: [], settled: ['mapit:r1'] })
  assert.equal(toSaveNow(l, none, true).save.length, 1)
  assert.deepEqual((await p.saveReports(l)).saved.length, 1)
  assert.deepEqual(g.__files, ['a.pdf']); assert.equal(r.seen, true); assert.equal(p.trackedReports().length, 0)
  const again = await load(); again.startReportTracker(); await flush()
  assert.equal(again.trackedReports().length, 0, 'never offered twice')
})
await test('on another device: listed, and offered by button only', async () => {
  add('r1', { status: 'done' })
  const p = await load(); p.startReportTracker(); await flush()
  assert.equal(cards(p.trackedReports())[0].kind, 'ready')
  assert.deepEqual(toSaveNow(p.trackedReports(), none, true), { save: [], settled: [] })
})
await test('collected in another browser: its card goes by itself, and Download never saves a second copy', async () => {
  const a = add('r1', { status: 'done' }), b = add('r2', { status: 'done' })
  const p = await load(); p.startReportTracker(); await flush()
  assert.equal(p.trackedReports().length, 2)
  a.seen = true; await pass(4000)                          // seen by the shared check
  assert.deepEqual(p.trackedReports().map((r) => r.id), ['r2'])
  const shown = p.trackedReports()
  b.seen = true                                            // and pressed before the next one
  assert.deepEqual((await p.saveReports(shown)).saved, [])
  assert.equal(g.__files.length, 0); assert.equal(p.trackedReports().length, 0)
  const c = add('r3', { status: 'done' })                  // left open: the checks end, looking again asks
  doc.dispatchEvent(new Event('visibilitychange')); await pass(61_000)
  doc.dispatchEvent(new Event('visibilitychange')); await flush()
  assert.equal(p.trackedReports().length, 1)
  await pass(31 * 60_000, 5000); S.calls = []; await pass(5 * 60_000, 5000); assert.equal(lists(), 0)
  c.seen = true; doc.dispatchEvent(new Event('visibilitychange')); await flush()
  assert.equal(p.trackedReports().length, 0)
})
await test('an open page with nothing under way hears of a report asked for elsewhere', async () => {
  const p = await load(); p.startReportTracker(); await flush()
  await pass(5 * 60_000, 5000); assert.equal(lists(), 1)   // idle: no checks of its own
  add('r1'); p.reportsNews('1'); await flush()
  assert.deepEqual(cards(p.trackedReports()).map((c) => c.kind), ['waiting'])
  S.rows[0].status = 'done'; await pass(4000)
  assert.equal(cards(p.trackedReports())[0].kind, 'ready')
  await pass(31 * 60_000, 5000); S.calls = []
  p.reportsNews('1'); await flush(); assert.equal(lists(), 0)   // nothing new
  S.rows[0].seen = true; S.down = true; p.reportsNews('2'); await flush()
  S.down = false; p.reportsNews('2'); await flush()             // the look had failed: asked again
  assert.equal(p.trackedReports().length, 0)
})
await test('several after a reload come as one file, once the last is built', async () => {
  const a = await load()
  for (const id of ['r1', 'r2', 'r3']) { add(id, { status: id === 'r3' ? 'running' : 'done' }); await a.trackReport({ queue: 'mapit', id, title: 'Soil Map', delivery: 'download' }) }
  const p = await load(); p.startReportTracker(); await flush()
  assert.deepEqual(toSaveNow(p.trackedReports(), none, true), { save: [], settled: [] })
  S.rows[2].status = 'done'; await pass(4000)
  const { save } = toSaveNow(p.trackedReports(), none, true)
  assert.deepEqual(save.map((s) => s.length), [3])
  g.__noMerge = true   // cannot be joined: each by itself, none lost
  await p.saveReports(save[0]); assert.equal(g.__files.length, 3)
})
await test('a file that does not come through is asked for again by itself; not saved = not marked', async () => {
  const p = await load()
  const r = add('j1', { q: 'job', status: 'done' })
  await p.trackReport({ queue: 'job', id: 'j1', title: 'Tract report', delivery: 'download' }); await flush()
  S.fileStatus = [503, 503, 500]
  const done = p.saveReports(p.trackedReports())
  await pass(4000); assert.equal(r.seen, undefined); assert.equal(g.__files.length, 0)
  await pass(30_000); await done
  assert.equal(r.seen, true); assert.equal(g.__files.length, 1)
  assert.ok(S.calls.filter((c) => c.includes('/download')).every((c) => c.endsWith('?hold=1')))
  // Gone for good: said, never asked for ever.
  add('j2', { q: 'job', status: 'done' })
  await p.trackReport({ queue: 'job', id: 'j2', title: 'Tract report', delivery: 'download' }); await flush()
  S.fileStatus = [410]
  assert.deepEqual((await p.saveReports(p.trackedReports())).ended.length, 1)
})
await test('"Sent to your email" is over once shown, even when telling the server fails at first', async () => {
  const r = add('j1', { q: 'job', status: 'done', delivery: 'email' })
  const p = await load(); p.startReportTracker(); await flush()
  assert.equal(p.trackedReports().length, 1)
  S.down = true; p.reportsSeen(['job:j1']); await flush(); S.down = false
  assert.equal(r.seen, undefined)
  const q = await load(); q.startReportTracker(); await flush()
  assert.equal(q.trackedReports().length, 0, 'not shown again')
  assert.equal(r.seen, true, 'and the server is told again')
})
await test('an older server: Map It still survives a reload, from one list', async () => {
  S.older = true
  const a = await load()
  for (const id of ['r1', 'r2']) { add(id); await a.trackReport({ queue: 'mapit', id, title: 'Soil Map', name: 'South 40', delivery: 'download', place: { parcelId: id } }) }
  const p = await load(); S.calls = []; p.startReportTracker(); await flush()
  assert.deepEqual(S.calls, ['/api/reports/jobs?track=1', '/api/mapping/reports'])
  assert.deepEqual(p.trackedReports().map((r) => [r.title, r.name, r.status]), [['Soil Map', 'South 40', 'queued'], ['Soil Map', 'South 40', 'queued']])
  S.rows.forEach((r) => { r.status = 'done' }); await pass(4000)
  await p.saveReports(p.trackedReports())
  const q = await load(); q.startReportTracker(); await flush()
  assert.equal(q.trackedReports().length, 0)
})
await test('two tabs never save the same report; a closed tab lets go', async () => {
  const a = await load()
  add('r1', { status: 'done' })
  await a.trackReport({ queue: 'mapit', id: 'r1', title: 'Soil Map', delivery: 'download', claim: true })
  const page = `?page=${++n}`   // a second tab: the locks stay
  const b = { ...await import(`./reportTracker.ts${page}`), ...await import(`./reportDelivery.ts${page}`) } as any
  b.startReportTracker(); await flush()
  assert.equal(cards(b.trackedReports())[0].text, 'Ready — being saved.')
  assert.equal((await b.saveReports(b.trackedReports())).left.length, 1); assert.equal(g.__files.length, 0)
  locks.clear(); await pass(6000)
  assert.equal(cards(b.trackedReports())[0].kind, 'ready')
})
await test('a dropped connection, a hidden page and another account', async () => {
  const p = await load()
  add('r1'); await p.trackReport({ queue: 'mapit', id: 'r1', title: 'Soil Map', delivery: 'download' }); await flush()
  S.down = true; S.calls = []; await pass(120_000)
  assert.ok(lists() <= 6, `${lists()} while down`); assert.equal(p.trackedReports().length, 1)
  S.down = false; await pass(61_000)
  doc.visibilityState = 'hidden'; await pass(4000); S.calls = []; await pass(60_000); assert.equal(lists(), 0)
  S.rows[0].status = 'done'
  doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')); await flush()
  assert.equal(p.trackedReports()[0].status, 'done')
  signIn('u2'); S.who = 'u2'; p.startReportTracker(); await flush()
  assert.equal(p.trackedReports().length, 0)
})
await test('a waited-on report missing from the list is looked up, and only a real end ends it', async () => {
  const p = await load()
  const r = add('j1', { q: 'job' })
  const key = await p.trackReport({ queue: 'job', id: 'j1', title: 'Tract report', delivery: 'download', claim: true }); await flush()
  const w = p.waitReportBuilt(key).then(() => 'built', (e: Error) => e.message)
  r.seen = true; await pass(4000); r.status = 'done'; await pass(4000)
  assert.equal(await w, 'built')
  const k2 = await p.trackReport({ queue: 'job', id: 'nope', title: 'Tract report', delivery: 'download', claim: true })
  const w2 = p.waitReportBuilt(k2).then(() => 'built', (e: Error) => e.message)
  await pass(4000); assert.equal(await w2, 'This report did not finish.')
})
await test('many at once share a card with the true counts', async () => {
  const rows = ['running', 'running', 'queued', 'queued', 'queued', 'done'].map((status, i) => ({
    key: `mapit:${i}`, queue: 'mapit', id: `${i}`, title: 'Soil Map', name: null, delivery: 'download', status, error: null, here: true, mine: true, taken: true }))
  const c = cards(rows)
  assert.equal(c.length, 1); assert.equal(c[0].title, '6 reports')
  assert.equal(c[0].text, '2 building · 3 queued · 1 ready. You can keep browsing, they finish on their own.')
})
console.log(`\n${passed} passed`)

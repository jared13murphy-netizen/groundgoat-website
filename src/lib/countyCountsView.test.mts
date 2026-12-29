// County circles by view (server contract 12/16). Run: node src/lib/countyCountsView.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  countyCountsUrl, padBounds, boundsCovered, circlesShown, answerScope, planAnswer, reaskDelay,
  CountyCountsLoader, mergeCountyCounts, countyCircleCount, REASK_MS, MAX_REASKS, REASK_STEADY_MS, RETRY_MS, retryDelay, failureRetryable, type ViewBounds,
} from './countyCountsView.ts'

const API = 'https://api.example'
const view: ViewBounds = { min_lat: 40.123456, max_lat: 42.5, min_lng: -91.987654, max_lng: -88.1 }
const shift = (v: ViewBounds, dLng: number): ViewBounds => ({ ...v, min_lng: v.min_lng + dLng, max_lng: v.max_lng + dLng })

// ── Request building: state scope exactly as today, then all four bounds, then filters.
assert.equal(countyCountsUrl(API, { stateFilter: 'IL', filterParamString: 'sale_status=sold', bounds: view }),
  `${API}/api/map/county-tract-counts?state=IL&min_lat=40.1235&max_lat=42.5&min_lng=-91.9877&max_lng=-88.1&sale_status=sold`)
assert.equal(countyCountsUrl(API, { stateFilter: 'IA,IL', filterParamString: 'x=1', bounds: null }),
  `${API}/api/map/county-tract-counts?state=IA,IL&x=1`)
const asked = padBounds(view)
assert.ok(boundsCovered(shift(view, 0.3), [asked]) && !boundsCovered(shift(view, 3), [asked]))
assert.equal(circlesShown(7, true, 9), true)
assert.equal(circlesShown(9, true, 9), false)

// ── Answer reading.
assert.equal(answerScope({ scope: 'partial' }), 'partial')
assert.deepEqual(planAnswer({ counties: [] }), { viewHonoured: false, incomplete: false, partial: false, retryAfterMs: null })
assert.deepEqual(planAnswer({ scope: 'all', view_honoured: true }), { viewHonoured: true, incomplete: false, partial: false, retryAfterMs: null })
assert.deepEqual(planAnswer({ scope: 'partial', retry_after_ms: 1500 }), { viewHonoured: false, incomplete: true, partial: true, retryAfterMs: 1500 })
assert.equal(planAnswer({ scope: 'states', retry_after_ms: 'x' }).retryAfterMs, null)
assert.equal(reaskDelay(null, 0), REASK_MS)
assert.equal(reaskDelay(1500, 0), 1500)
assert.equal(reaskDelay(1500, 2), 6000, 'back-off')
assert.equal(reaskDelay(40000, 3), 60000, 'capped')
assert.equal(reaskDelay(null, MAX_REASKS), null)
assert.equal(reaskDelay(1000, MAX_REASKS + 40, true, () => 0.5), REASK_STEADY_MS, 'partial: never gives up')
assert.deepEqual([0, 1].map((r) => reaskDelay(null, MAX_REASKS, true, () => r)), [21000, 39000], 'open maps spread out')

// Simulated map: counts requests made for a sequence of pans.
function simulate(answers: unknown[], pans: number, opts: { shown?: boolean; step?: number } = {}) {
  const L = new CountyCountsLoader()
  let requests = 0
  let cur = view
  let req = L.start(cur); requests++
  let out = L.onAnswer(req.id, answers[0])
  let reaskIn = out.reaskIn
  for (let i = 0; i < pans; i++) {
    cur = shift(cur, opts.step ?? 3)
    const p = L.onPan(cur, opts.shown ?? true)
    if (p.request) {
      requests++
      out = L.onAnswer(p.request.id, answers[Math.min(requests - 1, answers.length - 1)])
      reaskIn = out.reaskIn
    } else reaskIn = p.reaskIn
  }
  return { requests, reaskIn, L }
}

// 1. No storm: a no-scope answer and an "all" answer -> zero further requests on 20 pans.
assert.equal(simulate([{ counties: [] }], 20).requests, 1, 'no scope (nationwide OFF): exactly today')
assert.equal(simulate([{ counties: [] }], 20).reaskIn, null, 'no scope: no re-ask')
assert.equal(simulate([{ counties: [], scope: 'all' }], 20).requests, 1, '"all": complete for every view')
// "states" without view_honoured: no pan refetches (re-asks only, on a timer)
assert.equal(simulate([{ counties: [], scope: 'states' }], 20).requests, 1)
// view_honoured: long pans ask again, short ones do not
assert.equal(simulate([{ counties: [], scope: 'view', view_honoured: true }], 20).requests, 21)
assert.equal(simulate([{ counties: [], view_honoured: true }], 20, { step: 0.02 }).requests, 1, 'small pans covered')
assert.equal(simulate([{ counties: [], view_honoured: true }], 20, { shown: false }).requests, 1, 'circles hidden: no request')

// 3. Re-ask: per answer, retry_after_ms, max 5 per view with back-off, one in flight.
{
  const L = new CountyCountsLoader(() => 0.5)
  const r = L.start(view)
  assert.equal(L.onReask(view), null, 'never a second request in flight')
  let out = L.onAnswer(r.id, { counties: [], scope: 'partial', retry_after_ms: 1000 })
  assert.equal(out.reaskIn, 1000)
  const delays: number[] = []
  for (let i = 0; i < 10; i++) {
    const rr = L.onReask(view)
    if (!rr) break
    out = L.onAnswer(rr.id, { counties: [], scope: 'partial', retry_after_ms: 1000 })
    if (out.reaskIn != null) delays.push(out.reaskIn)
  }
  assert.deepEqual(delays, [2000, 4000, 8000, 16000, ...Array(6).fill(REASK_STEADY_MS)], 'backing off, then every 30 s')
  const late = L.onReask(view)!
  assert.equal(late.quiet, true, 'a steady re-ask shows no loading badge')
  assert.equal(L.onAnswer(late.id, { counties: [], scope: 'all' }).reaskIn, null, 'complete: stops')
  // a stale answer (superseded id) is ignored
  assert.equal(L.onAnswer(1, { scope: 'all' }).apply, false)
}
{
  // the answer turns complete: no more re-asks
  const L = new CountyCountsLoader()
  const r = L.start(view)
  L.onAnswer(r.id, { scope: 'states' })
  const rr = L.onReask(view)!
  assert.equal(L.onAnswer(rr.id, { scope: 'all' }).reaskIn, null)
  assert.equal(L.onReask(view), null)
}
{
  // a pan cancels the pending re-ask and re-arms it (no request made); a new view gets its own budget
  const L = new CountyCountsLoader()
  const r = L.start(view)
  L.onAnswer(r.id, { scope: 'partial', view_honoured: true })
  const p1 = L.onPan(shift(view, 0.1), true)
  assert.equal(p1.cancelReask, true)
  assert.equal(p1.request, null)
  assert.equal(p1.reaskIn, REASK_MS)
  const p2 = L.onPan(shift(view, 5), true)
  assert.ok(p2.request, 'left the answered area: asks')
  assert.equal(L.onReask(view), null, 'never two in flight')
  // a pan during a request inside its area: nothing new
  assert.equal(L.onPan(shift(view, 5.1), true).request, null)
  // failure frees the slot
  L.onFailed(p2.request!.id)
}

{
  // "states" stops after 5 re-asks, as before
  const L = new CountyCountsLoader()
  let r = L.start(view)
  let n = 0
  for (;;) {
    assert.equal(r.quiet, false)
    L.onAnswer(r.id, { counties: [], scope: 'states' })
    const rr = L.onReask(view)
    if (!rr) break
    r = rr
    n++
  }
  assert.equal(n, MAX_REASKS)
}
{
  // the map moves before the first answer (the server may take 20 s): the new view is asked at once
  const L = new CountyCountsLoader()
  const r = L.start(view)
  assert.equal(L.onPan(shift(view, 0.1), true).request, null, 'still inside the area asked')
  assert.equal(L.onPan(shift(view, 5), false).request, null, 'no circles there: nothing')
  const p = L.onPan(shift(view, 5), true)
  assert.ok(p.request && p.request.bounds!.min_lng > view.min_lng)
  assert.equal(L.onAnswer(r.id, { view_honoured: true }).apply, false, 'the old view is void')
  assert.equal(L.onAnswer(p.request!.id, { view_honoured: true, scope: 'view' }).apply, true)
  // asked without a view = the whole country: worth waiting for
  const W = new CountyCountsLoader()
  W.start(null)
  assert.equal(W.onPan(view, true).request, null)
}
for (const scope of ['partial', 'states']) {
  // A is not ready, B is complete, back to A: A is asked again, not left blank
  const L = new CountyCountsLoader()
  const B = shift(view, 5)
  L.onAnswer(L.start(view).id, { counties: [], scope, view_honoured: true })
  L.onAnswer(L.onPan(B, true).request!.id, { counties: [], scope: 'view', view_honoured: true })
  const back = L.onPan(view, true)
  assert.ok(back.request, `${scope}: back to a view that was not ready`)
  L.onAnswer(back.request!.id, { counties: [], scope: 'view', view_honoured: true })
  assert.equal(L.onPan(B, true).request, null, 'complete areas stay answered')
  assert.equal(L.onPan(view, true).request, null)
  // the same while B is still on its way
  const L2 = new CountyCountsLoader()
  L2.onAnswer(L2.start(view).id, { counties: [], scope, view_honoured: true })
  assert.ok(L2.onPan(B, true).request)
  assert.ok(L2.onPan(view, true).request)
  // left for a view with no circles and back: re-armed
  const L3 = new CountyCountsLoader()
  L3.onAnswer(L3.start(view).id, { counties: [], scope, view_honoured: true })
  assert.equal(L3.onPan(B, false).request, null)
  assert.equal(L3.onPan(view, true).reaskIn, REASK_MS)
}
{
  // a failed request asks again by itself, as in the app
  const L = new CountyCountsLoader(() => 0.5)
  let r = L.start(view)
  const waits: (number | null)[] = []
  for (;;) {
    const ms = L.onFailed(r.id, 503)
    waits.push(ms)
    if (ms === null) break
    r = L.onReask(view)!
  }
  assert.deepEqual(waits, [...RETRY_MS, null])
  assert.ok(L.onPan(view, true).request, 'every try used up: the next look at the map asks')
  // in the middle of a partial it never gives up; an answer starts the count anew
  const P = new CountyCountsLoader(() => 0.5)
  P.onAnswer(P.start(view).id, { scope: 'partial', view_honoured: true })
  for (let i = 0; i < 9; i++) assert.equal(P.onFailed(P.onReask(view)!.id, null), RETRY_MS[i] ?? REASK_STEADY_MS)
  assert.equal(P.onAnswer(P.onReask(view)!.id, { scope: 'all', view_honoured: true }).reaskIn, null)
  assert.equal(P.onReask(view), null)
  // refused: not asked again for this view; a new view still asks
  const R = new CountyCountsLoader()
  assert.equal(R.onFailed(R.start(view).id, 403), null)
  assert.equal(R.onReask(view), null)
  assert.ok(R.onPan(shift(view, 5), true).request)
  // an aborted (superseded) one changes nothing
  assert.equal(R.onFailed(1, 503), null)
  for (const s of [408, 429, 500, 503, undefined, null]) assert.ok(failureRetryable(s), String(s))
  for (const s of [400, 401, 403, 422]) assert.ok(!failureRetryable(s), String(s))
  assert.deepEqual([retryDelay(0, () => 0), retryDelay(0, () => 1)], [1400, 2600])
}

// 2. Partial answers never degrade the screen.
const prev = [
  { state: 'IL', county: 'Adams', count: 3, lat: 40.0, lng: -91.2, dot_count: 40 },
  { state: 'IN', county: 'Greene', count: 0, lat: 39.0, lng: -87.0, dot_count: 12 },   // parcel-only
]
const part = mergeCountyCounts(prev, [
  { state: 'IL', county: 'Adams', count: 4, lat: 40.3, lng: -91.0, dot_count: null },
  { state: 'IN', county: 'Greene', count: 0, lat: 39.1, lng: -87.1, dot_count: null },
  { state: 'MO', county: 'Clark', count: 2, lat: 40.4, lng: -91.7, dot_count: null },
], true)
const adams = part.find(c => c.county === 'Adams')!
assert.deepEqual([adams.count, adams.dot_count, adams.lat, adams.lng], [4, 40, 40.0, -91.2], 'keeps dots + position, updates listings')
const greene = part.find(c => c.county === 'Greene')!
assert.equal(countyCircleCount(greene), 12, 'parcel-only county not dropped')
assert.equal(countyCircleCount(part.find(c => c.county === 'Clark')!), 2, 'new county: listing count only')
// a full answer replaces as before
assert.equal(mergeCountyCounts(prev, [{ state: 'IL', county: 'Adams', count: 5, lat: 40, lng: -91, dot_count: 0 }])
  .find(c => c.county === 'Adams')!.dot_count, 0)
assert.equal(countyCircleCount({ count: 0, dot_count: null }), null, 'no "0" circle')
assert.equal(countyCircleCount({ count: null, dot_count: undefined }), null, 'no NaN')

// Wiring in the map.
const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(map.includes('const loader = new CountyCountsLoader()'))
assert.ok(map.includes('setCountyCounts(prev => mergeCountyCounts(prev, d?.counties, out.partial))'))
assert.ok(map.includes('controllers.forEach((c) => c.abort())'), 'older request aborted; aborted on unmount')
assert.ok(map.includes('}, 500)') && map.includes('loader.onPan(viewNow(), circlesNow())')
  && map.includes('const circlesNow = () => circlesShown(map.getZoom(), hasActiveFiltersRef.current, TRACT_TIER_MIN)'))
assert.ok(map.includes('armReask(loader.onFailed(req.id, e?.status))'))
assert.ok(map.includes('if (document.hidden || !circlesNow()) return') && map.includes("document.removeEventListener('visibilitychange', onVisible)"))
assert.ok(map.includes('clearReask()') && map.includes('const req = loader.onReask(viewNow())'))
assert.ok(map.includes('count: circleCount(c) as number,') && map.includes('countyCircleCount(addDots ? c : { ...c, dot_count: null })'))
console.log('PASS county counts by view')

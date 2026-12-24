// County circles by view (server contract 12/16). Run: node src/lib/countyCountsView.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  countyCountsUrl, padBounds, boundsCovered, circlesShown, answerScope, planAnswer, reaskDelay,
  CountyCountsLoader, mergeCountyCounts, countyCircleCount, REASK_MS, MAX_REASKS, type ViewBounds,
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
  const L = new CountyCountsLoader()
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
  assert.deepEqual(delays, [2000, 4000, 8000, 16000], 'each partial answer re-asked, backing off')
  assert.equal(L.onReask(view), null, 'at most 5 re-asks per view')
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
assert.ok(map.includes('}, 500)') && map.includes('loader.onPan(viewNow(), circlesShown(map.getZoom(), hasActiveFiltersRef.current, TRACT_TIER_MIN))'))
assert.ok(map.includes('clearReask()') && map.includes('const req = loader.onReask(viewNow())'))
assert.ok(map.includes('count: circleCount(c) as number,') && map.includes('countyCircleCount(addDots ? c : { ...c, dot_count: null })'))
console.log('PASS county counts by view')

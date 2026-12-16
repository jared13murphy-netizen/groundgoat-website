// County circles by view (backend c89ccaf). Run: node src/lib/countyCountsView.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  countyCountsUrl, padBounds, boundsCovered, circlesShown, answerScope, afterAnswer, mergeCountyCounts, REASK_MS, countyCircleCount,
} from './countyCountsView.ts'

const API = 'https://api.example'
const view = { min_lat: 40.123456, max_lat: 42.5, min_lng: -91.987654, max_lng: -88.1 }

// Request building: state scope exactly as today, then all four bounds, then filters.
assert.equal(countyCountsUrl(API, { stateFilter: 'IL', filterParamString: 'sale_status=sold', bounds: view }),
  `${API}/api/map/county-tract-counts?state=IL&min_lat=40.1235&max_lat=42.5&min_lng=-91.9877&max_lng=-88.1&sale_status=sold`)
assert.equal(countyCountsUrl(API, { stateFilter: '', filterParamString: 'sale_status=sold', bounds: view }),
  `${API}/api/map/county-tract-counts?min_lat=40.1235&max_lat=42.5&min_lng=-91.9877&max_lng=-88.1&sale_status=sold`)
// no view readable: today's URL exactly
assert.equal(countyCountsUrl(API, { stateFilter: 'IA,IL', filterParamString: 'x=1', bounds: null }),
  `${API}/api/map/county-tract-counts?state=IA,IL&x=1`)
const u = new URL(countyCountsUrl(API, { stateFilter: '', filterParamString: '', bounds: view }))
for (const k of ['min_lat', 'max_lat', 'min_lng', 'max_lng']) assert.ok(u.searchParams.has(k), `${k} always sent`)

// Padding + coverage: a small pan inside the padded area asks nothing.
const asked = padBounds(view)
assert.ok(boundsCovered({ ...view, min_lng: view.min_lng + 0.3, max_lng: view.max_lng + 0.3 }, [asked]))
assert.ok(!boundsCovered({ ...view, min_lng: view.min_lng + 3, max_lng: view.max_lng + 3 }, [asked]), 'a long pan asks again')
assert.ok(boundsCovered(view, [asked]), 'same view: no request')
assert.ok(boundsCovered({ min_lat: 41, max_lat: 41.5, min_lng: -90, max_lng: -89.5 }, [asked]), 'zoom in: covered')
assert.ok(!boundsCovered(view, []))
assert.deepEqual(padBounds({ min_lat: -89, max_lat: 89, min_lng: -179, max_lng: 179 }), { min_lat: -90, max_lat: 90, min_lng: -180, max_lng: 180 })

// Circles only with a filter on and below the tract tier.
assert.equal(circlesShown(7, true, 9), true)
assert.equal(circlesShown(9, true, 9), false)
assert.equal(circlesShown(7, false, 9), false)

// Answers and the re-ask rule.
assert.equal(answerScope({ counties: [], scope: 'view' }), 'view')
assert.equal(answerScope({ counties: [], scope: 'states' }), 'states')
assert.equal(answerScope({ counties: [] }), null, 'older server')
assert.deepEqual(afterAnswer('view', false), { remember: true, complete: false, reask: false })
assert.deepEqual(afterAnswer('all', false), { remember: false, complete: true, reask: false })
assert.deepEqual(afterAnswer(null, false), { remember: false, complete: true, reask: false }, 'older server: no pan asks, as today')
assert.deepEqual(afterAnswer('states', false), { remember: false, complete: false, reask: true })
assert.deepEqual(afterAnswer('states', true), { remember: false, complete: false, reask: false }, 'once only')
assert.equal(REASK_MS, 3000)
// "partial" (server warming: listing counts, dot_count null) = re-ask once, like "states".
assert.equal(answerScope({ counties: [], scope: 'partial' }), 'partial')
assert.deepEqual(afterAnswer('partial', false), { remember: false, complete: false, reask: true })
assert.deepEqual(afterAnswer('partial', true), { remember: false, complete: false, reask: false })
assert.equal(countyCircleCount({ count: 4, dot_count: null }), 4, 'listing count only')
assert.equal(countyCircleCount({ count: 4, dot_count: 6 }), 10)
assert.equal(countyCircleCount({ count: 0, dot_count: null }), null, 'no "0" circle')
assert.equal(countyCircleCount({ count: null, dot_count: undefined }), null, 'no NaN')
assert.equal(countyCircleCount({ count: 0, dot_count: 3 }), 3)
const mapSrc = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(mapSrc.includes('count: countyCircleCount(c) as number,') && !mapSrc.includes('c.count + (c.dot_count || 0)'))

// Merge: never drops circles already on screen; same county takes the new figure.
const a = [{ state: 'IL', county: 'Adams', count: 3, lat: 40, lng: -91 }, { state: 'IA', county: 'Lee', count: 1, lat: 40.6, lng: -91.4 }]
const merged = mergeCountyCounts(a, [{ state: 'IL', county: 'adams', count: 5, lat: 40, lng: -91, dot_count: 2 }, { state: 'MO', county: 'Clark', count: 2, lat: 40.4, lng: -91.7 }])
assert.equal(merged.length, 3)
assert.equal(merged.find(c => c.state === 'IL')!.count, 5)
assert.ok(merged.some(c => c.state === 'IA'), 'counties outside the new view stay')
assert.equal(mergeCountyCounts(a, undefined), a, 'junk answer: nothing changes')
assert.equal(mergeCountyCounts([], [null, 'x', { county: 'y' }]).length, 0)

// Wiring in the map.
const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(map.includes('fetchWithAuth(countyCountsUrl(API_URL, {') && map.includes('{ signal: mine.signal }'))
assert.ok(map.includes('ac?.abort()'), 'older request aborted')
assert.ok(map.includes('debounce = setTimeout(() => ask(false), 500)'), 'same 500 ms debounce as the tract loader')
assert.ok(map.includes('setCountyCounts(prev => mergeCountyCounts(prev, d.counties))'))
assert.ok(map.includes('reaskTimer = setTimeout(() => ask(true), REASK_MS)'))
assert.ok(map.includes("map.off('moveend', onMoveEnd)") && map.includes('if (reaskTimer) clearTimeout(reaskTimer)'))
console.log('PASS county counts by view')

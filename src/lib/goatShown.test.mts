// The report of what a Goat Search put on screen. Run: node src/lib/goatShown.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { answerRows, dotsArea, reportShown, viewHolds } from './goatShown.ts'

const sent = []
const ok = async (b) => { sent.push(b) }
const tick = () => new Promise((r) => setTimeout(r, 0))

// Only the three fields, once per search.
reportShown(ok, 'search-a', 491, true)
reportShown(ok, 'search-a', 12, false)
await tick()
assert.deepEqual(sent, [{ search_id: 'search-a', shown_count: 491, map_moved: true }])
// map_moved only for an answer that should move the map; 0 is reported.
sent.length = 0
reportShown(ok, 'search-b', 0)
await tick()
assert.deepEqual(sent, [{ search_id: 'search-b', shown_count: 0 }])
// No search id (clear search, Show Owned Ground): nothing.
sent.length = 0
reportShown(ok, undefined, 5, true)
await tick()
assert.equal(sent.length, 0)
// An older server's 404, or no network: nothing thrown, never sent again, and
// the caller is never made to wait.
let tries = 0
for (const [id, post] of [
  ['search-c', async () => { tries++; throw Object.assign(new Error('HTTP 404'), { httpStatus: 404 }) }],
  ['search-d', () => { tries++; throw new Error('Network request failed') }],
  ['search-e', () => { tries++; return new Promise(() => {}) }],
]) assert.equal(reportShown(post, id, 1), undefined)
await tick(); await tick()
assert.equal(tries, 3)

const nash = { south: 35.4, north: 36.9, west: -87.7, east: -85.9 }
assert.equal(viewHolds({ south: 35, north: 37.4, west: -88, east: -85.5 }, nash), true)
assert.equal(viewHolds({ south: 40.2, north: 40.6, west: -91.4, east: -90.9 }, nash), false, 'still on Hancock County')
assert.equal(viewHolds(null, nash), false)
assert.deepEqual(dotsArea([{ lat: 1, lng: 2 }, { lat: 3, lng: -1 }]), { south: 1, north: 3, west: -1, east: 2 })
assert.equal(dotsArea([]), null)
assert.equal(answerRows({ table: { rows: [[1], [2]] }, stats: [1] }), 2)
assert.equal(answerRows({ table: null, chart: { data: [1, 2, 3] }, stats: [] }), 3)
assert.equal(answerRows({ stats: [1] }), 1)
assert.equal(answerRows({ stats: [] }), 0)
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
// Wiring: the search id reaches the map with each kind of answer.
const panel = read('../components/portal/MapChatPanel.tsx')
assert.ok(panel.includes("onOwnerParcels?.(orp, body.reply || '', null, searchId)"))
assert.ok(panel.includes('onApplyFilters(af, !!body.clear_unspecified, false, searchId)'))
assert.ok(panel.includes('reportShown(postShown, searchId, answerRows(body.analytics_response))'))
const map = read('../components/map/ExploreMap.tsx')
assert.ok(map.includes('void tellShown(accepted.length)'))
assert.ok(map.includes('void tellShown(0)'))
assert.ok(!/await tellShown/.test(map), 'never waited for')
assert.ok(read('./goatShownSend.ts').includes('/api/map/chat-filter/shown'))
console.log('goatShown: ok')

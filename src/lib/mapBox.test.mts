// Map boxes are never sent inside-out (owner 12/23, Kentucky). Run: node src/lib/mapBox.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isUsableBox, intersectBoxes, searchDotsBox, type Box } from './mapBox.ts'

const KY: Box = { south: 36.497, north: 39.147, west: -89.571, east: -81.964 }
// The Story County, IA view (padded 25%) the map was still showing when
// "hunting land sales in kentucky" ran — production 12/23 19:38:43 UTC.
const STORY_IA: Box = { south: 41.70596709340872, north: 42.3659, west: -94.1561, east: -92.77398018761772 }

// The old code clipped the view to the state like this and sent it as is:
const oldClip = {
  south: Math.max(STORY_IA.south, KY.south), north: Math.min(STORY_IA.north, KY.north),
  west: Math.max(STORY_IA.west, KY.west), east: Math.min(STORY_IA.east, KY.east),
}
assert.deepEqual(oldClip, { south: 41.70596709340872, north: 39.147, west: -89.571, east: -92.77398018761772 },
  'reproduces the exact inside-out box production received')
assert.equal(isUsableBox(oldClip), false)

// Fixed: the two boxes do not touch, so the first request asks for the state.
assert.equal(intersectBoxes(STORY_IA, KY), null)
assert.deepEqual(searchDotsBox(STORY_IA, KY), KY)

// Map already over the state: the view, clipped to the state (as before).
const overKY: Box = { south: 37, north: 38, west: -86, east: -84 }
assert.deepEqual(searchDotsBox(overKY, KY), overKY)
const halfIn: Box = { south: 38.5, north: 40, west: -85, east: -84 }
assert.deepEqual(searchDotsBox(halfIn, KY), { south: 38.5, north: 39.147, west: -85, east: -84 })

// Map not laid out yet (zero-size canvas gives a point box) or no view at all.
const point: Box = { south: 39.8, north: 39.8, west: -98.5, east: -98.5 }
assert.equal(isUsableBox(point), false)
assert.deepEqual(searchDotsBox(point, KY), KY)
assert.deepEqual(searchDotsBox(null, KY), KY)
assert.equal(isUsableBox({ south: NaN, north: 1, west: 0, east: 1 }), false)
assert.equal(isUsableBox({ south: 0, north: 1, west: 2, east: 1 }), false)
assert.equal(searchDotsBox(null, { south: 1, north: 0, west: 0, east: 1 }), null)

// Every path that sends a map box to the server goes through the rule.
const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.match(src, /searchDotsBox\(/, 'Goat Search first dots request uses searchDotsBox')
assert.match(src, /if \(!isUsableBox\(bounds\)\) return/, 'fetchDurableDotsForBounds refuses an unusable box')
assert.match(src, /if \(!isUsableBox\(\{ south: min_lat, north: max_lat, west: min_lng, east: max_lng \}\)\) return/,
  'loadTractsForBounds refuses an unusable box')
assert.doesNotMatch(src, /south: Math\.max\(vb\.getSouth\(\) - padLat, qSouth\)/, 'old inside-out clip is gone')
const cc = readFileSync(new URL('./countyCountsView.ts', import.meta.url), 'utf8')
assert.match(cc, /usableView\(opts\.bounds\)/, 'county circle requests drop an unusable view box')
const { countyCountsUrl } = await import('./countyCountsView.ts')
assert.equal(countyCountsUrl('A', { stateFilter: 'KY', filterParamString: 'x=1',
  bounds: { min_lat: 41.706, max_lat: 39.147, min_lng: -89.571, max_lng: -92.774 } }),
  'A/api/map/county-tract-counts?state=KY&x=1')
console.log('mapBox tests passed')

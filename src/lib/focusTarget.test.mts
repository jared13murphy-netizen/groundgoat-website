// Run: node src/lib/focusTarget.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseFocusParams, shouldFly } from './focusTarget.ts'

const q = (o: Record<string, string>) => (k: string) => (k in o ? o[k] : null)
assert.deepEqual(parseFocusParams(q({ focusLat: '38.5', focusLng: '-98.2', focusZoom: '10' })), { lat: 38.5, lng: -98.2, zoom: 10 })
assert.deepEqual(parseFocusParams(q({ focusLat: '42.03', focusLng: '-93.62' })), { lat: 42.03, lng: -93.62, zoom: 15 })
assert.equal(parseFocusParams(q({ focusLat: '42' })), null)
assert.equal(parseFocusParams(q({ focusLat: 'x', focusLng: '1' })), null)
assert.equal(parseFocusParams(q({ focusLat: '95', focusLng: '1' })), null)
assert.equal(parseFocusParams(q({ focusLat: '40', focusLng: '-200' })), null)
assert.equal(parseFocusParams(q({ focusLat: '40', focusLng: '-90', focusZoom: '99' }))!.zoom, 20)
assert.equal(parseFocusParams(q({ focusLat: '40', focusLng: '-90', focusZoom: 'big' }))!.zoom, 15)

// The map flies whenever it becomes ready, however long that takes, once.
const t = { lat: 38.5, lng: -98.2, zoom: 10 }
assert.equal(shouldFly(t, false, null), false, 'not ready: wait (target kept)')
assert.equal(shouldFly(t, true, null), true, 'ready later (e.g. 30 s): fly')
assert.equal(shouldFly(t, true, t), false, 'once per target')
assert.equal(shouldFly({ ...t }, true, t), true, 'a new target (same spot clicked again) flies again')
assert.equal(shouldFly(null, true, null), false)

// No timer drops the target any more; the map clears it after flying.
const page = readFileSync(new URL('../app/access/page.tsx', import.meta.url), 'utf8')
assert.ok(!/setTimeout\(\(\) => setZoomToLocation\(null\)/.test(page), 'no timed clear')
assert.ok(page.includes('onZoomToLocationDone={() => setZoomToLocation(null)}'))
const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(map.includes('shouldFly(zoomToLocation, !!mapRef.current && mapLoaded, lastFlownRef.current)') && map.includes('onZoomToLocationDone?.()'))
console.log('PASS focus target')

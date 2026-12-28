// Run: node src/lib/countyPins.test.mts
// Owner 12/28: a count circle said "7", the click showed an empty map.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  CIRCLES_STOP_ZOOM, pointsBox, clickedCountyName, openedFrom, openedAfterMove, openedFilter, LatestClick, type OpenedCounty,
} from './countyPins.ts'
import { pinMinZoom, tileDotMinZoom } from './pinZooms.ts'

const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('  ok  ' + name) }
const FLOOR = 12
const APACHE: OpenedCounty = { state: 'AZ', county: 'Apache', name: 'Apache (AZ)', from: 8, tractIds: ['t1'] }

/** Would this county's sale draw as a dot / as part of its circle at `z`? */
const drawn = (z: number, county: string, opened: OpenedCounty | null, filteredFrom: number | null = CIRCLES_STOP_ZOOM) => {
  const f = openedFilter(opened, 'own') // ['any', ['>=', ['zoom'], 9], own]
  const passes = !f || Math.floor(z) >= (f[1] as any[])[2] || county === opened!.county
  const floor = Math.min(pinMinZoom({ filteredFrom }, FLOOR), opened?.from ?? Infinity)
  return {
    circle: z < CIRCLES_STOP_ZOOM && !(opened && county === opened.county),
    dot: z >= floor && z < tileDotMinZoom({}, FLOOR) && passes,
    tile: z >= tileDotMinZoom({}, FLOOR),
  }
}
const count = (d: ReturnType<typeof drawn>) => Number(d.circle) + Number(d.dot) + Number(d.tile)

t('filters on: every county draws exactly one of circle / dots / tile dots', () => {
  for (let z = 3; z <= 18; z += 0.05) assert.equal(count(drawn(z, 'Apache', null)), 1, `z ${z}`)
  for (let z = APACHE.from; z <= 18; z += 0.05) for (const c of ['Apache', 'Navajo']) {
    assert.equal(count(drawn(z, c, APACHE)), 1, `${c} z ${z}, Apache open`)
  }
})
t('a click landing at 8.5: that county as dots, its neighbour keeps its circle', () => {
  assert.equal(openedFrom(8.5), 8)
  assert.deepEqual(drawn(8.5, 'Apache', APACHE), { circle: false, dot: true, tile: false })
  assert.deepEqual(drawn(8.5, 'Navajo', APACHE), { circle: true, dot: false, tile: false })
  assert.equal(openedFrom(9), null)
  assert.equal(openedFrom(10.8), null)
})
t('pan away, zoom in and back: other counties still show circles; zooming out closes it', () => {
  assert.equal(openedAfterMove(APACHE, 8.5), APACHE) // a pan
  assert.equal(drawn(8.5, 'Maricopa', openedAfterMove(APACHE, 8.5)).circle, true)
  assert.equal(drawn(8.5, 'Maricopa', openedAfterMove(APACHE, 10)).circle, true)
  assert.equal(openedAfterMove(APACHE, 7.9), null)
  assert.equal(openedAfterMove(null, 5), null)
})
t('below 9 nothing loads for the view, whatever the counts answered (or failed to)', () => {
  assert.equal(pinMinZoom({ filteredFrom: CIRCLES_STOP_ZOOM }, FLOOR), 9)
  // the load gate never follows an opened county; only what draws does
  assert.match(src, /const zoomFloor = durableDotMinZoom\(\)\n/)
  assert.match(src, /const durableDotMinZoom = \(\) => pinMinZoom\(\n\s+\{ search: searchActiveRef\.current, comp: !!subjectTractIdRef\.current, filteredFrom: filteredFromRef\.current \},/)
  assert.match(src, /if \(!county && map && map\.getZoom\(\) < 8\.5\) return/)
})
t('two clicks: only the last moves the map', () => {
  const c = new LatestClick()
  const a = c.begin(), b = c.begin()
  assert.equal(a(), false)
  assert.equal(b(), true)
})
t('slow answer: a move meanwhile cancels the click', () => {
  const c = new LatestClick()
  const a = c.begin()
  c.cancel()
  assert.equal(a(), false)
  assert.match(src, /const onMoveStart = \(\) => click\.cancel\(\)/)
  assert.match(src, /if \(!isLatest\(\) \|\| mapRef\.current !== map \|\| mapInteractionSuspendedRef\.current\n\s+\|\| subjectTractIdRef\.current \|\| searchActiveRef\.current !== searchAtClick\) return/)
  assert.match(src, /setCountyCounts\(\[\]\)\n\s+circleClickRef\.current\.cancel\(\)\n\s+setOpenedCounty\(null\)/) // new filters
})
t('Apply with nothing changed keeps the sales on the map', () => {
  const apply = src.slice(src.indexOf('const applyFilters = () => {'), src.indexOf('const resetFilters = () => {'))
  const guard = apply.indexOf('if (JSON.stringify(committed) !== JSON.stringify(appliedFilters)) {')
  assert.ok(guard > 0 && guard < apply.indexOf('durableDotsByIdRef.current.clear()'))
})
t('no filter, Mailings, Goat Search and Find Comps keep their floors', () => {
  assert.equal(pinMinZoom({}, FLOOR), 12)
  assert.equal(pinMinZoom({ filteredFrom: null }, FLOOR), 12)
  assert.equal(pinMinZoom({ search: true, filteredFrom: 9 }, FLOOR), 0)
  assert.equal(pinMinZoom({ comp: true, filteredFrom: 9 }, FLOOR), 9)
  assert.equal(tileDotMinZoom({ comp: true }, FLOOR), 11)
  assert.match(src, /const filteredFrom = hasActiveFilters && !mailingsOpen \? CIRCLES_STOP_ZOOM : null/)
  assert.match(src, /const drawnCounty = subjectTractId \|\| searchActive \|\| mailingsOpen \? null : openedCounty/)
})
t('price labels keep their zoom when only a filter is on', () => {
  assert.match(src, /const labelFloor = pinMinZoom\(\{ \.\.\.mode, filteredFrom: null \}, TRACT_PIN_MIN_ZOOM\)/)
})
t('loaded dots stop exactly where the tile dots start', () => {
  assert.equal(src.match(/\? durableDotMaxZoom\(\) : 24/g)?.length, 2)
  assert.doesNotMatch(src, /\? REGRID_MIN_ZOOM : 24/)
})
t('the box holds every sale, not the county centre', () => {
  assert.deepEqual(pointsBox([{ lat: 34.1, lng: -109.4 }, { lat: 35.2, lng: -109.9 }, { lat: null, lng: 1 }]),
    { south: 34.1, north: 35.2, west: -109.9, east: -109.4 })
  assert.equal(pointsBox([]), null)
  assert.equal(clickedCountyName('AZ', 'Apache'), 'Apache (AZ)')
  assert.match(src, /else openCountyCircleRef\.current\(/)
})
t('Show Sales off: a click never asks for sale dots', () => {
  assert.match(src, /const wantDots = salesVis\.countyCountAddsSaleDots && !hideParcelDotsForFilters/)
})
console.log(`countyPins: ${n} passed`)

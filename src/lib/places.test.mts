// Places (owner 12/28). node src/lib/places.test.mts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { PIN_H } from './mapPin.ts'
import { detailTile, placeInTile, placeNeedsDetails } from './placeDetails.ts'
import {
  PLACE_CATS, PLACE_GROUPS, PLACE_LABELS, PLACES_MINZOOM, placeCatFilter, PLACE_PIN_SIZE, PLACE_PIN_TOP, directionsUrl, placeCatsFor, placeFileKind, placeFilesIn, placeFilesInView, milesBetween, placeAddressLine, placeLabelCase, placeTitleLines,
} from './places.ts'

const only = placeCatsFor

assert.equal(placeCatsFor('none').length, 0); assert.equal(placeCatsFor('all').length, 19)
// every category has an icon and a kind, every row has a category
for (const c of PLACE_CATS) assert.ok(existsSync(new URL(`../../public/map-icons/gg-poi-${c.cat}.png`, import.meta.url)), c.cat)
for (const g of PLACE_GROUPS) assert.ok(PLACE_CATS.some((c) => c.group === g.key), g.key)
assert.equal(new Set(PLACE_CATS.map((c) => c.cat)).size, 19)
assert.deepEqual(only('boat_ramps').map((c) => c.cat), ['boat_ramp', 'access_point'])

// owner 12/28: every word of a label is capitalised
for (const l of [...PLACE_GROUPS, ...PLACE_CATS].map((x) => x.label).concat(Object.values(PLACE_LABELS))) assert.ok(/^[A-Z][a-z]+( [A-Z][a-z]+)*$/.test(l), l)
assert.deepEqual([PLACE_LABELS.all, PLACE_LABELS.none], ['Show All', 'Hide Places'])

assert.equal(placeLabelCase('Coffee shop'), 'Coffee Shop'); assert.equal(placeLabelCase('Breakfast and brunch restaurant'), 'Breakfast and Brunch Restaurant')
assert.equal(placeLabelCase(undefined), '')
// every kind starts at zoom 9, and the map never asks for zooming in to see places (owner 12/30: as in Google and Apple maps)
assert.equal(PLACES_MINZOOM, 9); assert.ok(PLACE_GROUPS.every((g) => !('zoom' in g)))

// what a layer draws (the app's test holds the same): every place of the kinds at every zoom, nothing held back (owner 12/30)
// one choice alone draws the places of its own limit, Show All those of the limit for all kinds together
assert.deepEqual(placeCatFilter(only('banks')), ['all', ['in', ['get', 'cat'], ['literal', ['bank']]], ['!=', ['get', 'only'], 'all']])
assert.deepEqual(placeCatFilter(only('community'))[2], ['!=', ['get', 'only'], 'all']); assert.deepEqual(placeCatFilter(only('all'))[2], ['!=', ['get', 'only'], 'kind'])
assert.ok(!JSON.stringify(placeCatFilter(only('all'))).includes('zoom'))
// one pin size at every zoom, never smaller than a grain elevator pin (grainBids.ts); one way to draw a pin
assert.equal(PLACE_PIN_SIZE, 0.85); assert.equal(PLACE_PIN_TOP, PIN_H * PLACE_PIN_SIZE)
const grainSrc = readFileSync(new URL('./grainBids.ts', import.meta.url), 'utf8')
assert.ok(grainSrc.includes("['zoom'], 7, 0.55, 9, 0.8, TAG_ZOOM - 0.01, 0.85, TAG_ZOOM, 1]") && grainSrc.includes('drawPinBody('))
// the glyph in a pin is the panel's own file, not recoloured (owner 12/30: the same colour in both)
const pinSrc = readFileSync(new URL('./mapPin.ts', import.meta.url), 'utf8')
assert.ok(pinSrc.includes('ctx.drawImage(glyph,') && !pinSrc.includes('globalCompositeOperation'))
// tapped zoomed out: the pin has only its kind and number; every field comes from its zoom 17 tile
assert.ok(placeNeedsDetails({ cat: 'school' }) && placeNeedsDetails(null)); assert.ok(!placeNeedsDetails({ id: 'a' }) && !placeNeedsDetails({ osm: 'w1' }))
assert.deepEqual(detailTile([-91.133244, 40.415881]), { z: 17, x: 32355, y: 49422 })
{
  const vi = (n: number): number[] => (n > 127 ? [(n % 128) | 128, ...vi(Math.floor(n / 128))] : [n])
  const f = (n: number, b: number[]) => [...vi(n * 8 + 2), ...vi(b.length), ...b], s = (t: string) => [...Buffer.from(t)]
  const keys = ['cat', 'name'], values = ['school', 'Middle', 'Primary', 'church', 'Far']
  const pt = (id: number, cat: number, name: number, x: number, y: number) => f(2, [8, ...vi(id), ...f(2, [0, cat, 1, name]), 24, 1, ...f(4, [9, ...vi(x * 2), ...vi(y * 2)])])
  const tile = new Uint8Array(f(3, [...f(1, s('poi')), ...pt(7, 0, 1, 100, 100), ...pt(200000000, 0, 2, 500, 500), ...pt(7, 3, 2, 100, 100), ...pt(7, 0, 4, 4000, 4000),
    ...keys.flatMap((k) => f(3, s(k))), ...values.flatMap((v) => f(4, f(1, s(v)))), 40, ...vi(4096), 120, 2])).buffer
  const t = { z: 17, x: 32352, y: 49408 }, near: [number, number] = [32352.03 / 131072 * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * 49408.03 / 131072))) * 180 / Math.PI]
  const name = (id: any, cat = 'school') => placeInTile(tile, t, { id, properties: { cat }, at: near })?.name
  assert.equal(name(7), 'Middle'); assert.equal(name('7'), 'Middle') // two with one number: the closest, and of the same kind
  assert.equal(name(200000000), 'Primary'); assert.equal(name(8), undefined); assert.equal(name(7, 'bank'), undefined)
  assert.equal(placeInTile(new ArrayBuffer(0), t, { id: 7, properties: { cat: 'school' }, at: near }), null)
}
const layerSrc = readFileSync(new URL('../components/map/placesLayer.ts', import.meta.url), 'utf8')
assert.ok(!layerSrc.includes("'symbol-sort-key':") && layerSrc.includes("'symbol-z-order': 'source'")) // one draw per tile, not one per rank
assert.ok(layerSrc.includes("'icon-allow-overlap': true, 'icon-ignore-placement': true") && layerSrc.includes("'text-optional': true")) // nothing hides a pin
assert.ok(layerSrc.includes("'icon-anchor': 'bottom', 'icon-size': PLACE_PIN_SIZE") && layerSrc.includes('drawPlacePin('))
assert.ok(layerSrc.includes("'text-field': ['step', ['zoom'], '', 13,"))

// only the new archives, never the retired <ST>_poi and <ST>_places ones
const listing = ['IA_poi.pmtiles', 'IA_places.pmtiles', 'IA_places_osm.pmtiles', 'IA_places2.pmtiles', 'IA_places3.pmtiles', 'IA_places3_osm.pmtiles', 'IL_places3.pmtiles', 'IL_places3_osm.pmtiles',
  'MT_places3.pmtiles', 'AK_places3.pmtiles', 'DC_places3.pmtiles', 'manifest.json', 'IA_places3.pmtiles.tmp']
const files = placeFilesIn(listing)
assert.equal(files.length, 7)
assert.ok(files.every((f) => f.includes('_places3')))
assert.equal(placeFileKind('IA_places3_osm.pmtiles'), 'osm'); assert.equal(placeFileKind('IA_places3.pmtiles'), 'overture')

// only states in view, only the kind of archive a chosen category is in
const ames = { west: -93.9, south: 41.9, east: -93.4, north: 42.2 }
assert.deepEqual(placeFilesInView(files, ames, only('all')), ['IA_places3_osm.pmtiles', 'IA_places3.pmtiles'])
assert.deepEqual(placeFilesInView(files, ames, only('fuel')), ['IA_places3.pmtiles'])
assert.deepEqual(placeFilesInView(files, ames, only('community')), ['IA_places3_osm.pmtiles'])
assert.deepEqual(placeFilesInView(files, ames, only('none')), [])
// a state line shows both states; an archive the server lacks is never asked for
assert.deepEqual(placeFilesInView(files, { west: -91.3, south: 41.3, east: -90.9, north: 41.6 }, only('food')), ['IA_places3.pmtiles', 'IL_places3.pmtiles'])
assert.deepEqual(placeFilesInView(files, { west: -97.3, south: 31.4, east: -97, north: 31.7 }, only('food')), [])
// Alaska on both sides of the date line
assert.deepEqual(placeFilesInView(files, { west: 173, south: 52, east: 174, north: 53 }, only('fuel')), ['AK_places3.pmtiles'])
assert.deepEqual(placeFilesInView(files, { west: -150, south: 61, east: -149, north: 62 }, only('fuel')), ['AK_places3.pmtiles'])

assert.equal(directionsUrl(42.0126291234, -93.678246), 'https://www.google.com/maps/dir/?api=1&destination=42.012629,-93.678246')

// addresses: ALL CAPS shown in normal case, anything else as it came
for (const [street, city, want] of [
  ['1114 SOUTH DAKOTA AVE', 'AMES', '1114 South Dakota Ave, Ames'],
  ['2305 240TH ST', 'BOONE', '2305 240th St, Boone'],
  ['101 1ST AVE NE', 'CEDAR RAPIDS', '101 1st Ave NE, Cedar Rapids'],
  ['4500 N US-30', 'MISSOURI VALLEY', '4500 N US-30, Missouri Valley'],
  ['1820 IA-17', 'WEBSTER CITY', '1820 IA-17, Webster City'],
  ['12750 US HWY 69 S', null, '12750 US Hwy 69 S'],
  ['900 FM 1460', 'GEORGETOWN', '900 FM 1460, Georgetown'],
  ['77 CR 210 W', 'O\'FALLON', '77 CR 210 W, O\'Fallon'],
  ['W4021 CTH W', 'FOND DU LAC', 'W4021 CTH W, Fond du Lac'],
  ['PO BOX 88', 'MCCOOK', 'PO Box 88, McCook'],
  ['P.O. BOX 12', 'ST. MARY\'S', 'P.O. Box 12, St. Mary\'s'],
  ['200 MCDONALD DR STE B', 'WINSTON-SALEM', '200 McDonald Dr Ste B, Winston-Salem'],
  ['12B MAIN ST UNIT AB', 'THE DALLES', '12B Main St Unit AB, The Dalles'],
  ['3500 CO RD 12', 'CAÑON CITY', '3500 Co Rd 12, Cañon City'],
  ['88 ELM CT 5', 'LA PORTE', '88 Elm Ct 5, La Porte'],
  ['335 N Walnut St', 'COLFAX', '335 N Walnut St, Colfax'],
  ['10 McKinley AVE sw', 'DeWitt', '10 McKinley AVE sw, DeWitt'],
  ['', undefined, ''],
] as const) assert.equal(placeAddressLine({ street, city }), want)

// a place with no name says its kind once, in every category (owner 12/29)
for (const { label } of PLACE_CATS) {
  for (const none of [undefined, null, '', ' ', label, label.toUpperCase()]) {
    assert.deepEqual(placeTitleLines(none, label, ''), { name: label, sub: '' })
    assert.deepEqual(placeTitleLines(none, label, 'Ames'), { name: label, sub: 'Ames' })
  }
  assert.deepEqual(placeTitleLines('Big Creek', label, 'Polk City'), { name: 'Big Creek', sub: `${label} · Polk City` })
}
assert.deepEqual(placeTitleLines('Big Creek', 'Boat Ramp', ''), { name: 'Big Creek', sub: 'Boat Ramp' })

// the map: every paying subscriber (accessGate.test.mts), like the other layers; removed when off, the old layer gone
const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(src.includes("const placesOn = places !== 'none' && layersEnabled && placeFiles.length > 0"))
assert.ok(src.includes('setLayersEnabled(canUseLayersAndPlaces(me))') && src.split('setLayersEnabled(').length === 2)
assert.ok(!/placesHint|placesTooFar/.test(src)) // no "Zoom in to see" for places
assert.ok(src.includes('if (!placesOn) { removePlaces(map); return }'))
assert.ok(!src.includes('Show Places') && src.includes('label={PLACE_LABELS.tool}') && src.includes('<PlacesPanel'))
// the website's Places is a My Maps tile right after Layers, opening inside My Maps; no button on the map (owner 12/29)
const tools = src.slice(src.indexOf('>Map Tools</MyMapsSectionLabel>'), src.indexOf('>Show on Map</MyMapsSectionLabel>'))
const tileAt = (label: string) => tools.indexOf(`label=${label}`)
assert.ok(tileAt('"Layers"') > 0 && tileAt('"Layers"') < tileAt('{PLACE_LABELS.tool}') && tileAt('{PLACE_LABELS.tool}') < tileAt('"Map Year"'))
assert.match(tools, /\{layersEnabled && placeFiles\.length > 0 && \(\s*<UtilityTile\s*icon=\{<PlacesIcon size=\{20\} \/>\}\s*label=\{PLACE_LABELS\.tool\}\s*active=\{placesOn\}\s*onClick=\{\(\) => setUtilitiesView\('places'\)\}/)
assert.match(src, /\{utilitiesView === 'places' && layersEnabled && placeFiles\.length > 0 && \(\s*<PlacesPanel /)
assert.ok(src.split('<PlacesPanel').length === 2 && src.split('<PlacesIcon').length === 2)
assert.ok(!readFileSync(new URL('../components/map/PlacesPanel.tsx', import.meta.url), 'utf8').includes('places-button'))
// the pop-up never makes the browser ask for the person's location
const popupSrc = readFileSync(new URL('../components/map/placePopup.ts', import.meta.url), 'utf8')
assert.ok(popupSrc.includes('whereAmI(navigator, localStorage, false,') && !popupSrc.includes('getCurrentPosition')) // false = never ask (placeSearch.test.mts)
const dsm = milesBetween({ lat: 41.5868, lng: -93.625 }, { lat: 42.0308, lng: -93.6319 })
assert.ok(dsm > 30.5 && dsm < 30.9, String(dsm))
for (const f of ['nationalLayers.ts', 'LayersPanel.tsx']) {
  assert.ok(!/Points of interest|'poi'/.test(readFileSync(new URL(`../components/map/${f}`, import.meta.url), 'utf8')), f)
}
// one tap at a time: a newer tap, or places turned off, stops an earlier one still waiting
assert.ok(src.includes('const tap = ++taps') && src.includes('if (fields && alive()) popup = openPlacePopup(map, f, fields, fields.found ? clearFoundPlace : undefined)'))
assert.ok(src.includes('return () => {\n      taps++\n      popup?.remove()'))
console.log('places: all passed')

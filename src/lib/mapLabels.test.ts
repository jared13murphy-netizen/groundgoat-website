/**
 * "Show labels" switch + saved-project label zoom (owner 12/21).
 * No test harness in this repo: run with
 *   node src/lib/mapLabels.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  isParcelOrTractLabelLayer, parcelTractLabelLayers, labelLayerVisibility, labelsOnFromStored,
  SAVED_PROJECT_LABEL_MIN_ZOOM, MAP_LABELS_PREF_KEY,
} from './mapLabels.ts'

// On by default; only an explicit 'off' turns it off.
assert.equal(labelsOnFromStored(null), true)
assert.equal(labelsOnFromStored(undefined), true)
assert.equal(labelsOnFromStored('on'), true)
assert.equal(labelsOnFromStored('garbage'), true)
assert.equal(labelsOnFromStored('off'), false)
assert.equal(MAP_LABELS_PREF_KEY, 'gg_map_labels')

// The switch ANDs with each layer's own rule; it never shows a layer its
// own rule hides (saved projects off, owner search running).
assert.equal(labelLayerVisibility(true), 'visible')
assert.equal(labelLayerVisibility(false), 'none')
assert.equal(labelLayerVisibility(true, false), 'none')
assert.equal(labelLayerVisibility(false, true), 'none')
assert.equal(labelLayerVisibility(true, true), 'visible')

// Every parcel and tract text layer is covered (per-state and legacy ids).
for (const id of [
  'parcels-il-label', 'parcels-ia-label', 'regrid-parcels-label',
  'parcels-mn-owner-label', 'regrid-parcels-owner-label',
  'admin-parcel-label-wi',
  'neighbor-polygon-label',
  'tract-pin-labels', 'tract-pin-labels-auction',
  'my-tracts-label',
]) assert.equal(isParcelOrTractLabelLayer(id), true, id)

// Lines, fills, pins, dots and non-parcel names are NOT touched.
for (const id of [
  'parcels-il-line', 'parcels-il-fill', 'parcels-il-hover', 'regrid-parcels-line',
  'parcel-sale-pin-plus', 'parcel-sale-pin-plus-il', 'parcel-sale-dots-durable-symbol', 'parcel-sale-dots-durable-circle',
  'tract-pin-circles', 'tract-pin-plus', 'tract-pin-dots-auction-keepout', 'tract-polygon-fill', 'tract-polygon-line',
  'my-tracts-fill', 'my-tracts-line', 'my-tract-shapes-fill', 'my-tract-shapes-line',
  'county-labels', 'town-labels', 'county-count-labels', 'gg-street-names-label',
  'parcel-enrichment-labels-text', 'parcel-enrichment-ssurgo-soils-label',
  'admin-parcel-line-wi', 'admin-parcel-fill-wi', 'neighbor-polygon-line',
]) assert.equal(isParcelOrTractLabelLayer(id), false, id)

assert.deepEqual(
  parcelTractLabelLayers([{ id: 'parcels-il-fill' }, { id: 'parcels-il-label' }, { id: 'county-labels' }, { id: 'tract-pin-labels' }]),
  ['parcels-il-label', 'tract-pin-labels'],
)
assert.deepEqual(parcelTractLabelLayers(null), [])

// Saved project names: zoomed way in only (outlines show at every zoom).
assert.equal(SAVED_PROJECT_LABEL_MIN_ZOOM, 15)

// ── Coverage proof against the map itself ─────────────────────────────
// Every symbol layer ExploreMap.tsx adds is either a parcel/tract label the
// switch covers, or listed here as deliberately NOT a parcel/tract label.
// A new symbol layer fails this test until someone decides which it is.
const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
const ids: string[] = []
const re = /id:\s*([^\n]+?),\s*\n(?:\s*\/\/[^\n]*\n)*\s*type:\s*'symbol'/g
let m: RegExpExecArray | null
while ((m = re.exec(src))) ids.push(m[1].trim())
const COVERED: Record<string, string> = {
  "'my-tracts-label'": 'my-tracts-label',
  "'tract-pin-labels'": 'tract-pin-labels',
  "'tract-pin-labels-auction'": 'tract-pin-labels-auction',
  "'neighbor-polygon-label'": 'neighbor-polygon-label',
  "parcelLayerId(sp, 'label')": 'parcels-il-label',
  'labelId': 'admin-parcel-label-il',
}
const NOT_PARCEL_OR_TRACT_TEXT = new Set([
  "'county-labels'", "'town-labels'", "'county-count-labels'",
  "'tract-pin-dots-auction-keepout'", // draws nothing; keeps labels off auction dots
  "'tract-pin-plus'", 'DURABLE_DOT_PLUS_LAYER', "parcelLayerId(sp, 'sale')", // dots / "+" glyphs
  'LYR_SOILS_LABEL', 'LYR_LABELS', 'LYR_LABELS_WC', // Layers overlay (soil) text
])
assert.ok(ids.length >= 15, `found ${ids.length} symbol layers`)
for (const id of ids) {
  if (id in COVERED) {
    assert.equal(isParcelOrTractLabelLayer(COVERED[id]), true, id)
    continue
  }
  assert.ok(NOT_PARCEL_OR_TRACT_TEXT.has(id), `symbol layer ${id} is neither covered nor listed as non-label`)
}
for (const id of Object.keys(COVERED)) assert.ok(ids.includes(id), `expected symbol layer ${id} in ExploreMap.tsx`)
// Each covered layer is created already honouring the switch.
// (the parcel label also reads Show Parcels, owner 12/24)
const createdHidden = src.match(/visibility: labelLayerVisibility\(labelsOnRef\.current(, parcelsShownRef\.current)?\)/g) || []
assert.equal(createdHidden.length, 5, 'parcel, neighbour, admin, tract price and auction labels read the switch at creation')
assert.match(src, /setLabelLayerVis\(map, 'my-tracts-label', myTractsOn\)/)
assert.match(src, /minzoom: SAVED_PROJECT_LABEL_MIN_ZOOM/)

// ── Town names stay readable (owner 12/29) ───────────────────────────
// Labels are placed from the top of this list down: the town's name first,
// then ours. Our own labels never print over a name that allows no overlap.
const order = [...src.slice(src.indexOf('const MARKER_LAYERS_BOTTOM_TO_TOP'), src.indexOf('function liftMarkerLayers')).matchAll(/^  '([a-z-]+)',$/gm)].map((x) => x[1])
const layer = (id: string) => { const i = src.indexOf(`id: '${id}',`); return src.slice(i, src.indexOf('paint: {', i)) }
for (const id of ['parcel-sale-dots-durable-circle', 'my-tracts-label', 'tract-pin-circles', 'tract-pin-labels', 'tract-pin-labels-auction', 'tract-pin-dots-auction-keepout'])
  assert.ok(order.indexOf('town-labels') > order.indexOf(id) && order.includes(id), `town names are placed before ${id}`)
assert.match(layer('town-labels'), /'text-allow-overlap': false/)
for (const id of ['tract-pin-labels', 'tract-pin-labels-auction']) {
  assert.match(layer(id), /'text-overlap': 'cooperative'/, id)
  assert.ok(!layer(id).includes('text-allow-overlap'), id)
}
// The pins are circles: no label can hide them.
assert.match(layer('tract-pin-circles'), /type: 'circle'/)

console.log('mapLabels: all tests passed')

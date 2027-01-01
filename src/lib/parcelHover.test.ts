/**
 * Explore map parcel hover look (owner 12/21): no fill, white outline with
 * a thin dark edge. No test harness in this repo: run with
 *   node src/lib/parcelHover.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PARCEL_HOVER_OUTLINE, PARCEL_FILL_OPACITY, PARCEL_WASH_FILTER, PARCEL_LINE_WIDTH,
  parcelLineWidthExpr, parcelHoverLinePaint,
} from './parcelHover.ts'

// White, ~3 px, over a dark edge that shows on each side.
assert.equal(PARCEL_HOVER_OUTLINE.color, '#FFFFFF')
assert.equal(PARCEL_HOVER_OUTLINE.width, 3)
assert.ok(PARCEL_HOVER_OUTLINE.casingWidth > PARCEL_HOVER_OUTLINE.width + 1, 'dark edge visible each side')
assert.equal(PARCEL_LINE_WIDTH, 2.2)

// Boundary line: normal width unless hovered.
const HOVER = ['boolean', ['feature-state', 'hover'], false]
assert.deepEqual(parcelLineWidthExpr(), ['case', HOVER, PARCEL_HOVER_OUTLINE.casingWidth, 2.2])

// White outline: invisible except on the hovered parcel.
const paint = parcelHoverLinePaint()
assert.equal(paint['line-color'], '#FFFFFF')
assert.equal(paint['line-width'], 3)
assert.deepEqual(paint['line-opacity'], ['case', HOVER, 1, 0])

// The fill no longer changes on hover anywhere on the Explore parcel layer.
assert.equal(PARCEL_FILL_OPACITY, 0.06)
assert.deepEqual(PARCEL_WASH_FILTER, ['==', ['get', 'gg_first'], 1])
const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
const parcelFill = src.slice(src.indexOf("id: parcelLayerId(sp, 'fill')"), src.indexOf("id: parcelLayerId(sp, 'line')"))
// The clicked layer is clear; the tint is only on one feature per outline.
const washAt = parcelFill.indexOf("id: parcelLayerId(sp, 'wash')")
assert.ok(washAt > 0)
assert.match(parcelFill.slice(0, washAt), /'fill-opacity': 0,/)
assert.match(parcelFill.slice(washAt), /filter: PARCEL_WASH_FILTER/)
assert.ok(parcelFill.length > 0)
assert.doesNotMatch(parcelFill, /feature-state', 'hover'/)
assert.match(parcelFill, /PARCEL_FILL_OPACITY/)
// Hover outline layer exists per source, sits over the lines, and is torn down.
assert.match(src, /id: parcelLayerId\(sp, 'hover'\)/)
assert.match(src, /paint: parcelHoverLinePaint\(\)/)
assert.match(src, /\['owner-label', 'label', 'hover', 'line', 'wash', 'fill'\]/)
// Every pink parcel fill (customer and staff): clear but for hover, or marked features only.
const pink = src.split('map.addLayer(').filter((s) => s.includes("'fill-color': '#EC4899'"))
  .map((s) => s.slice(0, s.indexOf('layerIds.push') > 0 ? s.indexOf('layerIds.push') : s.indexOf('}, beforeId)')))
assert.equal(pink.length, 4)
for (const layer of pink) {
  const clear = /'fill-opacity': 0,/.test(layer) || /0\.22,\s*0,\s*\]/.test(layer)
  assert.ok(clear || /filter: PARCEL_WASH_FILTER/.test(layer), layer)
}
assert.match(src, /\.\.\.parcelLayers\(map, 'line'\),\s*\n\s*\/\/[^\n]*\n\s*\.\.\.parcelLayers\(map, 'hover'\),/)
// Selected parcel keeps its own pink look (not white).
assert.match(src, /SELECT_LINE_LAYER/)

console.log('parcelHover: all tests passed')

// Ring-cap fill-only copies (gg_fill=1): tint only; every other parcel layer skips them (1/1).
import { PARCEL_NOT_FILL_PIECE, parcelLayerFilter } from './parcelHover.ts'
assert.deepEqual(PARCEL_NOT_FILL_PIECE, ['!=', ['get', 'gg_fill'], 1])
assert.deepEqual(parcelLayerFilter(), PARCEL_NOT_FILL_PIECE)
assert.deepEqual(parcelLayerFilter(null), PARCEL_NOT_FILL_PIECE)
const gate = ['in', ['slice', ['get', 'path'], 4, 6], ['literal', ['ia']]]
assert.deepEqual(parcelLayerFilter(gate), ['all', PARCEL_NOT_FILL_PIECE, gate])
const block = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from) + 1))
const custFill = block("id: parcelLayerId(sp, 'fill')", "id: parcelLayerId(sp, 'wash')")
const custWash = block("id: parcelLayerId(sp, 'wash')", "id: parcelLayerId(sp, 'line')")
const custLine = block("id: parcelLayerId(sp, 'line')", "id: parcelLayerId(sp, 'hover')")
const custHover = block("id: parcelLayerId(sp, 'hover')", "}, beforeId)")
for (const b of [custFill, custLine, custHover]) assert.match(b, /filter: parcelLayerFilter\(\)/)
assert.doesNotMatch(custWash, /parcelLayerFilter/)
assert.match(src, /map\.setFilter\(id, parcelLayerFilter\(expr\)/)
for (const f of ['../components/admin/TractMapEditor.tsx', '../components/map/regridLayer.ts']) {
  const s = readFileSync(new URL(f, import.meta.url), 'utf8')
  assert.ok((s.match(/parcelLayerFilter\(/g) || []).length >= 2, f)
}
console.log('parcelHover: ok')

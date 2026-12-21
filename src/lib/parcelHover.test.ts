/**
 * Explore map parcel hover look (owner 12/21): no fill, white outline with
 * a thin dark edge. No test harness in this repo: run with
 *   node src/lib/parcelHover.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PARCEL_HOVER_OUTLINE, PARCEL_FILL_OPACITY, PARCEL_LINE_WIDTH,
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
const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
const parcelFill = src.slice(src.indexOf("id: parcelLayerId(sp, 'fill')"), src.indexOf("id: parcelLayerId(sp, 'line')"))
assert.ok(parcelFill.length > 0)
assert.doesNotMatch(parcelFill, /feature-state', 'hover'/)
assert.match(parcelFill, /PARCEL_FILL_OPACITY/)
// Hover outline layer exists per source, sits over the lines, and is torn down.
assert.match(src, /id: parcelLayerId\(sp, 'hover'\)/)
assert.match(src, /paint: parcelHoverLinePaint\(\)/)
assert.match(src, /\['owner-label', 'label', 'hover', 'line', 'fill'\]/)
assert.match(src, /\.\.\.parcelLayers\(map, 'line'\),\s*\n\s*\/\/[^\n]*\n\s*\.\.\.parcelLayers\(map, 'hover'\),/)
// Selected parcel keeps its own pink look (not white).
assert.match(src, /SELECT_LINE_LAYER/)

console.log('parcelHover: all tests passed')

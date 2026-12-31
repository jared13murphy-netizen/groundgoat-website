import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cellsWithin, snapToCells } from './tractCells.ts'

const view = { min_lat: 40.1, max_lat: 40.3, min_lng: -90.4, max_lng: -90.2 }
const asked = snapToCells(view)
assert.deepEqual(asked, { min_lat: 40, max_lat: 40.5, min_lng: -90.5, max_lng: -90 })
// What is marked loaded is exactly what was asked for.
assert.deepEqual(cellsWithin(asked), ['80,-181'])
assert.deepEqual(snapToCells(asked), asked)
// A short move inside the cell marks nothing new: no second request.
assert.deepEqual(cellsWithin(snapToCells({ min_lat: 40.25, max_lat: 40.49, min_lng: -90.3, max_lng: -90.01 })), ['80,-181'])
// A box that only partly covers a cell never marks it.
assert.deepEqual(cellsWithin(view), [])
assert.deepEqual(cellsWithin({ min_lat: 39.9, max_lat: 40.6, min_lng: -90.6, max_lng: -89.9 }), ['80,-181'])

const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(map.includes('const box = snapToCells(bounds)'), 'the tract loader asks for whole cells')
assert.ok(!map.includes('loadedCellsRef.current.add(gridKey)'), 'no rounded-box record is left')
assert.ok(map.includes('for (const key of cellsWithin('), 'a search marks only cells it covered')

// The report comp lists share one row whose columns wrap and can never overlap.
for (const panel of ['PortalReportPanel', 'PortalComparablesReportPanel']) {
  const src = readFileSync(new URL(`../components/portal/${panel}.tsx`, import.meta.url), 'utf8')
  assert.ok(src.includes('<StatRow>'), `${panel} uses StatRow`)
  assert.ok(!src.includes('grid grid-cols-4'), `${panel} has no fixed columns`)
}

// The summary tiles above it drop to fewer columns rather than clip a figure.
const grid = readFileSync(new URL('../components/CompSummaryGrid.tsx', import.meta.url), 'utf8')
assert.ok(!grid.includes('grid-cols-3'), 'no fixed three columns of tiles')

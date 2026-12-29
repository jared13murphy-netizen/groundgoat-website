/**
 * Standalone test for the staging engine-shapes badge helpers (plain script,
 * Node 22+ strips TS types natively). Run with:
 *   node src/lib/engineShapes.test.ts
 */
import assert from 'node:assert/strict'
import {
  engineShapesStatus, engineShapesProblem,
  engineShapesBadge, engineShapesSummary, engineShapesChecklistItems, ENGINE_BADGE_CLASS,
  withEngineShapesAfterBoundaryUpdate, withEngineShapesAfterWorkshopSave,
} from './engineShapes.ts'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const RING = [[-90, 40], [-90, 41], [-89, 41]]

test('engineShapesStatus: undefined / unknown values are "unknown" (null)', () => {
  assert.equal(engineShapesStatus({ engine_shapes: 'ok' }), 'ok')
  assert.equal(engineShapesStatus({}), null)
  assert.equal(engineShapesStatus({ engine_shapes: 'something_new' }), null)
  assert.equal(engineShapesStatus({ engine_shapes: null }), null)
  assert.equal(engineShapesStatus(null), null)
})

test('badge: label + tone per status', () => {
  const b = (s: string) => engineShapesBadge({ engine_shapes: s })
  assert.deepEqual([b('ok')!.label, b('ok')!.tone], ['Engine shapes', 'green'])
  assert.deepEqual([b('missing')!.label, b('missing')!.tone], ['Engine shapes missing', 'red'])
  assert.deepEqual([b('no_boundary')!.label, b('no_boundary')!.tone], ["No boundary — engine can't run", 'amber'])
  assert.deepEqual([b('empty')!.label, b('empty')!.tone], ['Engine: nothing to draw', 'gray'])
  assert.deepEqual([b('no_data')!.label, b('no_data')!.tone], ['Engine: no data here', 'gray'])
  assert.equal(b('not_engine_state'), null)
})

test('badge: nothing for an older backend, and nothing in a state that is not mapped', () => {
  assert.equal(engineShapesBadge({}), null)
  assert.equal(engineShapesBadge({ engine_shapes: 'not_engine_state' }), null)
})

test('badge classes are solid fills', () => {
  for (const cls of Object.values(ENGINE_BADGE_CLASS)) {
    assert.match(cls, /^bg-[a-z]+-\d00 text-(white|black)$/)
  }
})

test('problem: missing and no_boundary, whatever the state (the server only sends them in mapped states)', () => {
  assert.equal(engineShapesProblem({ engine_shapes: 'missing' }), 'missing')
  assert.equal(engineShapesProblem({ engine_shapes: 'no_boundary' }), 'no_boundary')
  assert.equal(engineShapesProblem({ engine_shapes: 'no_boundary', state: 'OH' }), 'no_boundary')
  assert.equal(engineShapesProblem({ engine_shapes: 'no_boundary', state: 'AR' }), 'no_boundary')
  assert.equal(engineShapesProblem({ engine_shapes: 'not_engine_state' }), null)
  assert.equal(engineShapesProblem({ engine_shapes: 'empty' }), null)
  assert.equal(engineShapesProblem({ engine_shapes: 'ok' }), null)
  assert.equal(engineShapesProblem({}), null)
})

test('summary: counts problems over the tracts in the mapped states', () => {
  const tracts = [
    { engine_shapes: 'ok' }, { engine_shapes: 'ok' }, { engine_shapes: 'empty' }, { engine_shapes: 'no_data' },
    { engine_shapes: 'no_boundary' }, { engine_shapes: 'missing' },
  ]
  assert.equal(
    engineShapesSummary(tracts),
    '2 of 6 tracts in our mapped states have no engine shapes (1 no boundary, 1 engine missing)',
  )
  assert.equal(
    engineShapesSummary([{ engine_shapes: 'missing' }]),
    '1 of 1 tract in our mapped states has no engine shapes (1 engine missing)',
  )
  assert.equal(
    engineShapesSummary([{ engine_shapes: 'no_boundary' }, { engine_shapes: 'no_boundary' }, { engine_shapes: 'ok' }]),
    '2 of 3 tracts in our mapped states have no engine shapes (2 no boundary)',
  )
})

test('summary: nothing when all ok / not applicable / unknown', () => {
  assert.equal(engineShapesSummary([{ engine_shapes: 'ok' }, { engine_shapes: 'empty' }, { engine_shapes: 'no_data' }]), null)
  assert.equal(engineShapesSummary([{ engine_shapes: 'not_engine_state' }, { engine_shapes: 'not_engine_state' }]), null)
  assert.equal(engineShapesSummary([{}, {}]), null)
  assert.equal(engineShapesSummary(null), null)
  // A tract in a state that is not mapped is not counted in "of N".
  assert.equal(
    engineShapesSummary([{ engine_shapes: 'missing' }, { engine_shapes: 'not_engine_state' }]),
    '1 of 1 tract in our mapped states has no engine shapes (1 engine missing)',
  )
})

test('checklist items: one per problem tract, tract number or position', () => {
  const items = engineShapesChecklistItems([
    { tract_number: 1, engine_shapes: 'ok' },
    { tract_number: 3, engine_shapes: 'missing' },
    { engine_shapes: 'no_boundary' },
    { tract_number: 9, engine_shapes: 'empty' },
  ])
  assert.deepEqual(items.map((i) => i.message), [
    'Tract 3 — engine shapes missing',
    'Tract 3 — no boundary, engine shapes required',
  ])
  assert.deepEqual(items.map((i) => i.code), ['engine_shapes_missing', 'engine_shapes_no_boundary'])
  assert.ok(items.every((i) => i.scope === 'tract'))
  assert.deepEqual(engineShapesChecklistItems([{ engine_shapes: 'not_engine_state' }]), [])
  assert.deepEqual(engineShapesChecklistItems(undefined), [])
})

test('boundary update: the old value never survives a boundary change', () => {
  const old = { tract_number: 1, engine_shapes: 'no_boundary' }
  // boundary drawn → unknown until the row is read again
  const drawn = { ...old, ...withEngineShapesAfterBoundaryUpdate({ polygon_coordinates: RING, boundary_valid: true }, old) }
  assert.equal(engineShapesStatus(drawn), null)
  assert.equal(engineShapesBadge(drawn), null)
  // multi-ring boundary counts as a boundary
  const multi = { engine_shapes: 'ok', ...withEngineShapesAfterBoundaryUpdate({ polygon_coordinates: [RING, RING] }, { engine_shapes: 'ok' }) }
  assert.equal(engineShapesStatus(multi), null)
  // boundary cleared → no_boundary (the backend rule)
  const cleared = { engine_shapes: 'ok', ...withEngineShapesAfterBoundaryUpdate({ polygon_coordinates: null }, { engine_shapes: 'ok' }) }
  assert.equal(engineShapesStatus(cleared), 'no_boundary')
  // a state that is not mapped needs no boundary, drawn or cleared; unknown stays unknown
  const clear = (page: unknown) => engineShapesStatus(withEngineShapesAfterBoundaryUpdate({ polygon_coordinates: null } as Record<string, any>, page))
  assert.equal(clear({ engine_shapes: 'not_engine_state' }), 'not_engine_state')
  assert.equal(clear({}), null)
  // the server's own value wins when it sends one
  const sent = { ...old, ...withEngineShapesAfterBoundaryUpdate({ polygon_coordinates: RING, engine_shapes: 'missing' }, old) }
  assert.equal(engineShapesStatus(sent), 'missing')
  // an update that does not touch the boundary changes nothing
  const u = { tract_image_base64: 'x' }
  assert.equal(withEngineShapesAfterBoundaryUpdate(u, old), u)
  assert.equal(engineShapesStatus({ engine_shapes: 'ok', ...withEngineShapesAfterBoundaryUpdate(u, old) }), 'ok')
})

test('workshop save: staff cover makes it ok; otherwise the last read value is kept', () => {
  const ws = (server: Record<string, any>, page: unknown): Record<string, any> => withEngineShapesAfterWorkshopSave(server, page)
  const cover = { v: 1, polygons: [] }
  assert.equal(ws({ _uid: 'a', staff_land_cover: cover }, { engine_shapes: 'missing' }).engine_shapes, 'ok')
  assert.equal(ws({ _uid: 'a', staff_land_cover: cover }, { engine_shapes: 'empty' }).engine_shapes, 'ok')
  assert.equal(ws({ _uid: 'a' }, { engine_shapes: 'missing' }).engine_shapes, 'missing')
  // never invents a status in a state that is not mapped / without a boundary
  assert.equal(ws({ staff_land_cover: cover }, { engine_shapes: 'not_engine_state' }).engine_shapes, 'not_engine_state')
  assert.equal(ws({ staff_land_cover: cover }, { engine_shapes: 'no_boundary' }).engine_shapes, 'no_boundary')
  // older backend: still unknown
  const t = { _uid: 'a', staff_land_cover: cover }
  assert.equal(ws(t, {}), t)
  // the server's own value wins
  assert.equal(ws({ engine_shapes: 'empty', staff_land_cover: cover }, { engine_shapes: 'missing' }).engine_shapes, 'empty')
})

console.log(`\n${passed} passed`)

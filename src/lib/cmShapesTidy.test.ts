// Owner 12/7: Fill Holes + Simplify run automatically when land types are
// filled in; the Simplify button then goes further.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoTidyShapes, simplifyShapeMore, shapeAcres, type Shape } from './cmShapes.ts'

const sq = (x: number, y: number, s: number): [number, number][] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]

test('auto tidy fills the holes of the biggest polygon only and puts it last', () => {
  const big: Shape = { id: 'big', cls: 'tillable', polys: [[sq(-91, 40, 0.01), sq(-90.996, 40.004, 0.001)]] }
  const small: Shape = { id: 'small', cls: 'timber', polys: [[sq(-90.98, 40, 0.002), sq(-90.9795, 40.0005, 0.0003)]] }
  const t = autoTidyShapes([big, small])
  assert.equal(t.changed, true)
  assert.equal(t.shapes[t.shapes.length - 1].id, 'big')
  assert.equal(t.shapes[t.shapes.length - 1].polys[0].length, 1)   // hole gone
  assert.equal(t.shapes[0].polys[0].length, 2)                      // the small one keeps its hole
})

test('auto tidy leaves clean shapes alone', () => {
  const a: Shape = { id: 'a', cls: 'tillable', polys: [[sq(-91, 40, 0.01)]] }
  assert.equal(autoTidyShapes([a]).changed, false)
  assert.equal(autoTidyShapes([]).changed, false)
})

test('simplify more removes dots but never moves acres past half a percent', () => {
  // A 40-ish acre square with a wobbly top edge (dots ~3 m off the line).
  const top: [number, number][] = []
  for (let i = 0; i <= 40; i++) top.push([-91 + 0.004 - i * 0.0001, 40.004 + (i % 2 ? 0.00003 : 0)])
  const sh: Shape = { id: 's', cls: 'tillable', polys: [[[[-91, 40], [-90.996, 40], ...top.slice(1, -1), [-91, 40.004]] as any]] }
  const out = simplifyShapeMore(sh)
  assert.ok(out.polys[0][0].length < sh.polys[0][0].length)
  assert.ok(Math.abs(shapeAcres(out) - shapeAcres(sh)) <= Math.max(0.02, shapeAcres(sh) * 0.005))
})

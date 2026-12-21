/** Run with: node src/lib/savedProjectCards.test.ts */
import assert from 'node:assert/strict'
import { projectHit, tractHit, tractLine, tractPlace } from './savedProjectCards.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log('PASS ', name) }

test('tract place is its own county, state', () => {
  assert.equal(tractPlace({ county: 'Hancock', state: 'IL' }), 'Hancock, IL')
  assert.equal(tractPlace({ county: 'Lee County', state: 'ia' }), 'Lee, IA')
  assert.equal(tractPlace({ county: null, state: null }), null)
  assert.equal(tractPlace({}), null)
})

test('tract line: place first, then the saved figures unchanged', () => {
  const t = { county: 'Hancock', state: 'IL', stats: { acres: 52.3, tillable_acres: 47.1, soil: { rating: 124 } } }
  assert.equal(tractLine(t), 'Hancock, IL · 52.30 ac · 47.10 tillable · soil 124.0')
})

test('older tract with no county/state: no place, no blank separator', () => {
  const t = { county: null, state: null, stats: { acres: 52.3, tillable_acres: 47.1, soil: { rating: 124 } } }
  assert.equal(tractLine(t), '52.30 ac · 47.10 tillable · soil 124.0')
})

test('two tracts in one project keep their own places', () => {
  assert.equal(tractLine({ county: 'Hancock', state: 'IL', stats: { acres: 10 } }), 'Hancock, IL · 10.00 ac')
  assert.equal(tractLine({ county: 'Lee', state: 'IA', stats: { acres: 20 } }), 'Lee, IA · 20.00 ac')
})

test('search finds a project by any of its places, and a tract by its own', () => {
  const p = { name: 'Smith Estate', places: ['Hancock, IL', 'Lee, IA'] }
  assert.ok(projectHit(p, 'smith'))
  assert.ok(projectHit(p, 'lee'))
  assert.ok(projectHit(p, 'hancock, il'))
  assert.ok(!projectHit(p, 'adams'))
  assert.ok(projectHit({ name: 'Old API' }, 'old'))   // no places field: still searchable by name
  assert.ok(tractHit({ name: 'North 80', county: 'Adams', state: 'IL' }, 'adams'))
  assert.ok(!tractHit({ name: 'North 80', county: null, state: null }, 'adams'))
})

console.log(`\n${passed} passed`)

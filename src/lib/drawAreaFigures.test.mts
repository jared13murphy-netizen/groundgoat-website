// Quick Draw figures: a figure that does not exist has no line.
//   node src/lib/drawAreaFigures.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { drawAreaFigures } from './drawAreaFigures.ts'

const none = { covered: false, tillable_acres: null, timber_acres: null, water_acres: null, rating: null, rating_type: null }
const lines = (s: any, loading = false) => drawAreaFigures(s, loading).map((f) => `${f.label}: ${f.value}`)

assert.deepEqual(lines(none), [], 'state not mapped: no figure lines at all')
assert.deepEqual(lines({ ...none, rating_type: 'NCCPI' }), [])
assert.deepEqual(lines(null), [])
assert.deepEqual(lines({ covered: true, tillable_acres: 40, timber_acres: 0, water_acres: 1.5, rating: 72.3, rating_type: 'CSR2' }),
  ['Tillable: 40.00 ac', 'Timber: 0.00 ac', 'Water: 1.50 ac', 'Soil rating (CSR2): 72.3'])
assert.deepEqual(lines({ covered: true, tillable_acres: null, timber_acres: 5, water_acres: null, rating: null, rating_type: null }), ['Timber: 5.00 ac'])
// Known ground without tillable keeps its dash (soilRatingShown, owner 12/24).
assert.deepEqual(lines({ covered: true, tillable_acres: 0, timber_acres: 5, water_acres: 0, rating: null, rating_type: 'CSR2' }).slice(-1), ['Soil rating: —'])
assert.ok(lines(null, true).every((l) => l.endsWith('…')))

// The panel and Copy stats both print this list.
const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.equal((map.match(/drawAreaFigures\(/g) || []).length, 2)
assert.ok(!/drawEngine\??\.(rating|tillable_acres|timber_acres|water_acres)/.test(map))
console.log('drawAreaFigures ok')

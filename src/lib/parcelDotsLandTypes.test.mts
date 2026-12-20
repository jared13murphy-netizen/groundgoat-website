// Land types / % tillable / tillable acres no longer hide sold-parcel dots in
// any scope (12/20): the server now filters the dots by them itself, limited
// to the states with land-type data. Soil rating keeps the one-state rule.
import assert from 'node:assert/strict'
import { shouldHideParcelDotsForFilters as hide } from './parcelDotsFilterGate.ts'

for (const scope of [null, undefined, 'IA']) {
  assert.equal(hide({ landTypes: ['farm'], parcelDataScope: scope }), false, `landTypes, scope ${scope}`)
  assert.equal(hide({ pctTillableMin: '80', parcelDataScope: scope }), false)
  assert.equal(hide({ pctTillableMax: 90, parcelDataScope: scope }), false)
  assert.equal(hide({ tillableAcresMin: '100', parcelDataScope: scope }), false)
  assert.equal(hide({ tillableAcresMax: 500, parcelDataScope: scope }), false)
  assert.equal(hide({ landTypes: ['farm', 'timber'], pctTillableMin: '50', tillableAcresMin: '40', parcelDataScope: scope }), false)
}
// Soil rating: unchanged — hides outside a single registry state, shows inside.
assert.equal(hide({ soilRatingMin: '80' }), true)
assert.equal(hide({ soilRatingMin: '80', parcelDataScope: 'IL' }), false)
assert.equal(hide({ landTypes: ['farm'], soilRatingMin: '80' }), true)
// Other rules unchanged.
assert.equal(hide({ landTypes: ['farm'], statuses: ['live'] }), true, 'non-sold status still hides')
assert.equal(hide({ landTypes: ['farm'], statuses: ['sold'] }), false)
assert.equal(hide({ landTypes: ['farm'], companyName: 'Steffes' }), true)
assert.equal(hide({ landTypes: [] }), false)
assert.equal(hide({}), false)
console.log('parcelDotsLandTypes: ok')

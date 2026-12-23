/** node src/lib/landSoilMethod.test.ts */
import assert from 'node:assert/strict'
// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this
import { methodForLand, tractRatingLabel, LOWER_48 } from './landSoilMethod.ts'

assert.equal(LOWER_48.size, 48)
// = backend registry
assert.equal(methodForLand('IA'), 'CSR2'); assert.equal(methodForLand('IL'), 'PI')
assert.equal(methodForLand('IN'), 'WAPI'); assert.equal(methodForLand('MN'), 'CPI')
assert.equal(methodForLand('ND'), 'PI'); assert.equal(methodForLand('SD'), 'PI')
assert.equal(methodForLand('OH'), 'NCCPI'); assert.equal(methodForLand('WI'), 'NCCPI')   // WI was 'PI' in two screens
assert.equal(methodForLand('in'), 'WAPI')
// no default
assert.equal(methodForLand(''), null); assert.equal(methodForLand(null), null); assert.equal(methodForLand('HI'), null)
// an Indiana tract under an Ohio listing: the tract's own state, never the listing's
assert.equal(tractRatingLabel({ state_abbr: 'IN' }), 'WAPI')
assert.equal(tractRatingLabel({ soil_rating_type: 'PI', state_abbr: 'IN' }), 'PI')        // stored type wins
assert.equal(tractRatingLabel({}), 'Soil')
console.log('landSoilMethod ok')

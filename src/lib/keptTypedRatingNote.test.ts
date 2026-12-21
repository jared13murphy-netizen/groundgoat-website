/** node src/lib/keptTypedRatingNote.test.ts */
import assert from 'node:assert/strict'
import { keptTypedRatingNote, soilUnitRatingText, stagedSoilPick } from './soilRatingLabel.ts'

assert.equal(keptTypedRatingNote(null), '')
assert.equal(keptTypedRatingNote({ soil_rating_kept: false, soil_rating: 80, calculated_soil_rating: 70 }), '')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: null }), '')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: 82, calculated_soil_rating: 76.44, calculated_soil_rating_type: 'CSR2' }),
  ' · kept typed soil rating 82.0 (calculated 76.4 CSR2)')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: 82, calculated_soil_rating: null }),
  ' · kept typed soil rating 82.0')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: null, held_soil_rating: 82, calculated_soil_rating: null }),
  ' · no tillable ground, so no soil rating (typed 82.0 kept on file)')
// tract panels' soils table: the server's label + per-soil state rating, never NCCPI
assert.equal(soilUnitRatingText({ state_rating: 81.3, state_rating_type: 'PI' }, 'South Dakota PI'), 'South Dakota PI: 81.3')
assert.equal(soilUnitRatingText({ state_rating: null, state_rating_type: 'PI' }, 'South Dakota PI'), 'South Dakota PI: –')
assert.equal(soilUnitRatingText({ state_rating: 64, state_rating_type: 'CSR2' }, null), 'CSR2: 64.0')
// 12/21: an unmarked rating the listing states is the auction company's, kept as such
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: 73.6, soil_rating_source: 'scraped', calculated_soil_rating: 76.0, calculated_soil_rating_type: 'CSR2' }),
  " · kept the auction company's soil rating 73.6 (calculated 76.0 CSR2)")
// staging highlights what Verify publishes: company's number unless typed
assert.equal(stagedSoilPick(73.6, 76.0, 'computed'), 'computed')
assert.equal(stagedSoilPick(73.6, null, 'computed'), 'scraped')
assert.equal(stagedSoilPick(73.6, 76.0, null), 'scraped')
assert.equal(stagedSoilPick(null, 76.0, null), 'computed')
assert.equal(stagedSoilPick(null, 76.0, 'scraped'), 'scraped')
assert.equal(stagedSoilPick(73.6, 76.0, 'computed', 80), 'manual')
assert.equal(stagedSoilPick(null, null, null), null)
console.log('soilRatingLabel helpers: 16 passed')

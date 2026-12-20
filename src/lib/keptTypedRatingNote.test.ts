/** node src/lib/keptTypedRatingNote.test.ts */
import assert from 'node:assert/strict'
import { keptTypedRatingNote } from './soilRatingLabel.ts'

assert.equal(keptTypedRatingNote(null), '')
assert.equal(keptTypedRatingNote({ soil_rating_kept: false, soil_rating: 80, calculated_soil_rating: 70 }), '')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: null }), '')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: 82, calculated_soil_rating: 76.44, calculated_soil_rating_type: 'CSR2' }),
  ' · kept typed soil rating 82.0 (calculated 76.4 CSR2)')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: 82, calculated_soil_rating: null }),
  ' · kept typed soil rating 82.0')
console.log('keptTypedRatingNote: 5 passed')

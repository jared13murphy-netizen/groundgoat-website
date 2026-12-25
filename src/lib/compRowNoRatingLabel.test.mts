// Owner 12/24: a parcel / comp row with no soil rating gets the generic label,
// even when the server still sends its state type (display.rating_label).
//   node src/lib/compRowNoRatingLabel.test.mts
import assert from 'node:assert/strict'
import { ratingText, fromServerFigures, parcelRowFields, rowCells, GENERIC_RATING_LABEL } from './parcelFigures.ts'
import { subjectStripTiles } from './subjectStripTiles.ts'
import { soilRatingLabel } from './soilRatingLabel.ts'

assert.equal(GENERIC_RATING_LABEL, soilRatingLabel(null))
for (const r of [0, null, undefined]) {
  const display = { rating: '—', rating_label: 'CSR2', acres: '80.00' }
  assert.equal(ratingText({ display }, 'CSR2'), 'Soil Rating —', `ratingText ${r}`)
  const tiles = subjectStripTiles({ display: display as any, soilRating: r, soilRatingType: 'CSR2' })
  assert.deepEqual(tiles[3], ['Soil Rating', '—'], `subject strip ${r}`)
  // a report comp row built from the server's figures: label + value
  const f = fromServerFigures({ rating: r, rating_label: 'CSR2', acres: 80, display } as any)
  const row: any = { ...parcelRowFields(f, 'per_acre'), figuresDisplay: display }
  assert.equal(soilRatingLabel(row), 'Soil Rating', `comp row label ${r}`)
  assert.equal(rowCells(row, '')?.rating, '—', `comp row value ${r}`)
}
// a rated row keeps the server's label
assert.equal(ratingText({ display: { rating: '72.3', rating_label: 'CSR2' } }, 'Soil Rating'), 'CSR2 72.3')
assert.deepEqual(subjectStripTiles({ display: { rating: '72.3', rating_label: 'CSR2' } as any })[3], ['CSR2', '72.3'])
assert.equal(ratingText({ display: { rating: 'Updating…', rating_label: 'CSR2' } }, 'x'), 'Updating…')
console.log('comp row no-rating label ok')

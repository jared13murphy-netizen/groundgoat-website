/** priceWarning — run: node --experimental-strip-types src/lib/priceWarning.test.ts
 *  CASES is the backend's tests/test_price_warning.py CASES table, verbatim. */
import assert from 'node:assert/strict'
import { priceWarning, priceConfirmMessage, listingPriceWarning, PPA_MIN, PPA_MAX } from './priceWarning.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log(`ok - ${name}`) }

type Case = [number | null, number | null, number | null, number | null, number[], string | null]
// (sale_price, acres, price_per_acre, previous_ppa, other_ppas, expected message or null)
const CASES: Case[] = [
  // Wiens: 80 ac at $7,960,000 = $99,500/ac
  [7960000, 80, null, null, [], 'That works out to $99,500 per acre. Farm ground rarely sells above $40,000 per acre. Is the price right?'],
  [796000, 80, null, null, [], null],
  [null, 80, 12500, null, [], null],
  [null, 80, 125000, null, [], 'That works out to $125,000 per acre. Farm ground rarely sells above $40,000 per acre. Is the price right?'],
  [12000, 80, null, null, [], 'That works out to $150 per acre. Farm ground rarely sells below $500 per acre. Is the price right?'],
  [40000, 1, null, null, [], null],
  [40, 0.1, null, null, [], null],
  [150000, 0.1, null, null, [], 'That works out to $1,500,000 per acre. Even a house or lot rarely sells above $1,000,000 per acre. Is the price right?'],
  [null, null, 45000, null, [], 'That works out to $45,000 per acre. Farm ground rarely sells above $40,000 per acre. Is the price right?'],
  [0, 80, null, null, [], null],
  [null, null, null, null, [], null],
  // digit slip vs the price saved before
  [null, 80, 2000, 16000, [], 'That works out to $2,000 per acre, less than one-eighth of the price saved before ($16,000 per acre). Is the price right?'],
  [null, 80, 2001, 16000, [], null],
  [null, 5, 30000, 3000, [], 'That works out to $30,000 per acre, about 10 times the price saved before ($3,000 per acre). Is the price right?'],
  // fixing the typo itself never warns
  [null, 80, 9950, 99500, [], null],
  // digit slip vs the other tracts (median)
  [null, 80, 1200, null, [10000, 11000, 12000], 'That works out to $1,200 per acre, less than one-eighth of the other tracts in this listing ($11,000 per acre). Is the price right?'],
  [null, 80, 9000, null, [10000, 11000, 12000], null],
  [null, 5, 150000, null, [10000, 12000], null],
  [null, 80, 1000, null, [8000, 8000], 'That works out to $1,000 per acre, less than one-eighth of the other tracts in this listing ($8,000 per acre). Is the price right?'],
]

test('same answers as the backend for every case', () => {
  for (const [sale, acres, ppa, prev, others, expected] of CASES) {
    assert.equal(
      priceWarning({ salePrice: sale, acres, pricePerAcre: ppa, previousPpa: prev, otherPpas: others }),
      expected, JSON.stringify([sale, acres, ppa, prev, others]))
  }
})

test('bands match the backend', () => {
  assert.equal(PPA_MIN, 500)
  assert.equal(PPA_MAX, 40000)
})

test('typed strings from form inputs work', () => {
  assert.match(priceWarning({ salePrice: '7960000', acres: '80' }) || '', /\$99,500 per acre/)
  assert.equal(priceWarning({ salePrice: '', acres: '80', pricePerAcre: '' }), null)
})

test('reads the backend 422 body', () => {
  assert.equal(priceConfirmMessage({ detail: { code: 'price_needs_confirm', message: 'M' } }), 'M')
  assert.equal(priceConfirmMessage({ detail: 'Someone else saved tract 1' }), null)
  assert.equal(priceConfirmMessage(null), null)
})

test('listing fields: changed prices only, acres needed for totals', () => {
  // Extra digit on a new listing's asking price.
  assert.match(listingPriceWarning({ askingPrice: '7960000', acres: '80' }, {}) || '', /^Asking price: That works out to \$99,500 per acre/)
  // Normal price: no popup.
  assert.equal(listingPriceWarning({ askingPrice: '796000', acres: '80' }, {}), null)
  // Acres unknown: a total price is never guessed at.
  assert.equal(listingPriceWarning({ salePrice: '7960000', acres: '' }, {}), null)
  // Unchanged odd price already saved: no nag.
  const saved = { salePrice: 7960000, acres: 80 }
  assert.equal(listingPriceWarning({ salePrice: '7960000', acres: '80' }, saved), null)
  // Changed sale price, and a $/acre typo.
  assert.match(listingPriceWarning({ salePrice: '8000000', acres: '80' }, saved) || '', /^Sale price: /)
  assert.match(listingPriceWarning({ pricePerAcre: '99500', acres: '80' }, { pricePerAcre: 9950, acres: 80 }) || '', /^Price per acre: /)
  // Fixing the typo back does not warn.
  assert.equal(listingPriceWarning({ pricePerAcre: '9950', acres: '80' }, { pricePerAcre: 99500, acres: 80 }), null)
  // Acres typo (80 -> 8) with the same sale price: checked again.
  assert.match(listingPriceWarning({ salePrice: '796000', acres: '0.8' }, { salePrice: 796000, acres: 80 }) || '', /^Sale price: /)
})

console.log(`${passed} passed`)

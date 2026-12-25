// Owner rule: a sold for-sale listing's figure beside its Sold badge never reads as the sale.
// Sold with no sale price -> "Asking ..."; listed / pending labels unchanged.
// Run: node src/lib/soldAskingLabels.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { soldShowingAsking } from './priceRules.ts'

const PT = 'private_treaty'
assert.equal(soldShowingAsking(PT, 'sold', 'asking'), true)
assert.equal(soldShowingAsking(PT, 'Sold', 'asking'), true)
for (const s of ['listed', 'pending', 'auction', null, undefined]) assert.equal(soldShowingAsking(PT, s, 'asking'), false)
assert.equal(soldShowingAsking(PT, 'sold', 'sold'), false)   // sold with a price: unchanged
assert.equal(soldShowingAsking(PT, 'sold', null), false)
// Auctions: never - every status, asking set (basis 'asking') or not -> labels as on origin/main
for (const s of ['auction', 'live', 'listed', 'sold', 'no_sale', 'passed', 'pending', null])
  for (const b of ['asking', 'sold', null, undefined]) {
    assert.equal(soldShowingAsking('auction', s, b), false)
    assert.equal(soldShowingAsking(undefined, s, b), false)   // type unknown: never relabel
  }

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const detail = src('../components/portal/PortalListingDetail.tsx')
assert.match(detail, /soldShowingAsking\(listing\.listing_type, listing\.status,[^\n]*\? 'Asking \$\/Acre' : '\$\/Acre'/)
console.log('soldAskingLabels: ok')

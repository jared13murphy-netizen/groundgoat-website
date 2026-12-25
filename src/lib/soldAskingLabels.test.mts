// Owner rule: a SOLD pin/label never presents an asking figure as the sale.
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
const pin = src('../components/map/exploreMapTransform.ts')
assert.match(pin, /if \(label && soldShowingAsking\(t\.listing_type, t\.sale_status, price\.basis\)\) label = `Asking \$\{label\}`/)
const popup = src('../components/map/tractPopup.ts')
assert.match(popup, /\$\{askingPrefix\(props\)\}Price\/Acre/)
assert.match(popup, /\$\{ask\}Price\/Tillable Acre/)
assert.match(popup, /soldShowingAsking\(props\.listingType as string, props\.status as string, props\.priceBasis as string\)/)
const detail = src('../components/portal/PortalListingDetail.tsx')
assert.match(detail, /soldShowingAsking\(listing\.listing_type, listing\.status,[^\n]*\? 'Asking \$\/Acre' : '\$\/Acre'/)
// the pin label fits on one line
assert.match(src('../components/map/ExploreMap.tsx'), /'text-field': \['get', 'pinLabel'\],\n\s+'text-font': \['Open Sans Bold'\],\n\s+'text-size': 11,\n(\s+\/\/[^\n]*\n)*\s+'text-max-width': 14,/)
// the popup's data carries listingType on every map that builds it
for (const f of ['../components/map/exploreMapTransform.ts', '../components/map/mapTransform.ts'])
  assert.match(src(f), /listingType: /)
console.log('soldAskingLabels: ok')

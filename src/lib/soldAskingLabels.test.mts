// Owner rule: a SOLD pin/label never presents an asking figure as the sale.
// Sold with no sale price -> "Asking ..."; listed / pending labels unchanged.
// Run: node src/lib/soldAskingLabels.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { soldShowingAsking } from './priceRules.ts'

assert.equal(soldShowingAsking('sold', 'asking'), true)
assert.equal(soldShowingAsking('Sold', 'asking'), true)
for (const s of ['listed', 'pending', 'auction', null, undefined]) assert.equal(soldShowingAsking(s, 'asking'), false)
assert.equal(soldShowingAsking('sold', 'sold'), false)   // sold with a price: unchanged
assert.equal(soldShowingAsking('sold', null), false)

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const pin = src('../components/map/exploreMapTransform.ts')
assert.match(pin, /if \(label && soldShowingAsking\(t\.sale_status, price\.basis\)\) label = `Asking \$\{label\}`/)
const popup = src('../components/map/tractPopup.ts')
assert.match(popup, /\$\{askingPrefix\(props\)\}Price\/Acre/)
assert.match(popup, /\$\{ask\}Price\/Tillable Acre/)
assert.match(popup, /soldShowingAsking\(props\.status as string, props\.priceBasis as string\)/)
const detail = src('../components/portal/PortalListingDetail.tsx')
assert.match(detail, /soldShowingAsking\(listing\.status,[^\n]*\? 'Asking \$\/Acre' : '\$\/Acre'/)
// the pin label fits on one line
assert.match(src('../components/map/ExploreMap.tsx'), /'text-field': \['get', 'pinLabel'\],\n\s+'text-font': \['Open Sans Bold'\],\n\s+'text-size': 11,\n(\s+\/\/[^\n]*\n)*\s+'text-max-width': 14,/)
console.log('soldAskingLabels: ok')

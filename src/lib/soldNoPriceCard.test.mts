// A sold for-sale listing with no sale price shows the listed card's wording
// ("Asking" + asking price) — never "Sold —" and never an unlabelled $/ac.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const src = readFileSync(new URL('../components/portal/PortalListPanel.tsx', import.meta.url), 'utf8')
assert.match(src, /listing_type === 'private_treaty' && !toNum\(listing\.sale_price\)/)
assert.match(src, /activeTab === 'private_treaty' \|\| forSaleNoSalePrice\(listing\) \? 'Asking' : 'Sold'/)
assert.match(src, /activeTab === 'private_treaty' \|\| forSaleNoSalePrice\(listing\)\n\s+\? formatPrice\(listing\.asking_price\)/)
assert.match(src, /askingOnly \? \{ avg: null, isAverage: false \} : getListingAvgPricePerAcre/)
assert.match(src, /const lump = askingOnly \? null :/)
console.log('soldNoPriceCard: ok')

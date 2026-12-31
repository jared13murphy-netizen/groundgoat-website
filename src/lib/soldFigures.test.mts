import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { soldFigures } from './soldFigures.ts'
import { listingPriceMode, tractPriceMode } from './priceDisplay.ts'
import { coverageNotes, summarizeComps } from './compAverages.ts'

// Today's server, and a whole-auction price: the screen keeps its own figures.
assert.equal(soldFigures({}), null)
assert.equal(soldFigures({ figures_scope: 'all_tracts', figure_tillable_acres: 205.88 }), null)
assert.deepEqual(soldFigures({ figures_scope: 'sold_tracts', figure_acres: '120', figure_tillable_acres: '101.5', figure_pct_tillable: 84.6, figure_soil_rating: 71.2, figure_soil_rating_type: 'CSR2', figures_label: 'L' }),
  { acres: 120, tillableAcres: 101.5, pctTillable: 84.6, soilRating: 71.2, ratingType: 'CSR2', label: 'L' })
assert.equal(soldFigures({ figures_scope: 'sold_tracts' })!.tillableAcres, null)

// The server's price style wins; the rule only when it sends none.
const farm = { total_acres: 80, land_type: 'Farm' }
assert.equal(tractPriceMode(farm), 'per_acre')
assert.equal(tractPriceMode({ ...farm, price_mode: 'total' } as typeof farm), 'total')
assert.equal(listingPriceMode({ tracts: [farm], price_mode: 'total' } as { tracts: typeof farm[] }), 'total')

// A total-price sale is in the totals and out of the per-acre averages, "counted" as the server says it.
const sold = { total_acres: 80, tillable_acres: 70, soil_rating: 70, sale_price: 800000 }
const s = summarizeComps([sold, { ...sold, sale_price: 100000, price_mode: 'total' }])
assert.equal(s.totalSale, 900000)
assert.equal(s.avgPricePerAcre, 10000)
assert.equal(s.avgPricePerTillable, 800000 / 70)
assert.equal(coverageNotes(s).avg_ppa, '1 of 2 counted')
assert.equal(coverageNotes(s).total_sale, '')
assert.equal(coverageNotes(summarizeComps([sold, { total_acres: 40 }])).avg_ppa, '1 of 2 priced')

for (const f of ['PortalListPanel', 'PortalListingDetail']) {
  assert.ok(readFileSync(new URL(`../components/portal/${f}.tsx`, import.meta.url), 'utf8').includes('soldFigures(listing)'), f)
}
console.log('ok - sold figures')

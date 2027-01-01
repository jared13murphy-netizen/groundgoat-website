import { readFileSync } from 'node:fs'
/**
 * summarizeComps — the one comp-report summary. Pins the SAME fixture the
 * backend (comps_summary.SHARED_FIXTURE) and the app pin, so the three
 * implementations cannot drift. No test harness in this repo: run with
 *   node src/lib/compAverages.test.ts
 */
import assert from 'node:assert/strict'
import { summarizeComps, computeCompAverages, coverageNotes, listHeading, savedSaleCount } from './compAverages.ts'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const near = (a: number | null, b: number, tol = 0.01) => {
  assert.ok(a !== null && Math.abs(a - b) <= tol, `${a} !~ ${b}`)
}

const FIXTURE = [
  { sale_price: 300000, total_acres: 40, tillable_acres: 20, soil_rating: 100 },
  { price_per_acre: 6000, total_acres: 80, tillable_acres: 60, soil_rating: 110 },
  { sale_price: 240000, total_acres: 60, tillable_acres: 40, soil_rating: 90 },
]

test('shared fixture values', () => {
  const s = summarizeComps(FIXTURE)
  assert.equal(s.count, 3)
  assert.equal(s.totalAcres, 180)
  assert.equal(s.totalTillable, 120)
  near(s.pctTillable, 66.667)
  assert.equal(s.totalSale, 1_020_000)
  near(s.avgPricePerAcre, 5666.67)
  near(s.avgPricePerTillable, 8500)
  near(s.avgPricePerSoil, 1_020_000 / (100 * 40 + 110 * 80 + 90 * 60), 0.0001)
  assert.equal(s.avgAcres, 60)
  assert.equal(s.avgTillable, 40)
  near(s.soilRating, (100 * 20 + 110 * 60 + 90 * 40) / 120) // not the plain mean 100
  assert.equal(s.ratedCount, 3)
})

test('camelCase and string inputs read the same', () => {
  const s = summarizeComps([
    { salePrice: '300000', totalAcres: '40', tillableAcres: '20', soilRating: '100' },
    { pricePerAcre: 6000, totalAcres: 80, tillableAcres: 60, soilRating: 110 },
    { salePrice: 240000, totalAcres: 60, tillableAcres: 40, soilRating: 90 },
  ])
  near(s.avgPricePerAcre, 5666.67)
  near(s.soilRating, 101.667)
})

test('comps without tillable acres do not rate', () => {
  const s = summarizeComps([
    { total_acres: 40, tillable_acres: 0, soil_rating: 150 },
    { total_acres: 40, tillable_acres: 40, soil_rating: 100 },
  ])
  assert.equal(s.soilRating, 100)
  assert.equal(s.ratedCount, 1)
  assert.equal(s.totalSale, null)
  assert.equal(s.avgPricePerAcre, null)
  assert.equal(s.pctTillable, 50)
})

test('empty', () => {
  const s = summarizeComps([])
  assert.equal(s.count, 0)
  assert.equal(s.totalAcres, null)
  assert.equal(s.soilRating, null)
})

test('computeCompAverages mirrors summarizeComps', () => {
  const a = computeCompAverages(FIXTURE)
  near(a.avgPricePerAcre, 5666.67)
  near(a.avgSoilRating, 101.667)
})

test('under 1 tillable acre stays out of $/till (owner 11/16)', () => {
  const s = summarizeComps([
    { total_acres: 11.2, tillable_acres: 0.01, sale_price: 165000 },
    { total_acres: 80, tillable_acres: 75, sale_price: 900000 },
  ])
  near(s.avgPricePerTillable, 12000)
  assert.equal(summarizeComps([{ total_acres: 11.2, tillable_acres: 0.01, sale_price: 165000 }]).avgPricePerTillable, null)
})

test('owner 11/17: $/till and $/rating skip comps under 25% tillable', () => {
  const s = summarizeComps([
    ...FIXTURE,
    { sale_price: 190000, total_acres: 38.9, tillable_acres: 5, soil_rating: 60 }, // 12.9% — timber
  ])
  near(s.avgPricePerTillable, 8500)      // unchanged by the timber comp
  near(s.avgPricePerSoil, 1_020_000 / (100 * 40 + 110 * 80 + 90 * 60), 0.0001)
})

test('"counted" is against the priced sales for every measure; an unsold asking price is none', () => {
  const s = summarizeComps([
    { sale_price: 100000, total_acres: 8, tillable_acres: 8, price_mode: 'total' },
    { sale_price: 500000, total_acres: 50, tillable_acres: 40, soil_rating: 100 },
    { price_per_acre: 10000, total_acres: 60, tillable_acres: 50, price_basis: 'asking' },
  ])
  const n = coverageNotes(s)
  assert.equal(n.total_sale, '') // the asking one is not a sale: every sale is priced
  assert.deepEqual([n.avg_ppa, n.avg_ppta, n.avg_ppsr], ['1 of 2 counted', '1 of 2 counted', '1 of 2 counted'])
})

test('unsold ground is listed and in no total; a list of only unsold ground is 0 sales with no totals', () => {
  const sold = [{ salePrice: 500000, totalAcres: 50, saleStatus: 'sold' }, { total_acres: 40 }]
  const unsold = [{ totalAcres: 60, saleStatus: 'no_sale' }, { totalAcres: 30, pricePerAcre: 9000, price: { basis: 'asking' } }]
  const s = summarizeComps([...sold, ...unsold])
  assert.deepEqual([s.count, s.soldCount, s.totalAcres, s.totalSale], [4, 2, 90, 500000])
  assert.equal(coverageNotes(s).total_sale, '1 of 2 priced')
  const none = summarizeComps(unsold)
  assert.equal(none.count, 2)
  assert.equal(none.soldCount, 0)
  assert.equal(savedSaleCount({ items: unsold, item_count: 2 }), 0)
  assert.equal(listHeading(unsold, 'Selected Sales'), 'Comparables')
  assert.equal(listHeading([...sold, ...unsold], 'Selected Sales'), 'Selected Sales')
  assert.match(readFileSync(new URL('../components/CompSummaryGrid.tsx', import.meta.url), 'utf8'), /if \(comps\.length > 0 && nCountShown === 0\)/)
  for (const p of ['PortalReportPanel', 'PortalComparablesReportPanel']) assert.doesNotMatch(readFileSync(new URL(`../components/portal/${p}.tsx`, import.meta.url), 'utf8'), />Selected Sales</)
  for (const k of ['totalAcres', 'totalTillable', 'pctTillable', 'totalSale', 'avgPricePerAcre', 'avgAcres', 'avgTillable', 'soilRating'] as const) assert.equal(none[k], null, k)
  assert.deepEqual(Object.values(coverageNotes(none)), ['', '', '', ''])
  assert.match(readFileSync(new URL('../components/CompSummaryGrid.tsx', import.meta.url), 'utf8'), /\{title\}\{comps\.length > 0 \? ` \(\$\{nCountShown\} sale/)
})

console.log(`${passed} passed`)

// A saved report's card counts what the opened report counts: 7 sold + 1 unsold is "7 sales".
{
  const items = [...Array.from({ length: 7 }, () => ({ sale_price: 100, sale_status: 'sold' })), { sale_status: 'no_sale' }]
  assert.equal(savedSaleCount({ items, item_count: 8 }), 7)
  assert.equal(savedSaleCount({ item_count: 3 }), 3) // no rows sent
  for (const f of ['../components/mapping/SavedReportsPanel.tsx', '../components/portal/PortalReportPanel.tsx']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8')
    assert.doesNotMatch(src, /\{(r\.item_count|tracts\.length)\}[^\n]*sale/, f)
  }
}

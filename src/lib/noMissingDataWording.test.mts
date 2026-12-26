// Owner 12/26: customers never see wording that makes us look like we are
// missing data. One rule per item, every screen:
//   1. no figure → no label and no dash (soil rating keeps its dash)
//   2. a sold listing with no price → "Sold" + date only, never "Sold —"
//   3. a placeholder value ("TBD", "Unknown Company", "N/A") → no line
//   4. no sentence about what we don't have
//   5. Show Sales off → the parcel labels print no last sale
//   node src/lib/noMissingDataWording.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isMissingValue, shownValue } from './missingValue.ts'
import { subjectStripTiles, visibleSubjectTiles } from './subjectStripTiles.ts'
import { parcelLabelSegments, parcelLabelTextField } from './parcelLabel.ts'
import { auctionDotLabel } from './auctionDotLabel.ts'
import { noMatchMessage } from './countySearchArea.ts'

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

// ── Rules 1 + 3: what counts as "nothing to show" ─────────────────────────
for (const v of [null, undefined, '', '  ', '—', '–', '-', '$—', '$—/ac', '—/ac', 'TBD', 'tba',
  'Unknown', 'unknown', 'Unknown Company', 'Unknown owner', 'N/A', 'n/a', 'NA', 'Not available',
  'not provided', 'Unavailable', 'None', NaN]) {
  assert.equal(isMissingValue(v), true, `missing: ${JSON.stringify(v)}`)
  assert.equal(shownValue(v), null)
}
for (const v of ['0', 0, '$0', '12.50 ac', '$9,644', '$9,644/ac', 'Sold', 'Dec 11, 2026', 'Updating…',
  'Soil Rating —', 'Sullivan Auctioneers', 'Unknown Creek Farms LLC', 'Hancock', '72.3', 'Available Drive']) {
  assert.equal(isMissingValue(v), false, `shown: ${JSON.stringify(v)}`)
  assert.equal(shownValue(v), v)
}

// ── Rule 1: shared row / tile components hide a missing value ─────────────
// One guard in each shared component, not per call site.
for (const [file, fn] of [
  ['../components/map/parcelDetailFields.tsx', 'export function DetailRow'],
  ['../components/portal/PortalTractDetail.tsx', 'function DetailRow'],
  ['../components/map/LandDetailPanel.tsx', 'function StatCard'],
  ['../components/map/SavedTractPanel.tsx', 'function StatCard'],
  ['../components/portal/StatCell.tsx', 'export default function StatCell'],
] as const) {
  const s = src(file)
  const body = s.slice(s.indexOf(fn), s.indexOf(fn) + 700)
  assert.ok(/isMissingValue\(value\)\) return/.test(body), `${file} ${fn} hides a missing value`)
}
// …and the soil rating (owner rule: no tillable = dash) opts out explicitly.
assert.ok(/<StatCard label=\{ratingLabel\} keepDash/.test(src('../components/map/LandDetailPanel.tsx')))
assert.ok(/<StatCard label="Soil rating" keepDash/.test(src('../components/map/SavedTractPanel.tsx')))

// Subject strip: a missing acres / tillable / % tile goes; the soil rating
// tile stays, dash included ("Soil Rating —", owner 12/24).
{
  const tiles = subjectStripTiles({ display: { rating: '—', rating_label: 'CSR2' } as any })
  assert.deepEqual(visibleSubjectTiles(tiles), [['Soil Rating', '—']])
  const full = subjectStripTiles({ display: { acres: '80.00', tillable_acres: '70.00', pct_tillable: '88%', rating: '72.3', rating_label: 'CSR2' } as any })
  assert.equal(visibleSubjectTiles(full).length, 4)
  const partial = subjectStripTiles({ display: { acres: '80.00', rating: '72.3', rating_label: 'CSR2' } as any })
  assert.deepEqual(visibleSubjectTiles(partial), [['Total Acres', '80.00'], ['CSR2', '72.3']])
}

// Comp summary: a tile with no figure is dropped; the soil tile is not in the
// filtered list (it always renders).
{
  const s = src('../components/CompSummaryGrid.tsx')
  assert.ok(/filter\(\(\[, v\]\) => !isMissingValue\(v\)\)/.test(s))
  assert.ok(!/'soil_rating'.*shown\(/.test(s))
}

// ── Rule 2: a sold listing with no price shows no price line ──────────────
{
  const sold = auctionDotLabel({ listingType: 'auction', saleStatus: 'sold', companyName: 'Sullivan Auctioneers',
    tractNumber: 1, tractCount: 1, acresText: '40.40', soldPriceText: null, dateText: 'Dec 11, 2026' })
  assert.equal(sold.split('\n').pop(), 'Sold Dec 11, 2026')
  assert.ok(!/—|\$—/.test(sold))
  const listPanel = src('../components/portal/PortalListPanel.tsx')
  assert.ok(/const value = shownValue\(formatPrice\(/.test(listPanel), 'results card: no "Sold —" tile')
}

// ── Rule 3: a placeholder company is no line ──────────────────────────────
{
  for (const companyName of ['Unknown Company', 'Unknown', 'TBD', 'N/A']) {
    const label = auctionDotLabel({ listingType: 'auction', saleStatus: 'auction', companyName,
      tractNumber: null, tractCount: 1, acresText: '40.40', soldPriceText: null, dateText: 'Dec 11, 2026' })
    assert.equal(label, '40.40 ac\nAuction Dec 11, 2026', companyName)
  }
  assert.ok(!/'Unknown owner'/.test(src('../components/map/SavedTractPanel.tsx')))
  assert.ok(!/\|\| 'Unknown'\}/.test(src('../components/portal/PortalTractDetail.tsx')))
  assert.ok(!/\|\| 'Not listed'/.test(src('../components/map/MailingsPanel.tsx')))
}

// ── Rule 4: no sentence about what we don't have ──────────────────────────
{
  assert.equal(noMatchMessage(true, false), 'Nothing matched that search.')
  assert.equal(noMatchMessage(false, false), 'Nothing matched that search.')
  assert.equal(noMatchMessage(true, true), null)
  assert.ok(!/Owner unknown/.test(src('../components/portal/PortalTractDetail.tsx')))
  assert.ok(!/only on file for a portion/.test(src('./countySearchArea.ts')))
  // Ground Truth: a series with no values is no row ("No data" never reached)
  assert.equal((src('../components/portal/GroundTruthPanel.tsx').match(/\.filter\(real\)/g) || []).length, 7)
}

// ── Rule 5: Show Sales off → no last sale on the white parcel labels ──────
{
  const on = JSON.stringify(parcelLabelSegments('Sold: '))
  const off = JSON.stringify(parcelLabelSegments('Sold: ', false))
  for (const p of ['gg_label_acres']) { assert.ok(on.includes(p)); assert.ok(off.includes(p)) }
  for (const p of ['gg_label_ppa', 'gg_label_price', 'gg_label_date', 'Sold: ']) {
    assert.ok(on.includes(p), `on: ${p}`)
    assert.ok(!off.includes(p), `off: ${p}`)
  }
  assert.deepEqual(parcelLabelSegments('Sold: ', true), parcelLabelSegments('Sold: '), 'Show Sales on: unchanged')
  const field = parcelLabelTextField('Sold: ', false)
  assert.equal(field[0], 'format')
  assert.ok(JSON.stringify(field).includes('"owner"'))
  // The map wires the label to salesShown — which a live Goat Search and
  // Find Comps force on, so their sale text never changes.
  const map = src('../components/map/ExploreMap.tsx')
  assert.ok(/'text-field': parcelLabelTextField\('Sold: ', salesShownRef\.current\)/.test(map))
  assert.ok(/setLayoutProperty\(id, 'text-field', parcelLabelTextField\('Sold: ', salesShown\)\)/.test(map))
  assert.ok(/const salesShown = deriveSalesVisibility\(\{ showSales, compMode: !!subjectTractId, searchActive: searchActive \|\| chatSearching \}\)\.sales/.test(map))
}

console.log('no missing-data wording ok')

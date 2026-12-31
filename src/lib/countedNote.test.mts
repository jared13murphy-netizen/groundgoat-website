import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { countedNote, countyPpa } from './countedNote.ts'

assert.equal(countedNote({ avg_price_per_acre: 12000, counted_note: '9 of 10 counted' }), '9 of 10 counted')
// An older server, or an average that counts every sale: nothing added.
assert.equal(countedNote({ avg_price_per_acre: 12000 }), null)
assert.equal(countedNote({ avg_price_per_acre: null, counted_note: '0 of 3 counted' }), null)
assert.equal(countedNote(undefined), null)

const cards = readFileSync(new URL('../components/mapping/SavedReportsPanel.tsx', import.meta.url), 'utf8')
assert.equal(cards.split('countedNote(r.summary)').length - 1, 2, 'both saved-report cards say it')
const cc = readFileSync(new URL('../app/admin/command-center/page.tsx', import.meta.url), 'utf8')
assert.ok(cc.includes('pickedCounty.counted_note'), 'the county map card says it')

// County detail: the server's average wins, 0 included; an older answer is
// worked out as before.
assert.equal(countyPpa({ avg_price_per_acre: 9000, total_sale_amount: 500000, total_acres_sold: 45 }), 9000)
assert.equal(countyPpa({ avg_price_per_acre: 0, total_sale_amount: 500000, total_acres_sold: 5 }), 0)
assert.equal(countyPpa({ total_sale_amount: 500000, total_acres_sold: 50 }), 10000)
assert.equal(countyPpa({ total_sale_amount: 500000, total_acres_sold: 0 }), 0)

for (const f of ['map/CountyDetailPanel', 'portal/PortalAnalyticsPanel']) {
  const src = readFileSync(new URL(`../components/${f}.tsx`, import.meta.url), 'utf8')
  assert.ok(src.includes('countyPpa(data)') && src.includes('countedNote(data)'), `${f} shows the server's average and its note`)
  assert.ok(!src.includes('data.total_sale_amount / data.total_acres_sold'), `${f} works no average out itself`)
  assert.ok(!src.includes('twp.acres * twp.avgPricePerAcre'), `${f} takes a township's dollars from the server`)
}

// Both sets of summary tiles share the rule that never clips a figure.
for (const f of ['CompSummaryGrid', 'map/CountyTiles']) {
  assert.ok(readFileSync(new URL(`../components/${f}.tsx`, import.meta.url), 'utf8').includes('<TileGrid figures='), `${f} uses TileGrid`)
}

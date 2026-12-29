// Which parcel labels win a contested spot. Run: node src/lib/parcelLabelSortKey.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parcelLabelSortKey } from './parcelLabel.ts'

const { createPropertyExpression, latest, validateStyleMin } = createRequire(import.meta.url)('@maplibre/maplibre-gl-style-spec')
const made = createPropertyExpression(parcelLabelSortKey(), latest.layout_symbol['symbol-sort-key'])
assert.equal(made.result, 'success', JSON.stringify(made.value))
const rank = (zoom: number, properties: Record<string, any>) => made.value.evaluate({ zoom }, { type: 1, properties })

// 10 px across is about 5.3 acres at z12, 1.3 at z13, 0.33 at z14.
for (const [z, small, big] of [[12, 5, 5.6], [13, 1.2, 1.4], [14, 0.3, 0.35]]) {
  assert.equal(rank(z, { ll_gisacre: small }), 1, `z${z} ${small} ac`)
  assert.equal(rank(z, { ll_gisacre: big }), 0, `z${z} ${big} ac`)
}
assert.equal(rank(15, { ll_gisacre: 0.01 }), 0) // from z15 nothing changes
assert.equal(rank(12, {}), 0)
assert.equal(rank(12, { ll_gisacre: '40' }), 0)
assert.equal(rank(12, { gisacre: 0.1 }), 1)

assert.deepEqual(validateStyleMin({
  version: 8, glyphs: 'https://x/{fontstack}/{range}.pbf', sources: { s: { type: 'vector', tiles: ['https://x/{z}/{x}/{y}'] } },
  layers: [{ id: 'l', type: 'symbol', source: 's', 'source-layer': 'p', layout: { 'symbol-sort-key': parcelLabelSortKey() } }],
}), [])
assert.ok(readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8').includes("'symbol-sort-key': parcelLabelSortKey()"))
console.log('parcelLabelSortKey: all passed')

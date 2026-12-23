// Never a zero auction / tract count in a Goat Search answer (owner 12/23). Run: node src/lib/zeroCounts.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hideCountPart, hiddenCells, isCountLabel, isZeroCount } from './zeroCounts.ts'

assert.equal(hideCountPart('Auctions', '0'), true)
assert.equal(hideCountPart('Tracts', '0'), true)
assert.equal(hideCountPart('Listings', '0'), true)
assert.equal(hideCountPart('Sullivan Auctioneers auctions', '0'), true)
assert.equal(hideCountPart('Auctions', '61'), false)
assert.equal(hideCountPart('Tracts', '1,204'), false)
assert.equal(hideCountPart('Parcel sales', '0'), false)       // not an auction / tract count
assert.equal(hideCountPart('Avg $/acre', '0'), false)
assert.equal(isCountLabel('Acres'), false)
assert.equal(isZeroCount('—'), false)
assert.equal(isZeroCount('0.00'), true)

// The renderer uses it for both stats and table rows.
const src = readFileSync(new URL('../components/portal/MapChatPanel.tsx', import.meta.url), 'utf8')
assert.match(src, /if \(hideCountPart\(s\.label, s\.value\)\) continue/)
assert.match(src, /const hidden = hiddenCells\(cols, r\)/)
assert.match(src, /filter\(\(_c, j\) => !hidden\.has\(j\)\)/)

// The production 12/23 Iowa row, rendered the new way:
const cols = ['Month', 'Auctions', 'Tracts', 'Acres', 'Parcel sales', 'Avg $/acre', 'Total $']
const row = ['2024-12', '0', '0', '0.00', '393', '$10,513', '$151,524,737']
const hid = hiddenCells(cols, row)
const line = cols.map((c, j) => `${c}: ${row[j]}`).filter((_c, j) => !hid.has(j)).join(' · ')
assert.equal(line, 'Month: 2024-12 · Parcel sales: 393 · Avg $/acre: $10,513 · Total $: $151,524,737')
// a month with real auctions keeps every cell
const row2 = ['2025-01', '61', '345', '38,412.50', '393', '$11,020', '$300,000,000']
assert.equal(hiddenCells(cols, row2).size, 0)
// Acres is hidden only beside a hidden tracts count
assert.equal(hiddenCells(['Month', 'Acres', 'Parcel sales'], ['2024-12', '0', '5']).size, 0)
console.log('zeroCounts tests passed')

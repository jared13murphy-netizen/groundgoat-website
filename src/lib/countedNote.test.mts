import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { countedNote } from './countedNote.ts'

assert.equal(countedNote({ avg_price_per_acre: 12000, counted_note: '9 of 10 counted' }), '9 of 10 counted')
// An older server, or an average that counts every sale: nothing added.
assert.equal(countedNote({ avg_price_per_acre: 12000 }), null)
assert.equal(countedNote({ avg_price_per_acre: null, counted_note: '0 of 3 counted' }), null)
assert.equal(countedNote(undefined), null)

const cards = readFileSync(new URL('../components/mapping/SavedReportsPanel.tsx', import.meta.url), 'utf8')
assert.equal(cards.split('countedNote(r.summary)').length - 1, 2, 'both saved-report cards say it')
const cc = readFileSync(new URL('../app/admin/command-center/page.tsx', import.meta.url), 'utf8')
assert.ok(cc.includes('pickedCounty.counted_note'), 'the county map card says it')

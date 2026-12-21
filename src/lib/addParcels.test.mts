import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ADD_PARCELS_MAX, addParcelsNotice, recordedAcresFor, toggleMember, type MemberAcres } from './addParcels.ts'

const rec = (regrid: number | null, drawn: number | null): MemberAcres => ({ regrid, drawn })

// add, then a second click takes it out again
let m = new Map<string, MemberAcres>([['a', rec(80, 79.6)]])
const add = toggleMember(m, 'b', rec(40, 40.2))
assert.equal(add.op, 'add')
if (add.op !== 'refuse') { assert.equal(add.members.size, 2); m = add.members }
const rem = toggleMember(m, 'b', rec(40, 40.2))
assert.equal(rem.op, 'remove')
if (rem.op !== 'refuse') assert.deepEqual(Array.from(rem.members.keys()), ['a'])
assert.equal(m.size, 2, 'the old map is not changed')

// hard limit
const full = new Map(Array.from({ length: ADD_PARCELS_MAX }, (_, i) => [String(i), rec(1, 1)] as [string, MemberAcres]))
assert.equal(toggleMember(full, 'x', rec(1, 1)).op, 'refuse')
assert.equal(toggleMember(full, '3', rec(1, 1)).op, 'remove', 'taking one out is always allowed')

// recorded acres: sum while the outline is the parcels themselves
assert.deepEqual(recordedAcresFor(m, 119.8), { regrid: 120, drawn: 119.8 })
assert.equal(recordedAcresFor(m, 100), null, 'reshaped: measured acres')
assert.equal(recordedAcresFor(new Map([['a', rec(null, 10)]]), 10), null, 'unknown record: measured')
assert.equal(recordedAcresFor(new Map(), 10), null)

// notices
assert.match(addParcelsNotice({ op: 'add', count: 2, acres: 120, piecesBefore: 1, piecesAfter: 1 }), /^Parcel added\. 2 parcels · 120\.00 ac\.$/)
assert.match(addParcelsNotice({ op: 'add', count: 3, acres: 160, piecesBefore: 1, piecesAfter: 2 }), /does not touch/)
assert.match(addParcelsNotice({ op: 'add', count: 41, acres: 5000, piecesBefore: 1, piecesAfter: 1 }), /a lot of ground/)
assert.match(addParcelsNotice({ op: 'add', count: 3, acres: 12000, piecesBefore: 1, piecesAfter: 1 }), /a lot of ground/)
assert.match(addParcelsNotice({ op: 'remove', count: 1, acres: 80, piecesBefore: 1, piecesAfter: 1 }), /^Parcel taken out\. 1 parcel · 80\.00 ac\.$/)

// wiring: the bar has the button, the editor sends the parcels as sources,
// the Reports panel offers the Plat Map with its four boxes
const bar = readFileSync(new URL('../components/mapping/MapItToolbar.tsx', import.meta.url), 'utf8')
assert.match(bar, /'Add parcels'/)
const ed = readFileSync(new URL('../components/mapping/useTractEditor.ts', import.meta.url), 'utf8')
assert.match(ed, /membersTouchedRef\.current\s*\?\s*Array\.from\(membersRef\.current\.keys\(\)\)/)
assert.match(ed, /if \(addingRef\.current\) return/, 'no corner added while picking parcels')
const panel = readFileSync(new URL('../components/reports/ReportsPanel.tsx', import.meta.url), 'utf8')
assert.match(panel, /'elevation_3d', 'plat_map'\]/)
assert.match(panel, /kind === 'plat_map' \? \{ plat \}/)
const cm = readFileSync(new URL('./configurableMapping.ts', import.meta.url), 'utf8')
assert.match(cm, /'applicator', 'plat_map'\] as const/)
assert.match(cm, /\['parcel_lines', 'Parcel lines'\],\s*\['labels', 'Owner name and acre labels'\],\s*\['streets', 'Streets'\],\s*\['satellite', 'Satellite view'\]/)
assert.match(cm, /PLAT_DEFAULTS: PlatOptions = \{ parcel_lines: true, labels: true, streets: true, satellite: false \}/)
console.log('addParcels ok')

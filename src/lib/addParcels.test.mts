import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ADD_PARCELS_MAX, addParcelsNotice, geometryPieces, memberKey, recordedAcresFor, toggleMember, type MemberAcres } from './addParcels.ts'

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
// a two-part parcel that touches with one part merged: not "does not touch"
assert.match(addParcelsNotice({ op: 'add', count: 3, acres: 272.78, piecesBefore: 1, piecesAfter: 2, addedPieces: 2 }), /^Parcel added\./)
assert.match(addParcelsNotice({ op: 'add', count: 3, acres: 272.78, piecesBefore: 1, piecesAfter: 3, addedPieces: 2 }), /does not touch/)
assert.equal(geometryPieces({ type: 'MultiPolygon', coordinates: [[], []] }), 2)
assert.equal(geometryPieces({ type: 'Polygon', coordinates: [] }), 1)
assert.equal(geometryPieces(null), 0)

// 12/21 bug: members keyed by the tile path, so the server could not find
// them on save. Keys are the ll_uuid whatever the click carried.
const U1 = 'aaaaaaaa-1111-4111-8111-111111111111', U2 = 'bbbbbbbb-2222-4222-8222-222222222222', U3 = 'cccccccc-3333-4333-8333-333333333333'
assert.equal(memberKey('/us/ia/butler/123', { ll_uuid: U2 }), U2)
assert.equal(memberKey(U2, { ll_uuid: U2 }), U2)
assert.equal(memberKey('/us/ia/butler/123', null), '/us/ia/butler/123', 'no ll_uuid known: the click id')
// 3-parcel farm: first parcel seeded by ll_uuid, two added by map clicks
// (paths). The toolbar figure is the recorded sum, the keys sent on save
// are the three ll_uuids, and clicking the first parcel again removes it
// (it used to be added a second time under its path).
let farm = new Map<string, MemberAcres>([[U1, rec(80.02, 80.1)]])
for (const [path, u, r] of [['/us/ia/butler/2', U2, rec(54.34, 54.4)], ['/us/ia/butler/3', U3, rec(40.36, 40.37)]] as const) {
  const st = toggleMember(farm, memberKey(path, { ll_uuid: u }), r)
  assert.equal(st.op, 'add'); if (st.op !== 'refuse') farm = st.members
}
assert.deepEqual(Array.from(farm.keys()), [U1, U2, U3])
const bar3 = recordedAcresFor(farm, 174.87)
assert.ok(bar3 && Math.abs(bar3.regrid - 174.72) < 1e-9, 'toolbar shows the recorded sum the server saves')
assert.equal(toggleMember(farm, memberKey('/us/ia/butler/1', { ll_uuid: U1 }), rec(80.02, 80.1)).op, 'remove')

// 12/21 (sandbox): the first parcel came back under its Explore id when Map
// It opened it and under its national id when clicked on the map; keyed by
// ll_uuid a second click ADDED it again (4 parcels). regrid_uuid is the one
// id either way, and a member saved under an older id is still found.
const EXPLORE = '7ec525b2-09be-4590-bc92-152b319dca9f', NAT = 'c37b5cdd-7790-5a72-b608-f4514be687b8'
const seedKey = memberKey(EXPLORE, { ll_uuid: EXPLORE, regrid_uuid: NAT })
assert.equal(seedKey, NAT)
const seeded = new Map<string, MemberAcres>([[seedKey, rec(98.06, 98.1)]])
assert.equal(toggleMember(seeded, memberKey('/us/ia/butler/west-point/3574', { ll_uuid: NAT, regrid_uuid: NAT }, seeded), rec(98.06, 98.1)).op, 'remove')
const saved = new Map<string, MemberAcres>([[EXPLORE, rec(null, null)]])
assert.equal(memberKey('/us/ia/butler/west-point/3574', { ll_uuid: NAT, regrid_uuid: NAT }, saved), NAT, 'not held under that id')
assert.equal(memberKey(EXPLORE, { ll_uuid: EXPLORE, regrid_uuid: NAT }, saved), EXPLORE, 'held under its saved id: that key, so it is taken out')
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
assert.match(ed, /const id = memberKey\(clicked, d\?\.parcel, membersRef\.current\)/, 'members keyed by the stable id after the lookup')
assert.match(ed, /const firstKey = .*memberKey\(/, 'the first parcel is keyed the same way')
assert.match(ed, /toggleMember\(membersRef\.current, id, /)
const panel = readFileSync(new URL('../components/reports/ReportsPanel.tsx', import.meta.url), 'utf8')
assert.match(panel, /'elevation_3d', 'plat_map'\]/)
assert.match(panel, /kind === 'plat_map' \? \{ plat \}/)
const cm = readFileSync(new URL('./configurableMapping.ts', import.meta.url), 'utf8')
assert.match(cm, /'applicator', 'plat_map'\] as const/)
assert.match(cm, /\['parcel_lines', 'Parcel lines'\],\s*\['labels', 'Owner name and acre labels'\],\s*\['streets', 'Streets'\],\s*\['satellite', 'Satellite view'\]/)
assert.match(cm, /PLAT_DEFAULTS: PlatOptions = \{ parcel_lines: true, labels: true, streets: true, satellite: false \}/)
console.log('addParcels ok')

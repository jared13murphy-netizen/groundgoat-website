// Run: node src/lib/ccCountyList.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { countyList } from './ccCountyList.ts'

const P = (name: string, w: number[]) => ({ name, plan: 'basic', new_in_days: w })
const d = {
  people: [P('Old Al', []), P('New Bo', [7, 30, 90]), P('Mid Cy', [90])],
  staff: [{ name: 'Sam Staff', new_in_days: [30, 90] }, { name: 'Tom Staff', new_in_days: [] }],
  subs: { 0: { all: 5, staff: 2 }, 7: { all: 1, staff: 0 }, 30: { all: 2, staff: 1 }, 90: { all: 3, staff: 1 } } as any,
}
// 7 / 30 / 90 d: the list is exactly the people the top box counts
for (const per of [7, 30, 90]) {
  const l = countyList(d, 'all', per)
  assert.equal(l.people.length + l.staff.length, d.subs[per].all, `list == top box at ${per} d`)
  assert.equal(l.staff.length, d.subs[per].staff)
}
assert.deepEqual(countyList(d, 'all', 90).people.map(x => x.name), ['New Bo', 'Mid Cy'])
// Now: everyone, staff included; other views: the old list, no staff rows
const now = countyList(d, 'all', 0)
assert.equal(now.people.length + now.staff.length, 5)
assert.deepEqual(countyList(d, 'new', 30), { people: d.people, staff: [] })
// a server without new_in_days (or without subs): the old list
assert.equal(countyList({ ...d, people: d.people.map(({ new_in_days, ...x }) => x) }, 'all', 7).people.length, 3)
assert.deepEqual(countyList({ people: d.people }, 'all', 7), { people: d.people, staff: [] })
// the panel uses it
const v7 = readFileSync(new URL('../components/admin/CommandCenterV7.tsx', import.meta.url), 'utf8')
assert.ok(v7.includes('countyList(d, mode, per)'))

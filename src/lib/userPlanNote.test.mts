// Run: node src/lib/userPlanNote.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planRowNote } from './userPlanNote.ts'

assert.equal(planRowNote({ note: 'previously: IL, IA, MO' }, {}, 0), 'previously: IL, IA, MO')
assert.equal(planRowNote({ note: '  x  ' }, null, 3), 'x', 'row note on any row')
assert.equal(planRowNote({}, { previously_states: ['IL', 'IA', 'MO'] }, 0), 'previously: IL, IA, MO')
assert.equal(planRowNote({}, { previously_states: ['IL'] }, 1), null, 'plan list only once')
assert.equal(planRowNote({ note: 'row' }, { previously_states: ['IL'] }, 0), 'row', 'row note wins')
// older servers / bad values: nothing shown, never throws
assert.equal(planRowNote({}, {}, 0), null)
assert.equal(planRowNote(null, undefined, 0), null)
assert.equal(planRowNote({ note: null }, { previously_states: null }, 0), null)
assert.equal(planRowNote({ note: 42 }, { previously_states: 'IL' }, 0), null)
assert.equal(planRowNote({ note: '' }, { previously_states: [null, '', 'NE'] }, 0), 'previously: NE')
assert.equal(planRowNote({}, { previously_states: [] }, 0), null)
const src = readFileSync(new URL('../components/admin/UserDetailInfo.tsx', import.meta.url), 'utf8')
assert.ok(src.includes('planRowNote(s, d.plan, i)'))
console.log('PASS user plan note')

// Run: node src/lib/userPlanNote.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planRowNote, planRowWhere, subWhere, isNationwideRow } from './userPlanNote.ts'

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

// "Where" cell: nationwide Basic/Premium never shows the home state as the plan's place
assert.equal(planRowWhere({ plan: 'premium_state', state: 'IL' }, true), 'All states')
assert.equal(planRowWhere({ plan: 'basic_state', state: 'IL' }, true), 'All states')
assert.equal(planRowWhere({ plan: 'premium_state', state: 'IL' }, false), 'IL', 'switch off: state limits the plan')
assert.equal(planRowWhere({ plan: 'premium_state', state: 'IL' }, undefined), 'IL', 'older server')
assert.equal(planRowWhere({ plan: 'state', state: 'IL' }, true), 'IL', 'legacy state plan stays one state')
assert.equal(planRowWhere({ plan: 'county', state: 'IL', county: 'Stark' }, true), 'Stark County, IL', 'legacy county plan')
assert.equal(planRowWhere({ plan: 'firm', state: 'IL' }, false), 'All states')
assert.equal(planRowWhere(null, true), '—')

// admin users list / payments / customer cancelled list
assert.equal(subWhere({ subscription_type: 'premium_state', state: 'IL' }, true), 'All states')
assert.equal(subWhere({ subscription_type: 'basic_state', state: 'IL' }, true, 'Every U.S. state'), 'Every U.S. state')
assert.equal(subWhere({ subscription_type: 'basic_state', state: 'IL' }, false), 'IL')
assert.equal(subWhere({ subscription_type: 'county', state: 'IL', county: 'Stark' }, true, 'All states', ' County'), 'Stark County, IL')
assert.equal(subWhere({ subscription_type: 'state', state: 'IA' }, true), 'IA')
assert.equal(subWhere({ subscription_type: 'premium_state', state: 'IL' }, undefined), 'IL')
assert.equal(isNationwideRow({ subscription_type: 'firm' }, true), false)

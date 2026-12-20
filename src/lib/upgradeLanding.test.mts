// Run: node src/lib/upgradeLanding.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hasNoPlan, upgradeLanding } from './upgradeLanding.ts'

const SUB = '/account/subscription?addState=1'
assert.equal(upgradeLanding({ areas: [] }, SUB), '/signup?step=2')
assert.equal(upgradeLanding({ areas: [{ status: 'canceled' }, { status: 'expired' }] }, SUB), '/signup?step=2')
for (const st of ['active', 'trialing', 'past_due']) assert.equal(upgradeLanding({ areas: [{ status: st }] }, SUB), SUB, st)
assert.equal(upgradeLanding({ areas: [], free_account: 'basic_state' }, SUB), SUB)
// Unknown answer (failed request, older server): keep today's landing.
for (const bad of [null, undefined, 'x', {}, { areas: null }]) assert.equal(hasNoPlan(bad), false)
const page = readFileSync(new URL('../app/upgrade/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('upgradeLanding('), 'the upgrade page uses it')
console.log('upgradeLanding ok')

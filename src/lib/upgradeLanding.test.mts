// Run: node src/lib/upgradeLanding.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hasNoPlan, upgradeLanding, upgradeRoute } from './upgradeLanding.ts'

const SUB = '/account/subscription?addState=1'
assert.equal(upgradeLanding({ areas: [] }, SUB), '/signup?step=2')
assert.equal(upgradeLanding({ areas: [{ status: 'canceled' }, { status: 'expired' }] }, SUB), '/signup?step=2')
for (const st of ['active', 'trialing', 'past_due']) assert.equal(upgradeLanding({ areas: [{ status: st }] }, SUB), SUB, st)
assert.equal(upgradeLanding({ areas: [], free_account: 'basic_state' }, SUB), SUB)
// Unknown answer (failed request, older server): keep today's landing.
for (const bad of [null, undefined, 'x', {}, { areas: null }]) assert.equal(hasNoPlan(bad), false)
const page = readFileSync(new URL('../app/upgrade/page.tsx', import.meta.url), 'utf8')
// 12/20: the page decides through upgradeRoute (which uses upgradeLanding).
assert.ok(page.includes('upgradeRoute('), 'the upgrade page uses it')
assert.ok(!page.includes("router.replace('/signup')"), 'never the account form for a signed-out person')

// upgradeRoute (12/20 audit W1 + W3)
const base = { signedIn: true, areasKnown: true, areas: { areas: [] }, switchReady: true, switchKnown: true,
  nationwide: true, selfPath: '/upgrade?state=IA', subscriptionPage: SUB }
// Signed out: sign-in (not the account form), coming back here.
assert.equal(upgradeRoute({ ...base, signedIn: false }), '/signin?redirect=%2Fupgrade%3Fstate%3DIA')
// No plan: the plan step whatever the switch says, read or not.
for (const sw of [{ switchKnown: true, nationwide: true }, { switchKnown: true, nationwide: false },
  { switchKnown: false, nationwide: false }, { switchReady: false, switchKnown: false, nationwide: false }]) {
  assert.equal(upgradeRoute({ ...base, ...sw }), '/signup?step=2', JSON.stringify(sw))
}
assert.equal(upgradeRoute({ ...base, areas: { areas: [{ status: 'canceled' }] }, switchKnown: false, nationwide: false }), '/signup?step=2')
// A plan: Subscription page; the old per-state page ONLY when the server said OFF.
const plan = { areas: [{ status: 'active' }] }
assert.equal(upgradeRoute({ ...base, areas: plan }), SUB)
assert.equal(upgradeRoute({ ...base, areas: plan, switchKnown: false, nationwide: false }), SUB)
assert.equal(upgradeRoute({ ...base, areas: plan, switchKnown: true, nationwide: false }), 'stay')
assert.equal(upgradeRoute({ ...base, areas: plan, switchReady: false }), 'wait')
assert.equal(upgradeRoute({ ...base, areasKnown: false }), 'wait')
// Areas could not be read: never the per-state page unless the switch is really OFF.
assert.equal(upgradeRoute({ ...base, areas: null, switchKnown: false, nationwide: false }), SUB)
console.log('upgradeLanding ok')

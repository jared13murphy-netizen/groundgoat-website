// Owner 12/1, ruling 10. Run: node src/lib/addStateMode.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { addStateMode, newPlanTier, newPlanStates } from './addStateMode.ts'

const row = (state: string, o: Record<string, unknown> = {}) => ({
  state, status: 'active', subscription_type: 'basic_state', payment_platform: 'stripe', cancelled_at: null, ...o,
})
// card plan: in place (unchanged)
assert.equal(addStateMode([row('IA')]), 'add_to_card_plan')
// set up by Ground Goat (granted): a card plan for every state (was a dead end)
assert.equal(addStateMode([row('IA', { payment_platform: null, subscription_type: 'premium_state' })]), 'new_card_plan')
assert.equal(addStateMode([row('IA', { payment_platform: null })]), 'new_card_plan')
// Apple: the app while it renews, a card plan once the renewal is off
assert.equal(addStateMode([row('IA', { payment_platform: 'apple' })]), 'apple_app')
assert.equal(addStateMode([row('IA', { payment_platform: 'apple', cancelled_at: '2026-11-30' })]), 'new_card_plan')
// card + anything: the card plan takes the state
assert.equal(addStateMode([row('IA'), row('NE', { payment_platform: 'apple' })]), 'add_to_card_plan')
// granted + renewing Apple: Apple would keep charging
assert.equal(addStateMode([row('IA', { payment_platform: null }), row('NE', { payment_platform: 'apple' })]), 'apple_app')
// nothing live
assert.equal(addStateMode([]), 'none')
assert.equal(addStateMode(null), 'none')
assert.equal(addStateMode([row('IA', { status: 'cancelled' })]), 'none')
// legacy county rows keep the old path
assert.equal(addStateMode([row('IA', { payment_platform: null, subscription_type: 'county' })]), 'add_to_card_plan')

assert.equal(newPlanTier([row('IA', { subscription_type: 'premium_state' })]), 'premium_state')
assert.equal(newPlanTier([row('IA')]), 'basic_state')
assert.deepEqual(newPlanStates([row('ia'), row('NE'), row('NE')], 'mo'), ['IA', 'NE', 'MO'])
assert.deepEqual(newPlanStates([row('IA')], 'IA'), ['IA'])

// No purchase step on the Subscription page tells anyone to contact us.
const page = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
const modal = page.slice(page.indexOf('{/* Add State Modal */}'))
for (const bad of ['contact us', 'mailto:', 'info@groundgoat', 'email us']) {
  assert.ok(!modal.toLowerCase().includes(bad), `Add State / upgrade modals mention "${bad}"`)
}
console.log('addStateMode tests passed')

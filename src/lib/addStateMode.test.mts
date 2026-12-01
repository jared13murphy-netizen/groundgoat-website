// Owner 12/1, ruling 10. Run: node src/lib/addStateMode.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  addStateMode, newPlanTier, newPlanStates, isCardBilled, showsManageBilling, isGrantedOnly, addStateRefusal,
} from './addStateMode.ts'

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

// Manage Billing / Remove only for card plans (sandbox 12/1: granted plans
// got "Unable to open billing portal" / an App Store message).
const granted = row('IA', { payment_platform: null, subscription_type: 'premium_state' })
assert.equal(isCardBilled(row('IA')), true)
assert.equal(isCardBilled(granted), false)
assert.equal(isCardBilled(row('IA', { payment_platform: 'apple' })), false)
assert.equal(showsManageBilling([granted]), false)
assert.equal(showsManageBilling([granted, row('NE')]), true)
assert.equal(showsManageBilling([row('IA', { status: 'past_due' })]), true)   // fix the card
assert.equal(showsManageBilling([row('IA', { status: 'cancelled' })]), false)
assert.equal(isGrantedOnly([granted]), true)
assert.equal(isGrantedOnly([granted, row('NE')]), false)
assert.equal(isGrantedOnly([]), false)

// Add a State refused: never a raw code; new_card_plan switches to the
// one-card-plan checkout.
const handoff = addStateRefusal({ detail: 'Your plan was set up by Ground Goat, so nothing is billed for it.', code: 'new_card_plan' })
assert.equal(handoff.switchToNewPlan, true)
assert.ok(handoff.message.startsWith('Your plan was set up'))
const legacy = addStateRefusal({ detail: 'no_existing_subscription' })
assert.equal(legacy.switchToNewPlan, false)
assert.ok(!legacy.message.includes('_'))
assert.equal(addStateRefusal({ detail: 'some_other_code' }).message, 'Could not add the state. Nothing was charged.')
assert.equal(addStateRefusal(null).message, 'Could not add the state. Nothing was charged.')
assert.equal(addStateRefusal({ detail: 'You are already subscribed to this state.' }).message, 'You are already subscribed to this state.')

// The page uses these (not the old checks).
const pageSrc = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
assert.ok(!pageSrc.includes("data.detail === 'no_existing_subscription'"))
assert.ok(pageSrc.includes('showsManageBilling(') && pageSrc.includes('isCardBilled('))

// No purchase step on the Subscription page tells anyone to contact us.
const page = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
const modal = page.slice(page.indexOf('{/* Add State Modal */}'))
for (const bad of ['contact us', 'mailto:', 'info@groundgoat', 'email us']) {
  assert.ok(!modal.toLowerCase().includes(bad), `Add State / upgrade modals mention "${bad}"`)
}
console.log('addStateMode tests passed')

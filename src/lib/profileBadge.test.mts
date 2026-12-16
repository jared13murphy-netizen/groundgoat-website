// Account page badge = the phone app's Profile badge (round 6, 12/16).
// Run: node src/lib/profileBadge.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { profileBadge } from './profileBadge.ts'
import { parsePricing, resolveSwitch } from './planSwitch.ts'

// GET /api/pricing plans[tier].label -> the labels the badge uses
const sw = resolveSwitch(parsePricing({ nationwide: true, plans: { basic_state: { label: 'Basic' }, premium_state: { label: 'Premium' } } }), {
  perUser: false, annualBase: 2400, annualPerAdditionalUser: 119.88, includedUsers: 3, maxUsers: 10, trialDays: 30,
})
const L = sw.planLabels
assert.deepEqual(L, { basic_state: 'Basic', premium_state: 'Premium' })

const ind = { account_type: 'individual' }
const row = (subscription_type: string, status: string) => ({ subscription_type, status })
// GET /api/subscriptions/areas rows
assert.equal(profileBadge(ind, [row('basic_state', 'active')], L), 'Basic')
assert.equal(profileBadge(ind, [row('basic_state', 'trialing')], L), 'Basic')
assert.equal(profileBadge(ind, [row('premium_state', 'past_due')], L), 'Premium')
assert.equal(profileBadge(ind, [row('basic_state', 'active'), row('premium_state', 'active')], L), 'Premium', 'Premium wins')
assert.equal(profileBadge(ind, [], L), 'No plan')
assert.equal(profileBadge(ind, [row('premium_state', 'canceled')], L), 'No plan')
assert.equal(profileBadge(ind, null, L), null, 'not loaded: no badge')
assert.equal(profileBadge(ind, [row('premium_state', 'active')], {}), 'Premium', 'older server: same fallback names as the app')
assert.equal(profileBadge(ind, [row('basic_state', 'active')], { basic_state: 'Basic Plus' }), 'Basic Plus', 'server name wins')
// roles, exactly as the app
assert.equal(profileBadge({ account_type: 'firm_admin' }, null, L), 'Firm Admin')
assert.equal(profileBadge({ account_type: 'firm_user' }, null, L), 'Firm Member')
assert.equal(profileBadge({ account_type: 'groundgoat_admin' }, null, L), 'Admin')
assert.equal(profileBadge({ account_type: 'groundgoat_sales' }, null, L), 'Sales Rep')
assert.equal(profileBadge({ account_type: 'groundgoat_sales_manager' }, null, L), 'Sales Manager')

const page = readFileSync(new URL('../app/account/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('{profileBadge(user, subscriptionData ? (subscriptionData.areas || []) : null, planSwitch.planLabels)}'))
assert.ok(!page.includes("'Individual'"), 'no "Individual" badge')
console.log('PASS account badge = app badge')

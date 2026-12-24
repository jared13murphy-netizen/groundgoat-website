// Run: node src/lib/trialCopy.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readTrialEligible, signupTrialEligible, trialCopy } from './trialCopy.ts'

assert.equal(readTrialEligible({ trial_eligible: false }), false)
assert.equal(readTrialEligible({ trial_eligible: true }), true)
assert.equal(readTrialEligible({}), null, 'older server')
assert.equal(readTrialEligible(null), null)
assert.equal(readTrialEligible({ trial_eligible: 'false' }), null)

// Unknown / eligible: exactly today's wording.
for (const e of [null, true] as const) {
  const c = trialCopy(e, '$59.99/mo')
  assert.equal(c.badge, '30 Days Free')
  assert.equal(c.button, 'Start My 30 Days Free')
  assert.equal(c.priceLabel, 'After 30 days free')
  assert.equal(c.cardNote, 'Start with a 30-day free trial')
  assert.equal(c.chargeNotice, null)
  assert.equal(c.assurance, '$0 today. Nothing is charged for 30 days. Cancel anytime.')
}
// Used trial: charged today, with the amount; never "free".
const used = trialCopy(false, '$799.99/yr')
assert.ok(used.chargeNotice!.includes('$799.99/yr') && used.chargeNotice!.includes('today'))
assert.equal(used.button, 'Pay $799.99/yr now')
assert.equal(used.assurance, null, 'never "$0 today" to someone who is charged today')
assert.equal(used.chargeNotice, 'Your free trial was already used \u2014 you\u2019ll be charged $799.99/yr today.')
for (const v of Object.values(used)) assert.ok(!/free(?! trial)/i.test(String(v)) || /free trial was already used/.test(String(v)), `no free promise: ${v}`)

// Which answer the sign-up page uses (owner 12/24: one free trial per person).
const no = { trial_eligible: false }, yes = { trial_eligible: true }
assert.equal(signupTrialEligible({ me: null, verify: null, plan: 'basic_state' }), null, 'anonymous first screen: today\'s copy')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'basic_state' }), false, 'email known from the code check')
assert.equal(signupTrialEligible({ me: yes, verify: no, plan: 'premium_state' }), true, 'signed in: /me decides')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'firm' }), false, 'firm admin follows the person rule')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'firm', promo: { valid: true, discount_type: 'trial_days' } }), null,
  'a trial-days promo is honoured as before')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'firm', promo: { valid: true, discount_type: 'percent_off' } }), false)

const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(!signup.includes('Start My 30 Days Free'), 'button follows trial_eligible')
assert.ok(!signup.includes('After 30 days free') && !signup.includes('Total after 30 days free'))
assert.ok(signup.includes("const trialEligible = signupTrialEligible({ me: meForTrial, verify: verifyForTrial, plan: selectedPlan, promo: promoValidation })"))
assert.ok(signup.includes('setVerifyForTrial(data)'), 'the code check answer is kept')
console.log('PASS trial copy')

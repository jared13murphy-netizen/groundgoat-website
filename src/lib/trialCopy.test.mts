// Run: node src/lib/trialCopy.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readTrialEligible, trialCopy } from './trialCopy.ts'

assert.equal(readTrialEligible({ trial_eligible: false }), false)
assert.equal(readTrialEligible({ trial_eligible: true }), true)
assert.equal(readTrialEligible({}), null, 'older server')
assert.equal(readTrialEligible(null), null)
assert.equal(readTrialEligible({ trial_eligible: 'false' }), null)
assert.equal(readTrialEligible({ trial_eligible: true, firm: { trial_eligible: false } }, true), false, 'firm object wins for a firm plan')
assert.equal(readTrialEligible({ trial_eligible: true, firm: { trial_eligible: false } }, false), true)
assert.equal(readTrialEligible({ trial_eligible: false, firm: {} }, true), false)

// Unknown / eligible: exactly today's wording.
for (const e of [null, true] as const) {
  const c = trialCopy(e, '$59.99/mo')
  assert.equal(c.badge, '30 Days Free')
  assert.equal(c.button, 'Start My 30 Days Free')
  assert.equal(c.priceLabel, 'After 30 days free')
  assert.equal(c.cardNote, 'Start with a 30-day free trial')
  assert.equal(c.chargeNotice, null)
}
// Used trial: charged today, with the amount; never "free".
const used = trialCopy(false, '$799.99/yr')
assert.ok(used.chargeNotice!.includes('$799.99/yr') && used.chargeNotice!.includes('today'))
assert.equal(used.button, 'Pay $799.99/yr now')
for (const v of Object.values(used)) assert.ok(!/free(?! trial)/i.test(String(v)) || /used your free trial/.test(String(v)), `no free promise: ${v}`)

const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(!signup.includes('Start My 30 Days Free'), 'button follows trial_eligible')
assert.ok(!signup.includes('After 30 days free') && !signup.includes('Total after 30 days free'))
assert.ok(signup.includes('readTrialEligible('))
console.log('PASS trial copy')

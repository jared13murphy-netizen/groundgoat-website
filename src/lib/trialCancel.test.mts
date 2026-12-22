import assert from 'node:assert/strict'
import { TRIAL_CANCEL_NOTICE, UNPAID_CANCEL_NOTICE, cancelWarning, needsTrialWarning } from './trialCancel.ts'

// trial: says access ends now, and that nothing is charged
assert.match(TRIAL_CANCEL_NOTICE, /30-day free trial/)
assert.match(TRIAL_CANCEL_NOTICE, /ends right away, not at the end of the 30 days/)
assert.match(TRIAL_CANCEL_NOTICE, /not been charged/)
assert.equal(cancelWarning('trialing', 'Dec 29, 2026'), TRIAL_CANCEL_NOTICE)

// paid: keeps access to the paid-through date
const paid = cancelWarning('active', 'Dec 29, 2026')
assert.match(paid, /keep access until Dec 29, 2026/)
assert.doesNotMatch(paid, /right away/)
assert.match(cancelWarning('active', null), /end of the time you have paid for/)
assert.equal(cancelWarning('past_due', 'Feb 16, 2027'), UNPAID_CANCEL_NOTICE)
assert.equal(cancelWarning('unpaid', null), UNPAID_CANCEL_NOTICE)
assert.doesNotMatch(UNPAID_CANCEL_NOTICE, /keep access/)

// the billing page warning shows if either the server or the page knows it is a trial
assert.equal(needsTrialWarning(true, false), true)
assert.equal(needsTrialWarning(undefined, true), true)
assert.equal(needsTrialWarning(false, false), false)
assert.equal(needsTrialWarning(undefined, false), false)

console.log('trialCancel: all checks passed')

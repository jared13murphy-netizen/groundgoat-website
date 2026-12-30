import assert from 'node:assert/strict'
import { trialCancelNotice, UNPAID_CANCEL_NOTICE, cancelWarning, needsTrialWarning } from './trialCancel.ts'

// trial (owner 12/27): access to the trial's end, never charged
assert.equal(cancelWarning('trialing', 'December 29, 2026'),
  "Your free trial runs until December 29, 2026. If you cancel, you keep access until then and you won't be charged.")
assert.match(trialCancelNotice(null), /keep access until the trial ends and you won't be charged/)
assert.doesNotMatch(cancelWarning('trialing', null), /right away|null/)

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

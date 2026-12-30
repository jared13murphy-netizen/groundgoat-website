// Sign-up never guesses the nationwide switch (owner 12/17).
// Run: node src/lib/plansGate.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { plansGate, plansRetryWaitMs, PLANS_RETRY_DELAYS_MS } from './planSwitch.ts'

assert.equal(plansGate(false, false, 3), 'loading')   // first read in flight
assert.equal(plansGate(true, true, 3), 'ok')          // server answered
assert.equal(plansGate(false, true, 3), 'ok')         // cached earlier answer
assert.equal(plansGate(true, false, 2), 'loading')    // retrying
assert.equal(plansGate(true, false, 0), 'waiting')    // quick retries unanswered: says so, keeps asking
assert.ok(PLANS_RETRY_DELAYS_MS.length >= 2 && PLANS_RETRY_DELAYS_MS.every((ms) => ms > 0 && ms <= 5000))

const su = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(su.includes("if (step >= 2 && gate !== 'ok') return"), 'no checkout on a guess')
assert.ok(su.includes("{step === 2 && gate === 'ok' && !planPending && ("))
assert.ok(su.includes("{step === 3 && gate === 'ok' && selectedPlan === 'firm' && ("))
assert.ok(su.includes("{step === 3 && gate === 'ok' && selectedPlan !== 'firm' && ("), 'no state picker on a guess')
// No button to press: the page keeps asking for as long as it is open.
assert.ok(su.includes('data-testid="plans-waiting">{STILL_CONNECTING}'))
assert.ok(su.includes('plansRetryWaitMs(plansAsks)') && !/plans-retry"/.test(su))
for (let n = 0; n < 50; n++) assert.ok(plansRetryWaitMs(n) > 0 && plansRetryWaitMs(n) <= 15000)
const hook = readFileSync(new URL('../hooks/usePlanSwitch.ts', import.meta.url), 'utf8')
assert.ok(hook.includes('known: prev.known || !!parsed') && hook.includes("ready: false, known: true"))
console.log('plansGate ok')

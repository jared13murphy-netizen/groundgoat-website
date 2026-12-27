// Run: node src/lib/cancelledSignin1227.test.mts
// Owner 12/27: after sign-in, a person whose plan ended (cancelled by choice
// or for non-payment) lands on the Manage Subscription page; a person who
// never had a plan still gets the plan step.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { signinLanding } from './signinRoute.ts'

const base = { accountType: 'individual', allowedForExplore: false, redirect: '', tutorialsDest: null, plansKnown: true }
assert.deepEqual(signinLanding({ ...base, noPlan: true, hadPlan: true }), { go: '/account/subscription' })
assert.deepEqual(signinLanding({ ...base, noPlan: true, hadPlan: false }), { go: '/signup?step=2', toPlanStep: true })
assert.deepEqual(signinLanding({ ...base, noPlan: true }), { go: '/signup?step=2', toPlanStep: true })
// a plan-flow redirect the person asked for is still honoured
assert.deepEqual(signinLanding({ ...base, noPlan: true, hadPlan: true, redirect: '/upgrade' }), { go: '/upgrade' })
// a live plan: unchanged
assert.deepEqual(signinLanding({ ...base, noPlan: false, hadPlan: true }), { go: '/account' })
assert.deepEqual(signinLanding({ ...base, noPlan: false, hadPlan: true, redirect: '/account/notifications' }), { go: '/account/notifications' })
// plans not read: unchanged
assert.deepEqual(signinLanding({ ...base, plansKnown: false, noPlan: true, hadPlan: true }), { retry: true })
// staff / firm: unchanged
assert.deepEqual(signinLanding({ ...base, accountType: 'firm_admin', noPlan: true, hadPlan: true }), { go: '/access' })

const signin = readFileSync(new URL('../app/signin/page.tsx', import.meta.url), 'utf8')
assert.ok(signin.includes("reach(API_URL, '/api/subscriptions', {"), 'past plans read from GET /api/subscriptions')
assert.ok(signin.includes('if (noPlan && plansKnown) {'), 'read only for someone with no live plan')
assert.ok(signin.includes('hadPlan = Array.isArray(past) && past.length > 0'))
assert.ok(/noPlan,\s*hadPlan,/.test(signin))

console.log('cancelledSignin1227: all passed')

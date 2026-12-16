// Run: node src/lib/planParam.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { signupPlanParam, signupStartStep } from './planParam.ts'

for (const [raw, want] of [
  ['basic_state', 'basic_state'], ['basic', 'basic_state'], ['Basic', 'basic_state'],
  ['premium_state', 'premium_state'], ['premium', 'premium_state'], ['PREMIUM', 'premium_state'],
  ['firm', 'firm'], ['management_firm', 'firm'], ['management-firm', 'firm'], ['Management Firm', 'firm'],
] as const) assert.equal(signupPlanParam(raw), want, raw)
for (const bad of ['', 'gold', 'county', '__proto__', 'constructor', 'toString', null, undefined, 3, ['premium']])
  assert.equal(signupPlanParam(bad), null, `unknown: ${String(bad)}`)

assert.equal(signupStartStep(null, null, null), 1)
assert.equal(signupStartStep('2', null, 'gold'), 2)
assert.equal(signupStartStep('3', null, 'gold'), 2, 'unknown plan -> plan picker')
assert.equal(signupStartStep('4', 'firm', 'firm'), 4)
assert.equal(signupStartStep('99', 'basic_state', 'basic'), 5)
assert.equal(signupStartStep('-2', null, null), 1)
assert.equal(signupStartStep('abc', null, null), 1)

const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(signup.includes("signupPlanParam(searchParams.get('plan'))"))
assert.ok(!/searchParams\.get\('plan'\) as/.test(signup), 'no unchecked cast of the URL value')
const pricing = readFileSync(new URL('../config/pricing.ts', import.meta.url), 'utf8')
assert.ok(pricing.includes('PRICING[plan]?.[cycle]'), 'price lookups are guarded')
console.log('PASS plan param')

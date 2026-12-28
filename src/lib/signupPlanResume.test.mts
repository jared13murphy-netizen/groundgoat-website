// Run: node src/lib/signupPlanResume.test.mts
// A reload at the plan step, after the code was verified, comes back to the
// plan step (12/28).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { saveResume, loadResume, verificationLapsed, RESUME_KEY, RESUME_MAX_AGE_MS } from './signupResume.ts'

const m = new Map<string, string>()
const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) },
  removeItem: (k: string) => { m.delete(k) } }
const verified = { token: 'vt-1', lastName: 'Test', phone: '5155550100', homeState: 'Iowa', homeCounty: 'Polk',
  cycle: 'annual' as const, trialEligible: false }
const base = { email: 'vera@ggtest.example', resumeToken: 'rt-1', firstName: 'Vera', plan: 'premium_state' }

// everything the plan step needs comes back
saveResume({ ...base, verified }, 1000, s)
assert.deepEqual(loadResume(2000, s), { ...base, verified, savedAt: 1000 })
// same expiry as the code step
assert.equal(loadResume(1000 + RESUME_MAX_AGE_MS + 1, s), null)
assert.equal(m.has(RESUME_KEY), false)
// not verified yet, or a damaged record: the code box, as before
saveResume(base, 1000, s)
assert.equal(loadResume(2000, s)!.verified, null)
m.set(RESUME_KEY, JSON.stringify({ ...base, savedAt: 1000, verified: { token: 5 } }))
assert.equal(loadResume(2000, s)!.verified, null)
m.set(RESUME_KEY, JSON.stringify({ ...base, savedAt: 1000, verified: { token: 't', phone: 5, cycle: 'x', trialEligible: 'no' } }))
assert.deepEqual(loadResume(2000, s)!.verified,
  { token: 't', lastName: '', phone: '', homeState: '', homeCounty: '', cycle: 'monthly', trialEligible: null })

// the server's two "verification has run out" answers to a page with no password
const missing = { detail: [{ type: 'missing', loc: ['body', 'password'], msg: 'Field required' }] }
assert.equal(verificationLapsed(422, missing, false), true)
assert.equal(verificationLapsed(400, { detail: 'Please enter a password (at least 8 characters).' }, false), true)
assert.equal(verificationLapsed(422, missing, true), false)
assert.equal(verificationLapsed(400, { detail: 'Email already registered' }, false), false)
assert.equal(verificationLapsed(500, missing, false), false)
assert.equal(verificationLapsed(422, {}, false), false)

// the sign-up page wiring
const p = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
const part = (from: string, to: string) => {
  const a = p.indexOf(from), b = p.indexOf(to, a)
  assert.ok(a >= 0 && b > a, `${from} ... ${to}`)
  return p.slice(a, b)
}
const saved = part('saveResume({\n', '\n    })')
assert.ok(saved.includes('token: verificationToken') && !/password/i.test(saved), 'kept at the plan step, never the password')
const restore = part('const r = loadResume()', '}, [])')
assert.ok(restore.includes('setVerificationToken(v.token)') && restore.includes('setStep(2)'))
const verify = part('const verifyCode = async', "endsWith('@groundgoat.com')")
assert.ok(!verify.includes('clearResume()'), 'verifying no longer forgets the sign-up')
const register = part('const handleRegistration = async', 'return (\n')
assert.ok(register.indexOf('clearResume()\n        setVerificationToken(null)') > 0, 'forgotten once the account exists')
assert.equal(p.split('await backToCodeStep(); return').length - 1, 2, 'register and firm checkout both fall back')

console.log('signupPlanResume tests passed')

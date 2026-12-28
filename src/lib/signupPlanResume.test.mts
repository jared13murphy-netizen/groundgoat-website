// Run: node src/lib/signupPlanResume.test.mts
// A reload at the plan step, after the code was verified, comes back to the
// plan step (12/28).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  saveResume, loadResume, clearResume, verificationLapsed, followChoice, urlCycle,
  RESUME_KEY, RESUME_MAX_AGE_MS, VERIFIED_KEY, VERIFIED_MAX_AGE_MS,
} from './signupResume.ts'

const mem = () => {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) },
    removeItem: (k: string) => { m.delete(k) } }
}
const s = mem(), tab = mem()
/** Nothing of a sign-up left ('null' = this tab has none). */
const empty = (all: ReturnType<typeof mem>, t: ReturnType<typeof mem>) =>
  all.m.size === 0 && [...t.m].every(([k, v]) => k === RESUME_KEY && v === 'null')
const verified = { token: 'vt-1', lastName: 'Test', phone: '5155550100', homeState: 'Iowa', homeCounty: 'Polk', trialEligible: false }
const base = { email: 'vera@ggtest.example', resumeToken: 'rt-1', firstName: 'Vera', plan: 'premium_state', cycle: 'annual' as const }

// everything the plan step needs comes back; the verified half stays in this tab
saveResume(base, 1000, s, tab)
assert.equal(loadResume(1500, s, tab)!.verified, null)
saveResume({ ...base, verified }, 5000, s, tab)
assert.deepEqual(loadResume(6000, s, tab), { ...base, verified, savedAt: 1000 })
assert.ok(!/vt-1|5155550100|Polk/.test(s.m.get(RESUME_KEY)!))
assert.equal(loadResume(6000, s, mem())!.verified, null)
// saving again renews neither time: one hour from the verification, one day from the first code
saveResume({ ...base, verified }, 5000 + VERIFIED_MAX_AGE_MS - 1, s, tab)
assert.ok(loadResume(5000 + VERIFIED_MAX_AGE_MS - 1, s, tab)!.verified)
assert.equal(loadResume(5000 + VERIFIED_MAX_AGE_MS, s, tab)!.verified, null)
assert.equal(tab.m.has(VERIFIED_KEY), false)
saveResume({ ...base, verified }, 1000 + RESUME_MAX_AGE_MS, s, tab)
assert.equal(loadResume(1000 + RESUME_MAX_AGE_MS + 1, s, tab), null)
assert.ok(empty(s, tab))
// a new code (new resume token) starts again, and never picks up another sign-up's verified half
saveResume({ ...base, verified }, 1000, s, tab)
tab.m.set(RESUME_KEY, JSON.stringify({ ...base, resumeToken: 'rt-2', savedAt: 9000 }))
assert.equal(loadResume(9000, s, tab)!.verified, null)
// a damaged verified half: the code box
tab.m.set(VERIFIED_KEY, '{oops')
assert.equal(loadResume(9000, s, tab)!.verified, null)
// clearing clears both
saveResume({ ...base, verified }, 1000, s, tab)
clearResume(s, tab)
assert.ok(empty(s, tab))

// two tabs: a reload reads only the tab's own sign-up, whichever was saved last
{
  const all = mem(), a = mem(), b = mem()
  const bob = { ...base, email: 'bob@ggtest.example', resumeToken: 'rt-b', firstName: 'Bob' }
  assert.equal(loadResume(1000, all, b), null)              // b: opened, nothing started
  saveResume({ ...base, verified }, 1000, all, a)
  assert.equal(loadResume(2000, all, b), null)              // b reloads: not a's
  saveResume(bob, 3000, all, b)
  assert.deepEqual(loadResume(4000, all, a)!.email, base.email)
  assert.ok(loadResume(4000, all, a)!.verified)
  assert.equal(loadResume(4000, all, b)!.email, bob.email)
  clearResume(all, b)                                       // b starts over; a is untouched
  saveResume({ ...base, verified }, 5000, all, a)
  assert.equal(loadResume(6000, all, b), null)
  assert.equal(loadResume(6000, all, a)!.savedAt, 1000)
  // a tab opened later (the first was closed) still comes back to the code box
  const c = mem()
  assert.equal(loadResume(6000, all, c)!.email, base.email)
  assert.equal(loadResume(6000, all, c)!.verified, null)
}

// the address follows a change made on the page, only where it names a plan / cycle
assert.equal(followChoice('https://x.test/signup?ref=A&plan=basic_state&cycle=monthly', 'firm', 'annual'),
  'https://x.test/signup?ref=A&plan=firm&cycle=annual')
assert.equal(followChoice('https://x.test/signup?ref=A', 'firm', 'annual'), null)
assert.equal(followChoice('https://x.test/signup?plan=firm', 'firm', 'annual'), null)
assert.equal(urlCycle('annual'), 'annual')
assert.equal(urlCycle('weekly'), null)

// the server's two "verification has run out" answers to a page with no password
const missing = { detail: [{ type: 'missing', loc: ['body', 'password'], msg: 'Field required' }] }
assert.equal(verificationLapsed(422, missing, false), true)
assert.equal(verificationLapsed(400, { detail: 'Please enter a password (at least 8 characters).' }, false), true)
assert.equal(verificationLapsed(422, missing, true), false)
assert.equal(verificationLapsed(400, { detail: 'Email already registered' }, false), false)
assert.equal(verificationLapsed(500, missing, false), false)
assert.equal(verificationLapsed(422, {}, false), false)

// Sign Out forgets it too (a shared computer)
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
assert.match(src('components/Navigation.tsx'), /const handleSignOut = \(\) => \{\n\s*clearResume\(\)/)
assert.equal(src('components/Navigation.tsx').split('handleSignOut').length - 1, 3, 'both Sign Out buttons')
assert.match(src('components/portal/PortalNavBar.tsx'), /const handleSignOut = \(\) => \{\n\s*clearResume\(\)/)
assert.match(src('app/account/page.tsx'), /const handleLogout = \(\) => \{\n\s*clearResume\(\)/)
// nothing says "failed" after our server did it: no bare storage call on these pages
for (const p of ['app/signin/page.tsx', 'app/reset-password/page.tsx', 'app/account/page.tsx', 'app/account/profile/page.tsx']) {
  assert.ok(!/localStorage\.\w+Item\(/.test(src(p)), p)
}

console.log('signupPlanResume tests passed')

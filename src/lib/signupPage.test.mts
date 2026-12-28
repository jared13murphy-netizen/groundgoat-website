// Run: node src/lib/signupPage.test.mts
// The real sign-up, sign-in and password pages, pressed in node (12/28):
// lib/pageHarness compiles the page and stands in for the browser.
import assert from 'node:assert/strict'
import { openPage, newBrowser, type Browser, type Server } from './pageHarness.mts'
import { SIGNIN_NOT_KEPT, EMAIL_HAS_ACCOUNT } from './signinRoute.ts'

const SITE = 'https://www.example.test'
const HOUR = 60 * 60 * 1000
const firm = { perUser: false, annualBase: 799.99, annualPerAdditionalUser: 100, includedUsers: 3, maxUsers: 10, trialDays: 30 }
const stubs = { '@/hooks/usePlanSwitch': { usePlanSwitch: () => sw } }
const sw = { nationwide: true, firm, planLabels: {}, ready: true, known: true, reload: async () => true }

// Our server, as far as sign-up asks it (main.py: send-code, verify-code, register, firm-checkout).
function makeServer() {
  const st = { token: 'vt-1', live: true, hasAccount: false, codes: 0 }
  const missing = { status: 422, body: { detail: [{ type: 'missing', loc: ['body', 'password'], msg: 'Field required' }] } }
  const server: Server = (path, b) => {
    if (path === '/api/auth/send-code') { st.codes++; return { body: { resume_token: 'rt-1' } } }
    if (path === '/api/auth/resend-code') { st.codes++; return { body: {} } }
    if (path === '/api/auth/signup-status') return { body: { status: 'waiting' } }
    if (path === '/api/auth/verify-code') return { body: { verification_token: st.token, first_name: 'Vera', last_name: 'Test',
      phone: '5155550142', home_state: 'IA', home_county: 'Polk', trial_eligible: true } }
    if (path === '/api/auth/register') {
      if (!b.password && !(st.live && b.verification_token === st.token)) return missing
      if (st.hasAccount) return { status: 400, body: { detail: 'Email already registered' } }
      return { body: { access_token: 'at', refresh_token: 'rf' } }
    }
    if (path === '/api/auth/me') return { body: { email: 'vera@ggtest.example', home_state: 'IA', account_type: 'individual' } }
    if (path === '/api/subscriptions/checkout' || path === '/api/auth/firm-checkout') return { body: { checkout_url: 'https://pay.example.test/' } }
    if (path === '/api/auth/login') return { body: { access_token: 'at', refresh_token: 'rf' } }
    if (path === '/api/auth/reset-password') return { body: { access_token: 'at', refresh_token: 'rf' } }
    return { body: {} }
  }
  return { st, server }
}
const signup = (b: Browser, server: Server, query = '') => openPage('app/signup/page.tsx', `${SITE}/signup${query}`, b, server, stubs)
type Page = Awaited<ReturnType<typeof signup>>
const body = (p: Page, path: string) => p.calls.filter(c => c.path === path).at(-1)?.body
const START = 'Start My 30 Days Free'
const atPlanStep = (p: Page) => p.text().includes('Choose your subscription plan')
const atCodeStep = (p: Page) => p.text().includes('Check Your Email') && p.text().includes('vera@ggtest.example')
const atEmptyForm = (p: Page) => p.has('Send Verification Code')
  && p.all().filter(e => e.t === 'input' && e.p.id?.startsWith('signup-')).every(e => !e.p.value)

async function toPlanStep(b: Browser, server: Server, query = '') {
  const p = await signup(b, server, query)
  for (const [k, v] of Object.entries({ firstName: 'Vera', lastName: 'Test', phone: '(515) 555-0142', email: 'vera@ggtest.example',
    password: 'secret-pw-1', confirmPassword: 'secret-pw-1' })) await p.type(k, v)
  await p.tick()
  await p.press('Select...'); await p.press('Iowa')
  await p.press('Select...'); await p.press('Polk')
  await p.press('Send Verification Code')
  assert.ok(atCodeStep(p), p.text())
  await p.type('signup-code', '123456')
  assert.ok(atPlanStep(p), p.text())
  return p
}
const saved = (b: Browser) => JSON.stringify([...b.local.m, ...b.tab.m])

// ---- verify, reload: the plan step again, and everything goes to register ----
{
  const b = newBrowser(); const { server } = makeServer()
  const p = await toPlanStep(b, server, '?ref=ABC')
  await p.press('Annual'); await p.press('Premium')
  assert.ok(!saved(b).includes('secret-pw-1'), 'never the password')
  assert.ok(![...b.local.m.values()].some(v => /vt-1|Test|555-0142|Polk/.test(v)), 'token, name, phone and home stay in this tab only')
  p.close()
  const r = await signup(b, server)
  assert.ok(atPlanStep(r) && r.has(START), r.text())
  await r.press(START)
  const { first_name, last_name, phone, email, home_state, home_county, referral_code, verification_token, password } = body(r, '/api/auth/register')
  assert.deepEqual({ first_name, last_name, phone, email, home_state, home_county, referral_code, verification_token, password },
    { first_name: 'Vera', last_name: 'Test', phone: '(515) 555-0142', email: 'vera@ggtest.example', home_state: 'IA',
      home_county: 'Polk', referral_code: 'ABC', verification_token: 'vt-1', password: undefined })
  const co = body(r, '/api/subscriptions/checkout')
  assert.deepEqual([co.subscription_type, co.billing_cycle], ['premium_state', 'annual'])
  assert.equal(r.left, 'https://pay.example.test/')
  r.close()
  assert.ok(!/vera@ggtest\.example","resumeToken|vt-1/.test(saved(b)), 'forgotten once the account exists')
  const again = await signup(b, server)
  assert.ok(!atPlanStep(again) && !atCodeStep(again))
  again.close()
}

// ---- a plan just clicked wins over the saved one; a change on the page survives a reload ----
{
  const b = newBrowser(); const { server } = makeServer()
  ;(await toPlanStep(b, server, '?plan=basic_state&cycle=monthly')).close()
  const p = await signup(b, server, '?plan=premium_state&cycle=annual')
  assert.ok(atPlanStep(p), p.text())
  await p.press('Monthly')
  assert.equal(p.url, `${SITE}/signup?plan=premium_state&cycle=monthly`, 'the address follows the choice')
  p.close()
  const r = await openPage('app/signup/page.tsx', p.url, b, server, stubs)
  await r.press(START)
  const co = body(r, '/api/subscriptions/checkout')
  assert.deepEqual([co.subscription_type, co.billing_cycle], ['premium_state', 'monthly'])
  r.close()
  const b2 = newBrowser()
  ;(await toPlanStep(b2, server, '?plan=basic_state&cycle=monthly')).close()
  const q = await signup(b2, server, '?plan=premium_state&cycle=annual')
  await q.press(START)
  const c2 = body(q, '/api/subscriptions/checkout')
  assert.deepEqual([c2.subscription_type, c2.billing_cycle], ['premium_state', 'annual'])
  q.close()
}

// ---- one hour, counted from the verification, however often it is reopened; one day in all ----
{
  const b = newBrowser(); const { server } = makeServer()
  ;(await toPlanStep(b, server)).close()
  b.now = 50 * 60 * 1000
  const p = await signup(b, server); assert.ok(atPlanStep(p)); await p.press('Annual'); p.close()
  b.now = HOUR + 1000
  const r = await signup(b, server); assert.ok(atCodeStep(r), r.text()); r.close()
  assert.ok(!saved(b).includes('vt-1') && !saved(b).includes('555-0142'))
  b.now = 24 * HOUR + 1000
  const s = await signup(b, server); assert.ok(atEmptyForm(s), s.text()); s.close()
}

// ---- another tab, or this one closed: the code box, not the plan step ----
{
  const b = newBrowser(); const { server } = makeServer()
  ;(await toPlanStep(b, server)).close()
  const p = await signup({ ...b, tab: newBrowser().tab }, server)
  assert.ok(atCodeStep(p)); p.close()
}

// ---- the server no longer honours the code: the code box with a fresh code, no error ----
{
  const b = newBrowser(); const { st, server } = makeServer()
  ;(await toPlanStep(b, server)).close()
  st.live = false
  const p = await signup(b, server)
  await p.press(START)
  assert.ok(atCodeStep(p), p.text())
  assert.equal(st.codes, 2)
  assert.ok(!/error|password|required/i.test(p.text()))
  p.close()
}

// ---- the email already has an account: said once, with a way on, and gone after a reload ----
{
  const b = newBrowser(); const { st, server } = makeServer()
  ;(await toPlanStep(b, server)).close()
  st.hasAccount = true
  const p = await signup(b, server)
  await p.press(START)
  assert.ok(p.text().includes(EMAIL_HAS_ACCOUNT), p.text())
  assert.equal(p.link('Sign In'), '/signin')
  await p.press(START)
  assert.ok(p.text().includes(EMAIL_HAS_ACCOUNT), 'the same answer when pressed again')
  p.close()
  const r = await signup(b, server); assert.ok(atEmptyForm(r), r.text()); r.close()
}

// ---- "Use a different email" on the plan step ----
{
  const b = newBrowser(); const { server } = makeServer()
  const p = await toPlanStep(b, server)
  await p.press('Use a different email')
  assert.ok(atEmptyForm(p), p.text())
  assert.ok(!/vera|vt-1/i.test(saved(b)))
  p.close()
  const r = await signup(b, server); assert.ok(atEmptyForm(r)); r.close()
}

// ---- firm: no account until it pays, so cancelling or Back returns to the plan step ----
for (const frozen of [false, true]) {
  const b = newBrowser(); const { server } = makeServer()
  const p = await toPlanStep(b, server, '?plan=firm')
  await p.press('Company Info')
  for (const [k, v] of Object.entries({ firmName: 'Test Farms', firmWebsite: 'testfarms.example.com', firmPhone: '(515) 555-0199',
    firmAddress: '1 Main St', firmCity: 'Ames', firmZip: '50010' })) await p.type(k, v)
  await p.type('firmState', 'IA')
  await p.press('Add Team Members')
  await p.press(START)
  assert.equal(p.left, 'https://pay.example.test/', p.text())
  // Back can show the page as it was left (the spinner), without loading it again
  if (frozen) {
    await p.tell('pageshow', { persisted: true })
    assert.ok(atPlanStep(p) && p.has('Company Info'), p.text())
  }
  p.close()
  for (const q of ['?plan=firm&cancelled=true', '?plan=firm']) {
    const r = await signup(b, server, q)
    assert.ok(atPlanStep(r) && r.has('Company Info'), r.text())
    r.close()
  }
}

// ---- signing in (or a new password) forgets it; a browser that keeps nothing is told so ----
for (const refuse of [false, true]) {
  const b = newBrowser(); const { server } = makeServer()
  ;(await toPlanStep(b, server)).close()
  const refused = () => { throw new Error('QuotaExceededError') }
  if (refuse) { b.local.setItem = refused; b.tab.setItem = refused }
  const p = await openPage('app/signin/page.tsx', `${SITE}/signin`, b, server, stubs)
  await p.type('email', 'vera@ggtest.example'); await p.type('password', 'secret-pw-1')
  await p.submit()
  assert.ok(!saved(b).includes('vt-1') && !saved(b).includes('rt-1'))
  if (refuse) {
    assert.ok(p.text().includes(SIGNIN_NOT_KEPT), p.text())
    assert.deepEqual(p.pushed, [])
  } else assert.equal(p.pushed.length, 1)
  p.close()
}
for (const refuse of [false, true]) {
  const b = newBrowser(); const { server } = makeServer()
  ;(await toPlanStep(b, server)).close()
  if (refuse) b.local.setItem = () => { throw new Error('QuotaExceededError') }
  const p = await openPage('app/reset-password/page.tsx', `${SITE}/reset-password?token=t`, b, server, stubs)
  for (const i of [0, 1]) await p.type(['reset-password-new-password', 'reset-password-confirm-password'][i], 'secret-pw-2')
  await p.submit()
  assert.ok(!saved(b).includes('vt-1') && !saved(b).includes('rt-1'))
  if (refuse) assert.ok(p.text().includes('Your password has been successfully reset.'), p.text())
  else assert.deepEqual(p.pushed, ['/access'])
  p.close()
}

console.log('signupPage tests passed')

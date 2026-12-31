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
    if (path === '/api/promo-codes/validate') return { body: { valid: true, description: '10% off' } }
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

async function toPlanStep(b: Browser, server: Server, query = '', email?: string) {
  const p = await signup(b, server, query)
  return fillToPlanStep(p, email)
}
async function fillForm(p: Page, email: string, sent = true) {
  for (const [k, v] of Object.entries({ firstName: 'Vera', lastName: 'Test', phone: '(515) 555-0142', email,
    password: 'secret-pw-1', confirmPassword: 'secret-pw-1' })) await p.type(k, v)
  await p.tick()
  await p.press('Select...'); await p.press('Iowa')
  await p.press('Select...'); await p.press('Polk')
  await p.press('Send Verification Code')
  if (sent) assert.ok(p.text().includes('Check Your Email') && p.text().includes(email), p.text())
}
async function fillToPlanStep(p: Page, email = 'vera@ggtest.example') {
  await fillForm(p, email)
  await p.type('signup-code', '123456')
  assert.ok(atPlanStep(p), p.text())
  return p
}
async function fillFirm(p: Page) {
  for (const [k, v] of Object.entries({ firmName: 'Test Farms', firmWebsite: 'testfarms.example.com', firmPhone: '(515) 555-0199',
    firmAddress: '1 Main St', firmCity: 'Ames', firmZip: '50010' })) await p.type(k, v)
  await p.type('firmState', 'IA')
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

// ---- back from a reload, "Resend" on a sign-up the server no longer has: the form again, email kept (12/30) ----
{
  const b = newBrowser(); const { server } = makeServer()
  const p = await signup(b, server); await fillForm(p, 'vera@ggtest.example'); p.close()
  b.now = 61000 // past the 60 s wait, which a reload keeps
  const r = await signup(b, (path, x) => path === '/api/auth/resend-code'
    ? { status: 400, body: { detail: 'This sign-up ended before it was finished. No account was made.', code: 'signup_ended' } } : server(path, x))
  assert.ok(atCodeStep(r), r.text())
  await r.press('Resend code')
  assert.ok(r.has('Send Verification Code') && r.text().includes('Your email is still here.'), r.text())
  assert.ok(r.all().some(e => e.t === 'input' && e.p.value === 'vera@ggtest.example'))
  assert.ok(!/start(ing)? again|try again/i.test(r.text()))
  r.close()
}

// ---- the page itself hears that the sign-up ended: the form at once, nothing to press, everything typed kept (12/30) ----
for (const reload of [false, true]) {
  const b = newBrowser(); const { server } = makeServer(); let ended = false
  const srv: Server = (path, x) => path === '/api/auth/signup-status' && ended ? { body: { status: 'ended' } } : server(path, x)
  let p = await signup(b, srv); await fillForm(p, 'vera@ggtest.example')
  ended = true
  if (reload) { p.close(); p = await signup(b, srv) } else await p.tell('focus', {})
  assert.ok(p.has('Send Verification Code') && p.text().includes('Your email is still here.'), p.text())
  assert.ok(!p.has('New sign-up'))
  const typed = p.all().filter(e => e.t === 'input').map(e => e.p.value)
  assert.ok(typed.includes('vera@ggtest.example') && (reload || typed.includes('secret-pw-1')))
  assert.equal(p.calls.filter(c => c.path === '/api/auth/send-code').length, reload ? 0 : 1, 'no code is sent by itself: two open tabs would never stop')
  p.close()
}

// ---- too fast: said so, not "Invalid verification code", also from a server without the words ----
for (const body of [{ detail: 'Too many tries. This opens again within a minute.' }, { error: 'Rate limit exceeded: 10 per 1 minute' }]) {
  const b = newBrowser(); const { server } = makeServer()
  const p = await signup(b, (path, x) => path === '/api/auth/verify-code' ? { status: 429, body } : server(path, x))
  await fillForm(p, 'vera@ggtest.example'); await p.type('signup-code', '123456')
  assert.ok(p.text().includes('Too many tries. This opens again within a minute.') && !p.text().includes('Invalid'), p.text())
  p.close()
}

// ---- the email's verify link, opened again after it worked ----
for (const [body, title, to] of [
  [{ detail: 'This link was already used. Your email is verified and you can sign in.', code: 'already_used' }, 'Link Already Used', true],
  [{ detail: 'Invalid or expired verification link' }, 'Link Not Valid', false]] as const) {
  const p = await openPage('app/verify/page.tsx', `${SITE}/verify?token=t`, newBrowser(), () => ({ status: 400, body }), stubs)
  assert.ok(p.text().includes(title) && p.text().includes(body.detail), p.text())
  assert.equal(p.has('Sign In'), to)
  if (to) assert.equal(p.link('Sign In'), '/signin')
  p.close()
}

// ---- our server gone for 20 s and more (no answer, or 503): sign-in, Continue, the code and the
// reset email wait with the calm line, then finish by themselves; nobody presses twice (12/30) ----
{
  const real = globalThis.setTimeout
  // Every wait ends at once, so the outage is counted in requests: 24 lost ones = 6 rounds of 4 (about a minute).
  ;(globalThis as any).setTimeout = (f: any, ms: number, ...a: any[]) => real(f, ms >= 1000 && ms < 12000 || ms === 15000 ? 1 : ms, ...a)
  try {
    for (const how of ['lost', 503] as const) {
      const outage = (path: string, server: Server) => {
        const o = { down: false, sends: 0 }
        const srv: Server = (p, x) => {
          if (p !== path) return server(p, x)
          o.sends++
          if (o.down) { if (how === 'lost') throw new TypeError('Failed to fetch'); return { status: how } }
          return server(p, x)
        }
        return { o, srv }
      }
      const until = async (p: Page, done: () => boolean) => {
        for (let i = 0; i < 200 && !done(); i++) {
          assert.ok(!/couldn't reach|went wrong|did not go through|was not|did not send/i.test(p.text()), p.text())
          await p.tell('nothing', {})
        }
        assert.ok(done(), p.text())
      }
      for (const [path, open, press, done] of [
        ['/api/auth/login', '/signin', async (p: Page) => { await p.type('email', 'vera@ggtest.example'); await p.type('password', 'secret-pw-1'); await p.submit() }, (p: Page) => p.pushed.length === 1],
        ['/api/auth/forgot-password', '/signin', async (p: Page) => { await p.press('Forgot password?'); await p.type('email', 'vera@ggtest.example'); await p.submit() }, (p: Page) => p.text().includes('Check Your Email')],
        ['/api/auth/send-code', '/signup', async (p: Page) => { await fillForm(p, 'vera@ggtest.example', false) }, atCodeStep],
        ['/api/auth/verify-code', '/signup', async (p: Page) => { await fillForm(p, 'vera@ggtest.example'); await p.type('signup-code', '123456') }, atPlanStep],
      ] as const) {
        const { server } = makeServer(); const { o, srv } = outage(path, server)
        const p = await openPage(`app${open}/page.tsx`, SITE + open, newBrowser(), srv, stubs)
        o.down = true
        await press(p)
        await until(p, () => o.sends >= 24)
        assert.ok(p.text().includes('This will finish on its own.'), p.text())
        o.down = false
        await until(p, () => done(p))
        const n = o.sends
        await p.tell('nothing', {})
        assert.equal(o.sends, n, `${path}: asked until it answered, then never again`)
        p.close()
      }
    }
  } finally { globalThis.setTimeout = real }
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

// ---- two tabs: reloading one never shows the other's sign-up ----
{
  const b = newBrowser(); const { server } = makeServer()
  const other = { ...b, tab: newBrowser().tab }
  ;(await signup(other, server)).close()                    // open, nothing typed yet
  ;(await toPlanStep(b, server)).close()
  const p = await signup(other, server); assert.ok(atEmptyForm(p), p.text()); p.close()
  ;(await toPlanStep(other, server, '', 'bob@ggtest.example')).close()
  const r = await signup(b, server)
  assert.ok(r.text().includes('Signing up as vera@ggtest.example'), r.text()); r.close()
  const q = await signup(other, server)
  assert.ok(q.text().includes('Signing up as bob@ggtest.example'), q.text()); q.close()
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

// ---- whose sign-up it is, and starting over leaves nothing of the first person or firm ----
{
  const b = newBrowser(); const { server } = makeServer()
  ;(await toPlanStep(b, server, '?ref=ABC')).close()
  const p = await signup(b, server)
  assert.ok(p.text().includes('Signing up as vera@ggtest.example'), p.text())
  await p.type('Enter promo code (optional)', 'VERA10'); await p.press('Apply')
  await p.press('Annual'); await p.press('Management Firm')
  await p.press('Company Info')
  await fillFirm(p)
  await p.press('Add Team Members')
  await p.press('Add Team Member')
  for (const [k, v] of Object.entries({ firstName: 'Mate', lastName: 'One', email: 'mate@ggtest.example', 'signup-cell-phone': '(515) 555-0111' })) await p.type(k, v)
  await p.press('Add Member')
  await p.press('+')
  await p.press('Back'); await p.press('Back')
  await p.press('Use a different email')
  assert.ok(atEmptyForm(p), p.text())
  assert.ok(!/vera|mate|Test Farms/i.test(saved(b)), saved(b))
  await fillToPlanStep(p, 'bob@ggtest.example')
  assert.ok(p.text().includes('Signing up as bob@ggtest.example') && p.has(START), 'the plan choice starts again too')
  assert.equal(p.all().find(e => e.p.placeholder === 'Enter promo code (optional)')!.p.value, '')
  await p.press('Management Firm'); await p.press('Company Info')
  for (const k of ['firmName', 'firmWebsite', 'firmPhone', 'firmAddress', 'firmCity', 'firmState', 'firmZip'])
    assert.equal(p.all().find(e => e.p.name === k)!.p.value, '', k)
  await fillFirm(p)
  await p.press('Add Team Members')
  assert.ok(!p.text().includes('mate@'), p.text())
  await p.press(START)
  const f = body(p, '/api/auth/firm-checkout')
  assert.deepEqual([f.admin_email, f.team_members, f.additional_seats, f.promo_code, f.referral_code],
    ['bob@ggtest.example', [], 0, null, 'ABC'])   // no sign-up has used the referral yet
  p.close()
}
// states picked by the first person (plans sold by state)
{
  sw.nationwide = false
  const b = newBrowser(); const { server } = makeServer()
  const p = await toPlanStep(b, server)
  await p.press('Select States')
  await p.press('Add a state...'); await p.press('Nebraska')
  assert.ok(p.text().includes('Nebraska'))
  await p.press('Back')
  await p.press('Use a different email')
  await fillToPlanStep(p, 'bob@ggtest.example')
  await p.press('Select States')
  assert.ok(!p.text().includes('Nebraska'), p.text())
  p.close()
  sw.nationwide = true
}
// the account was made but its payment page did not open: that session goes too
{
  const b = newBrowser(); const { server } = makeServer()
  const p = await toPlanStep(b, (path, x) => path === '/api/subscriptions/checkout' ? { status: 500 } : server(path, x))
  await p.press(START)
  assert.ok(b.local.m.has('auth_token'))
  await p.press('Use a different email')
  assert.deepEqual(['auth_token', 'refresh_token', 'user'].filter(k => b.local.m.has(k)), [])
  p.close()
  // someone signed in from another tab since then: never signed out
  const o = newBrowser()
  const q = await toPlanStep(o, (path, x) => path === '/api/subscriptions/checkout' ? { status: 500 } : server(path, x))
  await q.press(START)
  o.local.setItem('auth_token', 'other-tab')
  await q.press('Use a different email')
  assert.ok(atEmptyForm(q) && o.local.m.get('auth_token') === 'other-tab' && o.local.m.has('refresh_token'))
  q.close()
}

// ---- a finished sign-up forgets who referred it, every way it can finish ----
{
  const REF = 'groundgoat_referral_code'
  // paid by card: gone with the account, also from the address (Back, reload)
  const b = newBrowser(); const { server } = makeServer()
  const p = await toPlanStep(b, server, '?ref=ABC&plan=basic_state')
  await p.press(START)
  assert.equal(body(p, '/api/auth/register').referral_code, 'ABC')
  assert.equal(p.url, `${SITE}/signup?plan=basic_state`)
  p.close()
  ;(await openPage('app/signup/page.tsx', p.url, b, server, stubs)).close()
  assert.ok(!b.local.m.has(REF))

  // Ground Goat staff: registered at the code box
  const g = newBrowser()
  const s = await signup(g, server, '?ref=ABC')
  await fillForm(s, 'staff@groundgoat.com')
  assert.equal(g.local.m.get(REF), 'ABC', 'kept until the account is made')
  await s.type('signup-code', '123456')
  assert.equal(body(s, '/api/auth/register').referral_code, 'ABC')
  assert.ok(!g.local.m.has(REF) && !s.url.includes('ref='))
  s.close()

  // the email's link, tapped in another browser: this page hears of it
  const e = newBrowser(); let tapped = false
  const linked: Server = (path, x) => path === '/api/auth/signup-status' && tapped
    ? { body: { status: 'verified', access_token: 'at', refresh_token: 'rf' } } : server(path, x)
  const w = await signup(e, linked, '?ref=ABC')
  await fillForm(w, 'vera@ggtest.example')
  assert.equal(body(w, '/api/auth/send-code').referral_code, 'ABC')
  w.close(); tapped = true
  const w2 = await signup(e, linked)
  assert.ok(atPlanStep(w2), w2.text()); w2.close()
  assert.ok(!e.local.m.has(REF))

  // the sign-up ended and an older session is here: nothing was made, the referral stays
  const n = newBrowser()
  const n1 = await signup(n, server, '?ref=ABC'); await fillForm(n1, 'vera@ggtest.example'); n1.close()
  n.local.setItem('auth_token', 'older')
  const n2 = await signup(n, (path, x) => path === '/api/auth/signup-status' ? { body: { status: 'ended' } } : server(path, x), '?ref=ABC')
  assert.ok(atPlanStep(n2), n2.text())
  assert.ok(n.local.m.get(REF) === 'ABC' && n2.url.includes('ref=ABC'))
  n2.close()

  // the email's link in this browser; a plain sign-in link is no sign-up; back from a firm's payment
  for (const [made, to, kept] of [[true, '/signup?step=2', false], [false, '/account', true], [false, '/access?welcome=true&firm=true', false]] as const) {
    const m = newBrowser(); m.local.setItem(REF, 'ABC')
    const l = await openPage('app/auth/magic-link/page.tsx', `${SITE}/auth/magic-link?token=t-${to}&redirect=${encodeURIComponent(to)}`, m,
      (path, x) => path === '/api/auth/exchange-magic-link' ? { body: { access_token: 'at', new_account: made } } : server(path, x), stubs)
    assert.deepEqual([l.pushed, m.local.m.has(REF)], [[to], kept])
    l.close()
  }

  // a firm: kept while its payment can still be cancelled and sent again
  const f = newBrowser()
  const q = await toPlanStep(f, server, '?plan=firm&ref=ABC')
  await q.press('Company Info'); await fillFirm(q); await q.press('Add Team Members'); await q.press(START)
  assert.equal(body(q, '/api/auth/firm-checkout').referral_code, 'ABC')
  assert.ok(f.local.m.get(REF) === 'ABC' && !q.url.includes('ref='))
  q.close()
  // storage refused: the address is the only copy, so it keeps the code
  const x = newBrowser(); x.local.setItem(REF, 'OLD'); x.local.setItem = () => { throw new Error('QuotaExceededError') }
  const y = await toPlanStep(x, server, '?plan=firm&ref=ABC')
  await y.press('Company Info'); await fillFirm(y); await y.press('Add Team Members'); await y.press(START)
  assert.equal(body(y, '/api/auth/firm-checkout').referral_code, 'ABC')
  assert.ok(y.left && y.url.includes('ref=ABC'), y.url)
  y.close()
}

// ---- firm: no account until it pays, so cancelling or Back returns to the plan step ----
for (const frozen of [false, true]) {
  const b = newBrowser(); const { server } = makeServer()
  const p = await toPlanStep(b, server, '?plan=firm')
  await p.press('Company Info')
  await fillFirm(p)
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

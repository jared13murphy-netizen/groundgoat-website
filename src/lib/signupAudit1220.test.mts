// Run: node src/lib/signupAudit1220.test.mts
// Sign-up / subscribe faults from the 12/20 funnel audit (website W2-W6, B4).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { funnelRequest, FUNNEL_EVENTS } from './funnelEvent.ts'
import { appPlatform, appReturnUrl } from './appOrigin.ts'
import { planPolls, confirmPlan, appReturnView, checkoutFinished, FINISHED_POLLS } from './checkoutReturn.ts'
import { signinErrorText, signinLanding, planStepBack, SIGNIN_STILL_LOADING } from './signinRoute.ts'
import { magicLinkProblem } from './magicLinkProblem.ts'
import { safeRedirect } from './safeRedirect.ts'
import { hasNoPlan } from './upgradeLanding.ts'

const page = (p: string) => readFileSync(new URL(`../app/${p}`, import.meta.url), 'utf8')
const API = 'https://api.example'

// ---- W6 funnel events ------------------------------------------------------
{
  const signedIn = funnelRequest(API, 'subscribe_tapped', { token: 'jwt', detail: 'basic_state monthly' })!
  assert.equal(signedIn.url, `${API}/api/signup-events`)
  assert.equal(signedIn.init.headers.Authorization, 'Bearer jwt')
  assert.deepEqual(JSON.parse(signedIn.init.body), { event: 'subscribe_tapped', platform: 'web', detail: 'basic_state monthly' })
  assert.equal(signedIn.init.keepalive, true)   // survives the page leaving for Stripe

  // No account yet: the not-signed-in endpoint, email only with its verification token.
  const anon = funnelRequest(API, 'plan_screen_viewed', { token: null, email: ' New@Example.com ', verificationToken: 'vt' })!
  assert.equal(anon.url, `${API}/api/signup-events/anon`)
  assert.equal(anon.init.headers.Authorization, undefined)
  assert.deepEqual(JSON.parse(anon.init.body), { event: 'plan_screen_viewed', platform: 'web', email: 'new@example.com', verification_token: 'vt' })
  const anonNoTok = JSON.parse(funnelRequest(API, 'plan_screen_viewed', { token: null, email: 'a@b.com' })!.init.body)
  assert.equal(anonNoTok.email, undefined)
  // Signed-in-only events are never sent without a session; unknown names never.
  assert.equal(funnelRequest(API, 'stripe_redirect_started', { token: null }), null)
  assert.equal(funnelRequest(API, 'magic_link_used', { token: 'jwt' }), null)
  assert.equal(JSON.parse(funnelRequest(API, 'subscribe_tapped', { token: 'j', detail: 'x'.repeat(900) })!.init.body).detail.length, 300)
  assert.deepEqual([...FUNNEL_EVENTS].sort(), ['code_entered_wrong', 'code_resend_tapped', 'code_screen_left',
    'code_screen_resumed', 'code_screen_shown', 'demo_link_clicked', 'plan_screen_viewed', 'plans_load_failed', 'signin_sent_to_plan_step',
    'stripe_redirect_started', 'subscribe_tapped'])   // demo_link + code_* added 12/21
  const signup = page('signup/page.tsx')
  for (const ev of ['plan_screen_viewed', 'plans_load_failed', 'subscribe_tapped', 'stripe_redirect_started']) {
    assert.ok(signup.includes(`'${ev}'`), `signup sends ${ev}`)
  }
  assert.ok(page('signin/page.tsx').includes("'signin_sent_to_plan_step'"))
  // fire-and-forget: never awaited
  for (const p of ['signup/page.tsx', 'signin/page.tsx', 'upgrade/page.tsx', 'account/subscription/page.tsx']) {
    assert.ok(!/await funnelEvent\(/.test(page(p)), `${p} never waits on the funnel log`)
  }
}

// ---- B4 back to the app ------------------------------------------------------
{
  assert.equal(appPlatform('android'), 'android')
  assert.equal(appPlatform('web'), null)
  assert.equal(appPlatform(null), null)
  // the Android fallback stays on the site the page is on (sandbox = sandbox)
  const a = appReturnUrl('android', 'https://sandbox.groundgoat.com')
  assert.ok(a.startsWith('intent://go?open=subscribed#Intent;scheme=landresult;package=com.groundgoat.app;'))
  assert.ok(a.includes('S.browser_fallback_url=https%3A%2F%2Fsandbox.groundgoat.com%2Faccount;end'))
  assert.ok(appReturnUrl('android', 'https://www.groundgoat.com/').includes('https%3A%2F%2Fwww.groundgoat.com%2Faccount;end'))
  assert.ok(!readFileSync(new URL('./appOrigin.ts', import.meta.url), 'utf8').includes('https://www.groundgoat.com'),
    'no live-site address hard-coded')
  assert.equal(appReturnUrl('ios'), 'com.landresult.landresult://go?open=subscribed')
  const acct = page('account/page.tsx')
  assert.ok(acct.includes("appPlatform(searchParams.get('app'))") && acct.includes('Return to the Ground Goat app'))
  assert.ok(acct.includes('You&apos;re all set'))
  assert.ok(page('auth/magic-link/page.tsx').includes('rememberAppOrigin(fromApp)'))
  for (const p of ['signup/page.tsx', 'upgrade/page.tsx', 'account/subscription/page.tsx']) {
    assert.ok(page(p).includes('app_origin: appOrigin()'), `${p} tells checkout the app opened the tab`)
  }
}

// ---- W5 sign-in ----------------------------------------------------------------
{
  assert.match(signinErrorText(null), /couldn't reach Ground Goat/)
  assert.equal(signinErrorText(401), 'Incorrect email or password')
  assert.match(signinErrorText(503), /our side/)
  assert.match(signinErrorText(429), /Too many tries/)
  const ind = { accountType: 'individual', allowedForExplore: false, redirect: '', tutorialsDest: null, plansKnown: true, noPlan: false }
  // a cancelled plan is NO plan (the old check counted any row)
  const cancelledOnly = { areas: [{ status: 'canceled' }] }
  assert.equal(hasNoPlan(cancelledOnly), true)
  assert.deepEqual(signinLanding({ ...ind, noPlan: true }), { go: '/signup?step=2', toPlanStep: true })
  assert.deepEqual(signinLanding({ ...ind, noPlan: true, redirect: '/upgrade?state=IA' }), { go: '/upgrade?state=IA' })
  assert.deepEqual(signinLanding({ ...ind, noPlan: true, redirect: '/account/areas' }), { go: '/signup?step=2', toPlanStep: true })
  assert.deepEqual(signinLanding(ind), { go: '/account' })
  assert.deepEqual(signinLanding({ ...ind, redirect: '/account/subscription?add=Iowa' }), { go: '/account/subscription?add=Iowa' })
  assert.deepEqual(signinLanding({ ...ind, redirect: '/access?listing=5' }), { go: '/account' })   // Basic: no website map
  assert.deepEqual(signinLanding({ ...ind, allowedForExplore: true, redirect: '/access?listing=5' }), { go: '/access?listing=5' })
  assert.deepEqual(signinLanding({ ...ind, accountType: 'firm_admin', redirect: '/account/team' }), { go: '/account/team' })
  assert.deepEqual(signinLanding({ ...ind, accountType: 'groundgoat_admin' }), { go: '/access' })
  assert.deepEqual(signinLanding({ ...ind, plansKnown: false }), { retry: true })
  assert.deepEqual(signinLanding({ ...ind, tutorialsDest: '/tutorials', noPlan: true }), { go: '/tutorials' })
  // never another site: the page only ever passes what safeRedirect allowed
  for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)']) {
    assert.equal(safeRedirect(bad, ''), '', bad)
  }
  const signin = page('signin/page.tsx')
  assert.ok(signin.includes("safeRedirect(searchParams.get('redirect'), '')"))
  assert.ok(signin.includes('hasNoPlan(subsData)'), 'plan check reuses lib/upgradeLanding')
  assert.ok(!signin.includes('subsData.areas.length > 0'), 'a cancelled row is not a plan')
  // An unread account is asked for again by the page itself; no button.
  assert.ok(signin.includes('SIGNIN_STILL_LOADING') && signin.includes('keepTrying(() => openAccount(accessToken)') && !signin.includes('signin-retry'))
  assert.ok(!/try again|did not load/i.test(SIGNIN_STILL_LOADING))
  assert.ok(signin.includes('signinErrorText(null)'), 'network failure is not "Incorrect email or password"')
}

// ---- W2 plan step Back -----------------------------------------------------------
{
  assert.equal(planStepBack(true, ''), 'hidden')            // signed in, no form: no Back to the account form
  assert.equal(planStepBack(true, 'new@example.com'), 'account_form')
  assert.equal(planStepBack(false, ''), 'account_form')
  assert.ok(page('signup/page.tsx').includes("planStepBack(hasSession, formData.email) === 'account_form'"))
}

// ---- W4 magic link problems ----------------------------------------------------------
{
  for (const d of ['This magic link has already been used', 'This magic link has expired', 'Invalid magic link', 'No token provided']) {
    const p = magicLinkProblem(d, false)
    assert.ok(/Sign in to continue/.test(p.body), d)
    assert.ok(!/from the app/.test(p.body), 'never "generate a new one from the app"')
    assert.equal(p.appHint, null)
  }
  assert.ok(magicLinkProblem('This magic link has expired', true).appHint)
  const ml = page('auth/magic-link/page.tsx')
  assert.ok(ml.includes('/signin?redirect=${encodeURIComponent(redirect)}'))
  assert.ok(ml.includes('keepTrying(') && !ml.includes('window.location.reload'), 'no answer: keeps asking by itself')
  assert.ok(!ml.includes('generate a new one from the app'))
}

// ---- W1 / W3 (upgradeRoute itself: upgradeLanding.test.mts) ------------------------------
{
  const up = page('upgrade/page.tsx')
  assert.ok(up.includes('upgradeRoute({') && up.includes("route !== 'stay'"))
  assert.ok(!up.includes('planSwitch.nationwide) {'), 'the per-state page no longer depends on the switch alone')
}

// ---- after-payment page for an app-started checkout (12/20 walk-through) ---
{
  // Only a checkout Stripe calls finished is waited for.
  assert.equal(planPolls(true, null), 1)                                  // page opened directly
  assert.equal(planPolls(true, { status: 'open' }), 1)                    // backed out of Stripe
  assert.equal(planPolls(true, { status: 'expired' }), 1)
  assert.equal(planPolls(true, { status: 'complete', payment_status: 'paid' }), FINISHED_POLLS)
  assert.equal(planPolls(false, { status: 'complete' }), 1)
  assert.equal(checkoutFinished({ status: 'complete', payment_status: 'no_payment_required' }), true)  // trial
  // "You're all set" only with a live plan
  assert.equal(appReturnView(true, null, null), 'confirming')
  assert.equal(appReturnView(false, null, null), 'confirming')
  assert.equal(appReturnView(false, true, null), 'ready')
  assert.equal(appReturnView(false, false, null), 'not_completed')
  assert.equal(appReturnView(false, false, { status: 'open' }), 'not_completed')
  assert.equal(appReturnView(false, false, { status: 'complete' }), 'setting_up')

  const acct = page('account/page.tsx')
  assert.ok(acct.includes('Confirming your plan…') && acct.includes('Your payment was not completed'))
  assert.ok(acct.includes('href="/signup?step=2"'), 'button back to the plan step')
  assert.ok(acct.includes('planPolls(subscriptionSuccess, facts)') && acct.includes('appReturnView(false, hasSubscription, checkoutFacts)'))
  assert.ok(!acct.includes('maxAttempts') && !acct.includes('setTimeout(resolve, 2000)'), 'old 5 x 2 s poll gone')
  assert.ok(acct.includes('hasSubscription === false && checkoutFinished(checkoutFacts)'),
    'website banner says "payment went through" only after a finished checkout')
  const allSet = acct.slice(acct.indexOf('data-testid="app-return"'))
  assert.ok(!allSet.slice(0, 600).includes('payment went through'))
}

// Measured wait before vs after, with each server read taking 150 ms (real timers).
{
  const READ_MS = 150
  const read = () => new Promise<unknown>(r => setTimeout(() => r({ areas: [] }), READ_MS))
  const noPlan = () => false
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
  // before: 5 reads, 2 s apart, on ?subscription=success alone
  const oldLoop = async () => {
    for (let i = 0; i < 5; i++) {
      await read()
      if (i < 4) await wait(2000)
    }
  }
  let t = Date.now(); await oldLoop(); const before = Date.now() - t
  // after: checkout-result says nothing finished -> one read
  t = Date.now()
  await read()                                         // checkout-result
  await confirmPlan(planPolls(true, null), { readAreas: read, hasPlan: noPlan, wait })
  const after = Date.now() - t
  console.log(`opened without paying: before ${(before / 1000).toFixed(1)} s, after ${(after / 1000).toFixed(1)} s`)
  assert.ok(before > 8000 && after < 1000)
  // a real payment whose plan lands on the 2nd read is still caught
  let n = 0
  const lands = async () => ({ areas: ++n >= 2 ? [{ status: 'active' }] : [] })
  const got = await confirmPlan(planPolls(true, { status: 'complete' }), {
    readAreas: lands, hasPlan: (a: any) => a.areas.some((x: any) => x.status === 'active'), wait: async () => {} })
  assert.equal(got.hasPlan, true); assert.equal(n, 2)
  // a failed read is not taken as "no plan" data
  const r2 = await confirmPlan(1, { readAreas: async () => null, hasPlan: noPlan, wait })
  assert.deepEqual(r2, { areas: null, hasPlan: false })
}

// Network failure on sign-in (no answer by any route, lib/apiReach 12/23):
// the message says so, and the Sign In button is usable again at once
// (loading off, no pending profile retry).
{
  const si = page('signin/page.tsx')
  const login = si.slice(si.indexOf("reach(API_URL, '/api/auth/login'"))
  const net = login.slice(login.indexOf('setError(isReachError(e) ? reachErrorText(e.kind) : signinErrorText(null))'))
  assert.ok(net.startsWith('setError('))
  assert.ok(net.slice(0, 120).includes('setLoading(false)') && net.slice(0, 160).includes('return'))
  assert.match(signinErrorText(null), /couldn't reach Ground Goat/); assert.doesNotMatch(signinErrorText(null), /try again/i)
}

console.log('signupAudit1220 ok')

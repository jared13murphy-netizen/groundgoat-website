// Run: node src/lib/trialCopy.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TRIAL_WAIT_ATTR, TRIAL_WAIT_SCRIPT, continuesText, hasPlanOn, planPageCopy, promiseBroken, readTrialEligible, runsUntilText, signupTrialEligible, trialCopy } from './trialCopy.ts'

assert.equal(readTrialEligible({ trial_eligible: false }), false)
assert.equal(readTrialEligible({ trial_eligible: true }), true)
assert.equal(readTrialEligible({}), null, 'older server')
assert.equal(readTrialEligible(null), null)
assert.equal(readTrialEligible({ trial_eligible: 'false' }), null)

// Unknown / eligible: exactly today's wording.
for (const e of [null, true] as const) {
  const c = trialCopy(e, '$59.99/mo')
  assert.equal(c.badge, '30 Days Free')
  assert.equal(c.button, 'Start My 30 Days Free')
  assert.equal(c.priceLabel, 'After 30 days free')
  assert.equal(c.cardNote, 'Start with a 30-day free trial')
  assert.equal(c.chargeNotice, null)
  assert.equal(c.assurance, '$0 today. Nothing is charged for 30 days. Cancel anytime.')
}
// Used trial: charged today, with the amount; never "free".
const used = trialCopy(false, '$799.99/yr')
assert.ok(used.chargeNotice!.includes('$799.99/yr') && used.chargeNotice!.includes('today'))
assert.equal(used.button, 'Pay $799.99/yr now')
assert.equal(used.assurance, null, 'never "$0 today" to someone who is charged today')
assert.equal(used.chargeNotice, 'Your free trial was already used \u2014 you\u2019ll be charged $799.99/yr today.')
for (const v of Object.values(used)) assert.ok(!/free(?! trial)/i.test(String(v)) || /free trial was already used/.test(String(v)), `no free promise: ${v}`)

// Which answer the sign-up page uses (owner 12/24: one free trial per person).
const no = { trial_eligible: false }, yes = { trial_eligible: true }
assert.equal(signupTrialEligible({ me: null, verify: null, plan: 'basic_state' }), null, 'anonymous first screen: today\'s copy')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'basic_state' }), false, 'email known from the code check')
assert.equal(signupTrialEligible({ me: yes, verify: no, plan: 'premium_state' }), true, 'signed in: /me decides')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'firm' }), false, 'firm admin follows the person rule')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'firm', promo: { valid: true, discount_type: 'trial_days' } }), null,
  'a trial-days promo is honoured as before')
assert.equal(signupTrialEligible({ me: null, verify: no, plan: 'firm', promo: { valid: true, discount_type: 'percent_off' } }), false)

const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(!signup.includes('Start My 30 Days Free'), 'button follows trial_eligible')
assert.ok(!signup.includes('After 30 days free') && !signup.includes('Total after 30 days free'))
assert.ok(signup.includes("const trialEligible = signupTrialEligible({ me: meForTrial, verify: verifyForTrial, plan: selectedPlan, promo: promoValidation })"))
assert.ok(signup.includes('setVerifyForTrial(data)'), 'the code check answer is kept')

// Coming back with free days left (owner 12/27): the server's sentence, never "charged today".
const SENTENCE = 'Your free trial continues: $0 today. Your first charge is on January 25, 2027. Cancel anytime.'
const back = { how: 'checkout', text: SENTENCE } as const
const c = trialCopy(false, '$799.99/yr', undefined, back)
assert.equal(c.assurance, SENTENCE)
assert.equal(c.cardNote, SENTENCE)
assert.equal(c.chargeNotice, null)
for (const v of Object.values(c)) assert.ok(!/charged today|Pay \$|already used|30 days/i.test(String(v)), String(v))
assert.equal(continuesText('January 25, 2027'), SENTENCE, 'one sentence on every page')
assert.equal(runsUntilText('January 25, 2027'), "Your free trial runs until January 25, 2027. You won't be charged.")
// no free days left: charged today, exactly as before
assert.deepEqual(trialCopy(false, '$799.99/yr', undefined, { how: null, text: null }), used)
// someone still eligible is never touched by it
assert.equal(trialCopy(true, '$1', undefined, back).button, 'Start My 30 Days Free')
// promised $0, the checkout would charge today: not opened
assert.equal(promiseBroken(back, { trial_days: 0 }), true)
assert.equal(promiseBroken(back, { trial_days: 9 }), false)
assert.equal(promiseBroken(back, {}), false, 'older server')
assert.equal(promiseBroken(null, { trial_days: 0 }), false)
assert.ok(signup.includes("plan === 'firm' ? null : trialResume"), 'a firm never continues a personal trial')
const account = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
for (const page of [signup, account]) assert.ok(page.includes('fetchTrialResume(API_URL, token)') && page.includes('promiseBroken('))
assert.ok(account.includes('runsUntilText(trialRunsUntil)') && account.includes('continuesText(trialRunsUntil)'))
assert.ok(account.includes('Upgrading turns your plan back on.'), 'said before Confirm Upgrade on a cancelled trial')
assert.ok(account.includes('premiumTrial.chargeNotice || premiumTrial.assurance'), 'the Get Premium box says charged today')

// The pages that sell a plan (12/28): never a second free trial.
assert.equal(planPageCopy(null, false), null, 'signed out, or still has the trial: the page as it is')
const paid = planPageCopy({ resume: { how: null, text: null } }, false)
assert.deepEqual(paid, { badge: 'Charged today', note: used.cardNote })
assert.deepEqual(planPageCopy({ resume: null }, true), paid, 'the server did not answer')
assert.deepEqual(planPageCopy({ resume: back }, false), { badge: 'Free trial continues', note: SENTENCE })
assert.deepEqual(planPageCopy({ resume: back }, true), paid, 'a firm never continues a personal trial')
assert.equal(planPageCopy('checking', false), null, 'the page\u2019s own words hold the space, hidden')
for (const firm of [false, true])
  assert.deepEqual(planPageCopy('plan on', firm), { badge: 'Cancel anytime', note: null }, 'a plan is on: neither free nor charged today')
// A plan is on: own plan, firm admin, firm seat (a seat member still has a trial of their own).
const seat = { account_type: 'firm_user', trial_eligible: true, nationwide_plan: false }
for (const firm_billing_status of ['active', 'trialing']) assert.ok(hasPlanOn({ ...seat, firm_billing_status }), firm_billing_status)
assert.ok(hasPlanOn({ trial_eligible: false, nationwide_plan: true, firm_billing_status: null }), 'own Basic / Premium plan')
assert.ok(hasPlanOn({ ...seat, firm_billing_status: 'cancelled' }, { how: null, text: null, has_plan: true }), 'a cancelled firm, paid time left')
for (const me of [null, {}, { ...seat, firm_billing_status: 'cancelled' }, { trial_eligible: false, nationwide_plan: false }])
  assert.ok(!hasPlanOn(me, { how: null, text: null }), JSON.stringify(me))
// A free Basic account may still buy a paid plan: the true offer, on the plan pages as on the plan step.
const freeBasic = { nationwide_plan: true, free_account: 'basic_state', firm_billing_status: null }
assert.ok(!hasPlanOn(freeBasic, { how: null, text: null }))
assert.ok(hasPlanOn(freeBasic, { how: null, text: null, has_plan: true }), 'it also holds a paid plan')
assert.ok(hasPlanOn({ ...freeBasic, firm_billing_status: 'active' }), 'on a firm')
assert.ok(hasPlanOn({ ...freeBasic, free_account: 'premium_state' }), 'free Premium: nothing to buy')
assert.ok(signup.includes("(resume?.how === 'resume' && me.free_account !== 'basic_state')"), 'never sent away from the plan step')
const hook = readFileSync(new URL('../hooks/usePlanPageVisitor.ts', import.meta.url), 'utf8')
assert.ok(hook.includes("if (hasPlanOn(me)) return 'plan on'") && hook.includes("if (hasPlanOn(me, resume)) return 'plan on'"))
// The sign-up plan step: to the Subscription page, and nothing is offered before that is known.
assert.ok(signup.includes('hasPlanOn(me, resume))) {\n          leaving = true\n          router.replace(\'/account/subscription\')'))
assert.ok(signup.includes("{step === 2 && gate === 'ok' && !planPending && ("))
for (const f of ['HomePage', 'PlanLanding']) {
  const src = readFileSync(new URL(`../components/${f}.tsx`, import.meta.url), 'utf8')
  assert.ok(src.includes('usePlanPageVisitor()'), f)
  const promises = src.split('\n').filter(l => /\{FREE_LABEL|charged for 30 days/.test(l))
  // every piece that depends on the visitor is hidden while the answer is out
  const lines = src.split('\n')
  lines.forEach((l, i) => {
    if (/\{(firmBack|back)$|\{(firmBack|back) \?/.test(l)) assert.ok((lines[i - 1] + l).includes('data-trial-line'), `${f} can flash: ${l.trim()}`)
  })
  for (const l of promises) assert.ok(/[bB]ack\b/.test(l) || l.includes(': <><b'), `${f} promises a trial to everyone: ${l.trim()}`)
}

// Hidden before the first paint with a token; nothing at all without one, or
// with storage blocked.
const waits = (store: unknown) => {
  const set: string[] = []
  new Function('localStorage', 'document', TRIAL_WAIT_SCRIPT)(store, { documentElement: { setAttribute: (k: string) => set.push(k) } })
  return set
}
assert.deepEqual(waits({ getItem: (k: string) => (k === 'auth_token' ? 't' : null) }), [TRIAL_WAIT_ATTR])
assert.deepEqual(waits({ getItem: () => null }), [], 'signed out: as today')
assert.deepEqual(waits({ getItem: () => { throw new Error('blocked') } }), [])
const at = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
assert.ok(at('../app/globals.css').includes(`html[${TRIAL_WAIT_ATTR}] [data-trial-line] { visibility: hidden; }`))
assert.ok(at('../app/layout.tsx').includes('__html: TRIAL_WAIT_SCRIPT'))

// Resume: the page shows the state in the answer itself, not a later read (12/28).
assert.ok(account.includes('if (data.subscription) setSubscriptionData(data.subscription)\n      else await fetchSubscriptions(token)'))
// A firm's cancelled / ended plan is said on the pages, not only in pop-ups.
const teamPage = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(account.includes('{subscriptionData.plan_end_text}') && teamPage.includes('{planEndText}'))
for (const hidden of ['{!planEnded && <FirmPayMethod />}', '{!planEnded && <FirmBackupPayMethod />}', '{planEnded ? ('])
  assert.ok(teamPage.includes(hidden), hidden)
console.log('PASS trial copy')

// Every place that says "30 Days Free" is one of these, and each follows the
// server's trial_eligible or is a plan that is in its free days now. A new
// place fails here until it uses planPageCopy / trialCopy too.
{
  const { readdirSync } = await import('node:fs')
  const files = (readdirSync(new URL('../', import.meta.url), { recursive: true }) as string[])
    .filter((f) => f.endsWith('.tsx') && !/(^|\/)admin\//.test(f))
  const says = files.filter((f) => /FREE_LABEL\}|30 [Dd]ays [Ff]ree|trialLabel\}/.test(at(`../${f}`).replace(/\/\/.*$/gm, ''))).sort()
  const RULE: Record<string, RegExp> = {
    'app/account/subscription/page.tsx': /case 'trialing':[\s\S]{0,220}30 Days Free/,
    'app/account/profile/page.tsx': /trialInfo[\s\S]*30 Days Free — \{trialInfo\.daysRemaining\}/,
    'app/signup/page.tsx': /trialEligible === false \? tcFor\(key\)\.badge : p\.trialLabel/,
    'app/upgrade/page.tsx': /activeSub\?\.status === 'trialing'[\s\S]{0,900}30 days free/,
    'components/HomePage.tsx': /planPageCopy\(visitor/,
    'components/PlanLanding.tsx': /planPageCopy\(/,
  }
  for (const f of says) {
    assert.ok(RULE[f], `${f} promises free days without the shared rule`)
    assert.ok(RULE[f].test(at(`../${f}`)), `${f} lost the shared rule`)
  }
}
console.log('trialCopy: every promise follows the rule')

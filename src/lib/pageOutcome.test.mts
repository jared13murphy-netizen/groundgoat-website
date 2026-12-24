// Run: node src/lib/pageOutcome.test.mts
// What the page ended up showing is told to our server once, by the
// website's own address, and telling it can never change or break a page
// (owner 12/23).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PAGE_OUTCOMES, STILL_WAITING, WAITING_AFTER_MS, MAX_REPORTS, isOutcome, cleanReason, whoReason,
  signinOutcome, outcomeDetail, outcomeRequest, createPageReporter, type ReporterDeps,
} from './pageOutcome.ts'
import { createApiRouter } from './apiRoute.ts'
import { relaySitePath, relayTarget, relaySegments } from './authRelay.ts'
import { signinLanding } from './signinRoute.ts'

const API = 'https://api.example'
const SITE = 'https://www.example'
const SRC = join(import.meta.dirname, '..')

// ---- the one word list ----------------------------------------------------------------

for (const [page, words] of Object.entries(PAGE_OUTCOMES)) {
  assert.match(page, /^[a-z_]{1,20}$/)
  assert.ok(words.includes(STILL_WAITING as never), `${page} can say it is still waiting`)
  assert.equal(new Set(words).size, words.length)
  for (const w of words) assert.match(w, /^[a-z_]{1,20}$/, `${page} ${w}: our server files the word as the row's status (20 letters)`)
}
assert.ok(isOutcome('access', 'map_shown') && isOutcome('account', 'no_plan_card'))
assert.ok(!isOutcome('access', 'no_plan_card') && !isOutcome('nowhere', 'map_shown') && !isOutcome('access', ''))
assert.ok(!isOutcome('__proto__', 'x') && !isOutcome('access', 'constructor'))

// every word a page reports is on that page's list, and every word on the list is used
const PAGES: Record<string, string> = {
  signin: 'app/signin/page.tsx', access: 'app/access/page.tsx',
  account: 'app/account/page.tsx', reset_password: 'app/reset-password/page.tsx',
}
for (const [page, file] of Object.entries(PAGES)) {
  const src = readFileSync(join(SRC, file), 'utf8')
  assert.ok(src.includes(`createPageReporter('${page}', API_URL)`), `${file} reports as ${page}`)
  const used = new Set<string>()
  for (const line of src.split('\n')) {
    if (!line.includes('pageReport.report(')) continue
    const words = [...line.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).filter(w => isOutcome(page, w))
    const viaHelper = line.includes('signinOutcome(')
    assert.ok(words.length || viaHelper, `${file}: a report with a word that is not on the list: ${line.trim()}`)
    words.forEach(w => used.add(w))
    if (viaHelper) ['to_access', 'to_account', 'to_plan_step', 'to_other_page'].forEach(w => used.add(w))
  }
  used.add(STILL_WAITING)
  assert.deepEqual([...used].sort(), [...(PAGE_OUTCOMES as any)[page]].sort(), `${file} uses exactly its list`)
  // a report never sits between a decision and its move: it has no say in an `if`
  assert.ok(!/if \([^)]*pageReport/.test(src), `${file}: no decision reads the reporter`)
}

// where sign-in sent them: named from the path lib/signinRoute chose
const land = (o: any) => signinLanding({ accountType: 'individual', allowedForExplore: false, redirect: '', tutorialsDest: null, plansKnown: true, noPlan: false, ...o }) as any
for (const [o, want] of [
  [{ allowedForExplore: true }, 'to_access'],                       // Premium
  [{ accountType: 'firm_admin' }, 'to_access'],
  [{}, 'to_account'],                                               // Basic
  [{ noPlan: true }, 'to_plan_step'],                               // signed up, no plan
  [{ tutorialsDest: '/tutorials' }, 'to_other_page'],
  [{ allowedForExplore: true, redirect: '/account/profile' }, 'to_other_page'],
  [{ allowedForExplore: true, redirect: '/access?listing=9' }, 'to_access'],
] as const) {
  const l = land(o)
  assert.equal(signinOutcome(l.go, l.toPlanStep), want, JSON.stringify(o))
  assert.ok(isOutcome('signin', signinOutcome(l.go, l.toPlanStep)))
}

// ---- nothing personal -------------------------------------------------------------------

assert.equal(cleanReason('go /access?listing=9&token=abc'), 'go /access')
assert.equal(cleanReason('typed Bob@Bank.example today'), 'typed [email] today')
assert.equal(cleanReason('bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def now'), 'bearer [removed] now')
assert.equal(cleanReason('a; b\nc\u0000d'), 'a, b c d')
assert.equal(cleanReason(null), '')
assert.equal(cleanReason(undefined), '')
assert.ok(cleanReason('x '.repeat(500)).length <= 150)
assert.equal(cleanReason({ toString() { return 'obj' } }), 'obj')

const me = { account_type: 'individual', can_use_web_map: true, nationwide_plan: false, allowed_states: ['IA', 'IL'],
  email: 'bob@bank.example', first_name: 'Bob', phone: '5155550123', id: 'c0ffee' }
const why = whoReason(200, me, { map: true, appOnly: false })
assert.equal(why, 'who am I: 200, account: individual, map: yes, app only: no (web map yes, nationwide no, states 2)')
for (const personal of ['bob', 'Bob', '5155550123', 'c0ffee', 'IA']) assert.ok(!why.includes(personal))
assert.equal(whoReason(401), 'who am I: 401')
assert.equal(whoReason(null), 'who am I: no answer')
assert.equal(whoReason(200, {}), 'who am I: 200, account: not set (web map not set, nationwide not set, states none)')

const line = outcomeDetail('access', 'to_home', 'who am I: 401', { n: 2, last: 503 }, 812.4, true)
assert.equal(line, 'access to_home; who am I: 401; asked again 2 times, last answer 503; 812 ms; page signed in: yes')
assert.equal(outcomeDetail('account', 'to_signin', '', { n: 0, last: 500 }, -5, false),
  'account to_signin; asked again 0 times; 0 ms; page signed in: no')
assert.equal(outcomeDetail('access', 'still_waiting', 'no outcome yet', { n: 3, last: null }, 10001, true),
  'access still_waiting; no outcome yet; asked again 3 times, last answer none; 10001 ms; page signed in: yes')
assert.ok(outcomeDetail('signin', 'signin_failed', 'y'.repeat(400), { n: 1, last: 1 }, 1, true).length <= 260)
// our server reads the outcome word from the start of the line (backend signup_funnel._PAGE_OUTCOME)
assert.match(line, /^[a-z_]{1,20} ([a-z_]{1,20})(?:;|$)/)

// ---- the request: the website's own address, the token only in the header ------------------

const req = outcomeRequest(API, 'access', 'map_shown', line, 'tok-123')!
assert.equal(req.url, `${API}/api/signup-events/anon`)
assert.equal(req.init.method, 'POST')
assert.equal(req.init.keepalive, true)
assert.equal(req.init.headers.Authorization, 'Bearer tok-123')
assert.deepEqual(JSON.parse(req.init.body), { event: 'page_outcome', platform: 'web', detail: line })
assert.ok(!req.init.body.includes('tok-123'))
assert.equal(outcomeRequest(API, 'access', 'map_shown', line, null)!.init.headers.Authorization, undefined)
assert.equal(outcomeRequest(API, 'access', 'made_up', line, null), null)
assert.ok(req.init.body.length < 2048, 'under the size our server takes for a report')
// the website's server passes exactly this path on (the allow-list), by POST only
assert.equal(relaySitePath('api', '/api/signup-events/anon', 'POST'), '/api/relay/signup-events/anon')
assert.equal(relayTarget(relaySegments('/api/relay/signup-events/anon')!, 'POST'), '/api/signup-events/anon')
assert.equal(relayTarget(relaySegments('/api/relay/signup-events/anon')!, 'GET'), null)

// ---- the reporter ------------------------------------------------------------------------------

function world(over: Partial<ReporterDeps> = {}) {
  const posts: { url: string; init: any; detail: string }[] = []
  const timers: { fn: () => void; ms: number; id: number; off?: boolean }[] = []
  const state = { now: 1000, asks: { n: 0, last: null as number | null }, token: 'tok' as string | null }
  const deps: ReporterDeps = {
    post: (url, init) => { posts.push({ url, init, detail: JSON.parse(init.body).detail }) },
    now: () => state.now,
    asks: () => ({ ...state.asks }),
    token: () => state.token,
    setTimer: (fn, ms) => { const t = { fn, ms, id: timers.length }; timers.push(t); return t },
    clearTimer: (t: any) => { if (t) t.off = true },
    ...over,
  }
  const fire = () => timers.filter(t => !t.off).forEach(t => { t.off = true; t.fn() })
  return { posts, timers, state, deps, fire }
}

{ // one report per final state; the same state again is not sent again
  const w = world()
  const r = createPageReporter('access', API, w.deps)
  r.begin()
  w.state.now = 1640; w.state.asks = { n: 1, last: 503 }
  r.report('map_shown', 'who am I: 200')
  r.report('map_shown', 'who am I: 200')
  r.report('map_shown', 'who am I: 200')
  assert.equal(w.posts.length, 1)
  assert.equal(w.posts[0].detail, 'access map_shown; who am I: 200; asked again 1 times, last answer 503; 640 ms; page signed in: yes')
  assert.equal(w.posts[0].url, `${API}/api/signup-events/anon`)
  assert.equal(w.posts[0].init.headers.Authorization, 'Bearer tok')
  w.fire() // settled: the 10 s timer was cleared, nothing more
  assert.equal(w.posts.length, 1)
}
{ // sent away: nothing after that from this page load
  const w = world()
  const r = createPageReporter('account', API, w.deps)
  r.begin()
  r.report('to_signin', 'who am I: 401', { left: true })
  r.report('plan_unknown', 'who am I: 401, plan: not read')
  r.begin(); w.fire()
  assert.deepEqual(w.posts.map(p => p.detail.split(';')[0]), ['account to_signin'])
}
{ // not settled after 10 s: one "still waiting", then the real outcome when it comes
  const w = world()
  const r = createPageReporter('access', API, w.deps)
  r.begin()
  assert.equal(w.timers.length, 1)
  assert.equal(w.timers[0].ms, WAITING_AFTER_MS)
  assert.equal(WAITING_AFTER_MS, 10000)
  w.state.now = 11000; w.state.asks = { n: 3, last: 504 }
  w.fire()
  assert.equal(w.posts.length, 1)
  assert.equal(w.posts[0].detail, 'access still_waiting; no outcome yet; asked again 3 times, last answer 504; 10000 ms; page signed in: yes')
  w.fire()
  assert.equal(w.posts.length, 1, 'never a second "still waiting": no loop')
  assert.equal(w.timers.length, 1, 'the timer is not set again')
  w.state.now = 31000; w.state.asks = { n: 5, last: 504 }
  r.report('map_shown', 'who am I: 200')
  assert.equal(w.posts.length, 2)
  assert.equal(w.posts[1].detail, 'access map_shown; who am I: 200; asked again 5 times, last answer 504; 30000 ms; page signed in: yes')
}
{ // a page that only waits for the person (sign-in before the button) never says "still waiting"
  const w = world()
  const r = createPageReporter('signin', API, w.deps)
  assert.equal(w.timers.length, 0)
  w.fire()
  assert.equal(w.posts.length, 0)
  // each press starts its own count and clock
  w.state.asks = { n: 4, last: 503 }; w.state.now = 50000; w.state.token = null
  r.begin()
  w.state.now = 50300
  r.report('signin_failed', 'sign-in: 401, shown: Incorrect email or password')
  assert.equal(w.posts[0].detail, 'signin signin_failed; sign-in: 401, shown: Incorrect email or password; asked again 0 times; 300 ms; page signed in: no')
  assert.equal(w.posts[0].init.headers.Authorization, undefined)
  r.begin(); r.report('signin_failed', 'sign-in: 401, shown: Incorrect email or password')
  assert.equal(w.posts.length, 1, 'the same message again is the same state')
  r.begin()
  w.state.token = 'tok2'; w.state.asks = { n: 6, last: null }
  r.report('to_access', 'who am I: 200, go /access', { left: true })
  assert.equal(w.posts.length, 2)
  assert.ok(w.posts[1].detail.startsWith('signin to_access; who am I: 200, go /access; asked again 2 times, last answer none;'))
}
{ // page closed before it settled: no "still waiting" from a page nobody is looking at
  const w = world()
  const r = createPageReporter('access', API, w.deps)
  r.begin(); r.stop(); w.fire()
  assert.equal(w.posts.length, 0)
}
{ // a word that is not on the page's list is never sent
  const w = world()
  const r = createPageReporter('access', API, w.deps)
  r.report('no_plan_card', 'x'); r.report('made_up' as any, 'x'); r.report('' as any)
  assert.equal(w.posts.length, 0)
}
{ // a hard stop on how many one page load can send
  const w = world()
  const r = createPageReporter('account', API, w.deps)
  for (let i = 0; i < 50; i++) r.report('map_button', `why ${i}`)
  assert.equal(w.posts.length, MAX_REPORTS)
  assert.ok(MAX_REPORTS <= 10)
}
{ // NEVER THROWS: every part it leans on fails, the page goes on
  const boom = () => { throw new Error('boom') }
  for (const broken of [{ post: boom }, { now: boom }, { asks: boom }, { token: boom }, { setTimer: boom }, { clearTimer: boom }] as Partial<ReporterDeps>[]) {
    const w = world(broken as any)
    const r = createPageReporter('access', API, w.deps)
    assert.doesNotThrow(() => { r.begin(); r.report('map_shown', 'x'); r.report('to_home', 'y', { left: true }); r.begin(); r.stop(); w.fire() })
  }
  // odd reasons too
  const w = world()
  const r = createPageReporter('access', API, w.deps)
  const odd = { toString() { throw new Error('boom') } }
  assert.doesNotThrow(() => { r.report('map_shown', odd); r.report('map_shown', Symbol('s') as any); r.report('map_shown', 12 as any) })
  // no browser at all (the page being built on the server): nothing happens, nothing throws
  const bare = createPageReporter('access', API)
  assert.doesNotThrow(() => { bare.report('map_shown', 'x'); bare.stop() })
}
{ // a send that fails is not sent again and is not waited for
  let calls = 0
  const w = world({ post: () => { calls++; throw new Error('blocked') } })
  const r = createPageReporter('access', API, w.deps)
  r.report('map_shown', 'x'); r.report('map_shown', 'x')
  assert.equal(calls, 1)
}

// ---- "asked again N times": lib/apiRoute tells of its own asks, and telling changes nothing -----------

const json = (status: number) => new Response('{}', { status })
async function accountRead(onAccountAsk: any) {
  const answers = [503, null, 200]
  const seen: (number | null)[] = []
  const urls: string[] = []
  const router = createApiRouter({
    fetch: async (url: any) => { urls.push(String(url)); const a = answers.shift(); if (a === null || a === undefined) throw new TypeError('no answer'); return json(a) },
    apiUrl: API, siteOrigin: SITE, sitePath: relaySitePath,
    setTimer: (fn, ms) => (ms >= 20000 ? 0 : setImmediate(fn)), clearTimer: () => {},
    ...(onAccountAsk ? { onAccountAsk: (p: string, s: number | null) => onAccountAsk(p, s, seen) } : {}),
  })
  const r = await router.fetch(`${API}/api/auth/me`, { headers: { Authorization: 'Bearer t' } })
  return { status: r.status, urls, seen }
}
const counted = await accountRead((p: string, s: number | null, seen: any[]) => { assert.equal(p, '/api/auth/me'); seen.push(s) })
assert.deepEqual(counted.seen, [503, null, 200])
const plain = await accountRead(null)
const throwing = await accountRead(() => { throw new Error('boom') })
for (const x of [counted, plain, throwing]) {
  assert.equal(x.status, 200)
  assert.deepEqual(x.urls, Array(3).fill(`${SITE}/api/relay/auth/me`), 'same asks, same address, counted or not')
}

console.log('pageOutcome: all tests passed')

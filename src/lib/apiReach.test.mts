// Run: node src/lib/apiReach.test.mts
// Sign-in requests that always reach Ground Goat (12/23).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  reach, siteUrl, routeOrder, isNoAnswerStatus, isReachError, reachErrorText, flushPending,
  ROUTE_KEY, PENDING_KEY, REPEAT_HEADER, eventDetail,
} from './apiReach.ts'
import { forgotPasswordErrorText, signinErrorText } from './signinRoute.ts'

const API = 'https://api.example'
const SITE = 'https://www.example'
const page = (p: string) => readFileSync(new URL(`../app/${p}`, import.meta.url), 'utf8')

function memStore() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) },
    removeItem: (k: string) => { m.delete(k) }, m }
}

type Call = { url: string; repeat: string | null; body?: any }

/** A network: `plan(url, n)` returns a Response, or throws (no answer). */
function net(plan: (url: string, n: number) => Response | Error) {
  const calls: Call[] = []
  const fetch = async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers || {})
    calls.push({ url, repeat: h.get(REPEAT_HEADER), body: init.body ? JSON.parse(String(init.body)) : undefined })
    const r = plan(url, calls.length)
    if (r instanceof Error) throw r
    return r
  }
  return { calls, fetch }
}

const ok = (body: unknown = { ok: true }, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const blocked = () => new TypeError('Failed to fetch')
const flush = () => new Promise(r => setTimeout(r, 0))

function deps(n: ReturnType<typeof net>, extra: Record<string, unknown> = {}) {
  return { fetch: n.fetch, sleep: async () => {}, session: memStore(), local: memStore(), siteOrigin: SITE,
    online: () => true, waitOnline: async () => true, ...extra }
}

// ---- pure rules ------------------------------------------------------------
{
  assert.equal(siteUrl(SITE, '/api/auth/login'), `${SITE}/api/relay/auth/login`)
  assert.equal(siteUrl(SITE + '/', '/api/auth/reset-password/check?token=a'), `${SITE}/api/relay/auth/reset-password/check?token=a`)
  assert.deepEqual(routeOrder('api'), ['api', 'site', 'api', 'site'])
  assert.deepEqual(routeOrder('site'), ['site', 'api', 'site', 'api'])
  assert.ok(isNoAnswerStatus(502) && isNoAnswerStatus(503) && isNoAnswerStatus(504))
  assert.ok(!isNoAnswerStatus(500) && !isNoAnswerStatus(429) && !isNoAnswerStatus(200))
  // plain words; never "try again"
  for (const k of ['offline', 'unreachable'] as const) assert.doesNotMatch(reachErrorText(k), /try again/i)
  assert.match(reachErrorText('offline'), /offline/)
  assert.match(reachErrorText('unreachable'), /couldn't reach Ground Goat/)
  assert.doesNotMatch(signinErrorText(500), /try again/i)
  assert.match(signinErrorText(503), /our side/)
  assert.doesNotMatch(forgotPasswordErrorText(500), /try again|sent/i)
  assert.match(forgotPasswordErrorText(429), /Too many tries/)
  assert.equal(forgotPasswordErrorText(429), 'Too many tries. Password reset opens again in a minute.')
  assert.equal(eventDetail('login', ' Pat@Bank.Example ', ['api TypeError'], 'site'),
    'login: api TypeError -> answered by www.groundgoat.com; typed pat@bank.example')
}

// ---- api answers: one call, no repeat mark, nothing logged ------------------
{
  const n = net(() => ok())
  const d = deps(n)
  const r = await reach(API, '/api/auth/forgot-password', { method: 'POST', body: '{}' }, { action: 'forgot_password', deps: d })
  await flush()
  assert.equal(r.status, 200)
  assert.deepEqual(n.calls.map(c => [c.url, c.repeat]), [[`${API}/api/auth/forgot-password`, null]])
  assert.equal(d.session.getItem(ROUTE_KEY), null)
}

// ---- api blocked: the same request goes by www, marked as a repeat; the
// route is remembered; one log row by the route that worked ----------------
{
  const n = net(url => (url.startsWith(API) ? blocked() : ok()))
  const d = deps(n)
  const info: any = {}
  const r = await reach(API, '/api/auth/forgot-password', { method: 'POST', body: '{"email":"a@b.example"}' },
    { action: 'forgot_password', email: 'Farmer@Bank.example', deps: d, info })
  await flush()
  assert.equal(r.status, 200)
  assert.equal(n.calls[0].url, `${API}/api/auth/forgot-password`)
  assert.equal(n.calls[1].url, `${SITE}/api/relay/auth/forgot-password`)
  assert.equal(n.calls[1].repeat, '1')
  assert.deepEqual(info, { repeated: true, route: 'site' })
  assert.equal(d.session.getItem(ROUTE_KEY), 'site')
  const log = n.calls.find(c => c.url.endsWith('/signup-events/anon'))!
  assert.equal(log.url, `${SITE}/api/relay/signup-events/anon`)
  assert.equal(log.body.event, 'auth_route_fallback')
  assert.match(log.body.detail, /^forgot_password: api TypeError -> answered by www\.groundgoat\.com; typed farmer@bank\.example$/)

  // the next step of the visit goes by www first
  const before = n.calls.length
  await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: d })
  assert.equal(n.calls[before].url, `${SITE}/api/relay/auth/login`)
  assert.equal(n.calls[before].repeat, null)
}

// ---- a gateway 502 from the api route counts as no answer ------------------
{
  const n = net(url => (url.startsWith(API) ? ok({}, 502) : ok({ access_token: 't' })))
  const r = await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: deps(n) })
  assert.equal(r.status, 200)
}

// ---- every route answered 502 / 503: our server, not the network (12/28) --
// The blocked-network case (no response at all) keeps the network line: the
// "nothing answers" block below.
for (const status of [502, 503]) {
  const n = net(() => ok({}, status))
  let err: unknown
  try { await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: deps(n) }) } catch (e) { err = e }
  assert.ok(isReachError(err) && (err as any).kind === 'server', String(status))
  assert.equal(reachErrorText('server'), signinErrorText(503))
  assert.doesNotMatch(reachErrorText('server'), /network|blocking/i)
}
assert.match(reachErrorText('unreachable'), /work or school network may be blocking us/)
// Mixed (12/28): one route gets no response, the other 502 / 503 / 504 —
// exactly as main: the network line, never the 5xx line.
for (const status of [502, 503, 504]) {
  for (const blockedRoute of [API, SITE]) {
    const n = net(url => (url.startsWith(blockedRoute) ? blocked() : ok({}, status)))
    let err: unknown
    try { await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: deps(n) }) } catch (e) { err = e }
    assert.ok(isReachError(err) && (err as any).kind === 'unreachable', `${status} ${blockedRoute}`)
  }
}
// The relay missing (404 on www) with 502 on api is not "every try 5xx" either.
{
  const n = net(url => (url.startsWith(SITE) ? ok({}, 404) : ok({}, 502)))
  let err: unknown
  try { await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: deps(n) }) } catch (e) { err = e }
  assert.ok(isReachError(err) && (err as any).kind === 'unreachable')
}

// ---- the www relay not installed (Next answers 404): not taken as an answer,
// and not remembered as the route that works ------------------------------
{
  const n = net(url => (url.startsWith(SITE) ? ok({}, 404) : (n.calls.length < 3 ? blocked() : ok())))
  const d = deps(n)
  const r = await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: d })
  assert.equal(r.status, 200)
  assert.equal(d.session.getItem(ROUTE_KEY), null)
  assert.deepEqual(n.calls.slice(0, 3).map(c => c.url.startsWith(SITE) ? 'site' : 'api'), ['api', 'site', 'api'])
}

// ---- real answers are returned as they are (never retried): 401, 429, 500 --
for (const status of [400, 401, 422, 429, 500]) {
  const n = net(() => ok({ detail: 'x' }, status))
  const r = await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: deps(n) })
  assert.equal(r.status, status)
  assert.equal(n.calls.length, 1)
}

// ---- a timeout (blackholed network) moves on to the other route -----------
{
  const n = net((url) => {
    if (url.startsWith(API)) { const e = new Error('aborted'); e.name = 'AbortError'; return e }
    return ok()
  })
  const d = deps(n)
  await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: d })
  await flush()
  const log = n.calls.find(c => c.url.endsWith('/signup-events/anon'))!
  assert.match(log.body.detail, /api timeout/)
}

// ---- nothing answers: ReachError, four tries, no false success; the log
// row waits in the browser and goes with the next answer -------------------
{
  const n = net(() => blocked())
  const d = deps(n)
  let err: unknown
  try {
    await reach(API, '/api/auth/forgot-password', { method: 'POST', body: '{}' }, { action: 'forgot_password', email: 'x@y.example', deps: d })
  } catch (e) { err = e }
  await flush()
  assert.ok(isReachError(err) && (err as any).kind === 'unreachable')
  assert.equal(n.calls.filter(c => c.url.includes('forgot-password')).length, 4)
  const pending = JSON.parse(d.local.getItem(PENDING_KEY)!)
  assert.equal(pending.length, 1)
  assert.equal(pending[0].event, 'auth_unreachable')
  assert.equal(pending[0].detail,
    'forgot_password: api TypeError, site TypeError, api TypeError, site TypeError, unreachable; typed x@y.example')

  // later the network works: the waiting row is sent, then removed
  const n2 = net(() => ok())
  await flushPending(API, 'site', { ...d, fetch: n2.fetch })
  assert.equal(n2.calls[0].url, `${SITE}/api/relay/signup-events/anon`)
  assert.equal(n2.calls[0].body.event, 'auth_unreachable')
  assert.equal(d.local.getItem(PENDING_KEY), null)
}

// ---- offline: told once, waits for the connection, then sends by itself ----
{
  let up = false
  const n = net(() => (up ? ok() : blocked()))
  let told = 0
  const d = deps(n, { online: () => up, waitOnline: async () => { up = true; return true } })
  const r = await reach(API, '/api/auth/forgot-password', { method: 'POST', body: '{}' },
    { action: 'forgot_password', deps: d, onOffline: () => { told++ } })
  assert.equal(r.status, 200)
  assert.equal(told, 1)
}
{
  const n = net(() => blocked())
  const d = deps(n, { online: () => false, waitOnline: async () => false })
  let err: any
  try { await reach(API, '/api/auth/login', { method: 'POST', body: '{}' }, { action: 'login', deps: d }) } catch (e) { err = e }
  assert.equal(err.kind, 'offline')
}

// ---- the pages use it, and never say "sent" without the server's OK --------
{
  const signin = page('signin/page.tsx')
  const forgot = signin.slice(signin.indexOf('const handleForgotPassword'), signin.indexOf('return (', signin.indexOf('const handleForgotPassword')))
  assert.match(forgot, /reach\(API_URL, '\/api\/auth\/forgot-password'/)
  assert.match(forgot, /if \(response\.ok\) \{\s*setError\(''\)\s*setResetEmailSent\(true\)/)
  assert.equal(forgot.match(/setResetEmailSent\(true\)/g)!.length, 1, 'one "sent" only, inside response.ok')
  assert.match(signin, /reach\(API_URL, '\/api\/auth\/login'/)
  assert.match(signin, /reach\(API_URL, '\/api\/auth\/me'/)
  assert.match(signin, /reach\(API_URL, '\/api\/subscriptions\/areas'/)
  assert.doesNotMatch(signin, /fetch\(`\$\{API_URL\}\/api\/auth\//)
  const reset = page('reset-password/page.tsx')
  assert.match(reset, /reach\(API_URL, '\/api\/auth\/reset-password'/)
  assert.match(reset, /reach\(API_URL, `\/api\/auth\/reset-password\/check/)
  assert.match(reset, /response\.status === 400 && info\.repeated && linkGood === true/)
  assert.doesNotMatch(reset, /Please try again/)
  const signup = page('signup/page.tsx')
  for (const p of ['send-code', 'resend-code', 'verify-code']) {
    assert.match(signup, new RegExp(`reach\\(API_URL, '/api/auth/${p}'`), p)
  }
}

console.log('apiReach: all passed')

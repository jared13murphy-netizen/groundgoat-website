// Google, Meta and TikTok load only on the ad pages, and every conversion is
// reported exactly once wherever it happened. Run: node src/lib/adEvents.test.mts
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import vm from 'node:vm'

// Every page load gets its own copy of the modules, like a real browser.
let load = 0
registerHooks({
  resolve: (spec, ctx, next) => next(spec.startsWith('@/lib/') ? new URL(`./${spec.slice(6)}.ts?${load}`, import.meta.url).href : spec, ctx),
})

const SITE = 'https://www.groundgoat.com'
type Opts = { store?: Record<string, string>; sandbox?: boolean; gpc?: boolean; scripts?: boolean; blocked?: boolean; noHead?: boolean }

/** A full page load. `scripts: false` = the ad scripts never finish loading. */
async function open(address: string, o: Opts = {}) {
  load++
  const store = o.store ?? {}
  const refuse = () => { throw new Error('storage blocked') }
  const localStorage = o.blocked ? { getItem: refuse, setItem: refuse, removeItem: refuse } : {
    getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v }, removeItem: (k: string) => { delete store[k] },
  }
  const loaded: any[] = []
  const reported: string[] = []
  const add = (s: any) => { if (s.text) vm.runInNewContext(s.text, w); else loaded.push(s) }
  const document = { createElement: () => ({}), head: { appendChild: add }, getElementsByTagName: () => [{ parentNode: { insertBefore: add } }] }
  const w: any = { location: new URL(address, SITE), localStorage, document, URL, navigator: { globalPrivacyControl: o.gpc } }
  w.window = w
  for (const [k, value] of Object.entries({ window: w, localStorage, document, navigator: w.navigator })) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true })
  process.env.NEXT_PUBLIC_IS_SANDBOX = o.sandbox ? 'true' : 'false'
  const { GTM_HEAD_SNIPPET, GTM_ID } = await import(`./gtmSnippet.ts?${load}`)
  const google = await import(`./googleTags.ts?${load}`)
  const meta = await import(`./metaPixel.ts?${load}`)
  const tiktok = await import(`./tiktokPixel.ts?${load}`)
  const { adPageReady } = await import(`./adEvents.ts?${load}`)
  if (google.GOOGLE_TAGS_ENABLED && !o.noHead) vm.runInNewContext(GTM_HEAD_SNIPPET, w)
  let read = 0
  /** The scripts finish loading and work through what is queued. */
  const run = () => {
    if (w.ggGtm && !w.google_tag_manager) {
      w.google_tag_manager = { [GTM_ID]: {} }
      loaded.find((s) => s.src.includes('gtm.js')).onload()
    }
    if (w.ggGtm) for (; read < w.dataLayer.length; read++) {
      const e = w.dataLayer[read]
      if (e.event && e.event !== 'gtm.js' && !w.ggAdStop) reported.push(`google ${e.event}${e.ecommerce ? ` ${e.ecommerce.transaction_id} ${e.ecommerce.value} ${e.ecommerce.currency}` : ''}`)
    }
    if (w.fbq && !w.fbq.callMethod) {
      const take = (...a: any[]) => { if (a[0] === 'track' && a[1] !== 'PageView') reported.push(`meta ${a[1]}`) }
      w.fbq.callMethod = take
      for (const a of w.fbq.queue.splice(0)) take(...a)
      loaded.find((s) => s.src.includes('facebook')).onload()
    }
  }
  /** What the site does after every page change. */
  const view = () => { meta.trackMetaPageView(); tiktok.trackTikTokPageView(); adPageReady(); if (o.scripts !== false) run() }
  view()
  return {
    w, store, reported, google, meta, run,
    has: () => ['googletagmanager', 'facebook', 'tiktok'].map((n) => loaded.some((s) => s.src?.includes(n))),
    go: (to: string) => { w.location = new URL(to, SITE); view() },
    finish: () => { if (o.scripts !== false) run() },
  }
}

let t: any
const ALL = [true, true, true], NONE = [false, false, false]
const { PAGE_KINDS, AD_PAGES } = await import('./pageKinds.ts')
const BACK = '/account?subscription=success&session_id=cs_1'
const customer = () => ({ user: '{"account_type":"individual","email":"a@b.com"}' })

// Every page of the site is classified in pageKinds.ts: a new one fails here
// until it is. Signed in: the public ones have all three, the rest (map,
// parcels, reports, account, staff, links with a secret) none.
const routes = execSync('git ls-files src/app', { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('/page.tsx'))
  .map((f) => f.slice('src/app'.length, -'/page.tsx'.length) || '/')
assert.ok(routes.length > 70)
assert.deepEqual(routes.filter((p) => !p.startsWith('/admin/')).sort(), Object.keys(PAGE_KINDS).sort(), 'add the new page to src/lib/pageKinds.ts')
assert.deepEqual([...AD_PAGES].sort(), ['/', '/agents', '/basic', '/contact', '/delete-account', '/expo-awards', '/go', '/image-gallery', '/lenders', '/management-firm', '/premium', '/privacy', '/signin', '/signup', '/terms'])
// A page that sends signed-out people to sign in is not public (/signup sends
// people who already have an account there).
for (const p of AD_PAGES.filter((path: string) => path !== '/signup')) {
  const page = readFileSync(new URL(`../app${p === '/' ? '' : p}/page.tsx`, import.meta.url), 'utf8')
  assert.ok(!/router\.(push|replace)\([`'"]\/signin/.test(page), p)
}
for (const path of [...routes, '/some-new-page']) assert.deepEqual((await open(path, { store: customer() })).has(), AD_PAGES.includes(path) ? ALL : NONE, path)
assert.deepEqual((await open('/premium/')).has(), ALL)
assert.deepEqual((await open(BACK)).has(), [true, true, false])
for (const path of ['/account?subscription=success', '/account?session_id=cs_1', '/access?subscription=success&session_id=cs_1', '/account/areas?subscription=success&session_id=cs_1', '/signup?email=a', '/?token=a', '/go?lat=42.1&lng=-93.2', '/go?area=x']) {
  assert.deepEqual((await open(path)).has(), NONE, path)
}
// A page finished in the browser without our <head> (/expo-awards redirects):
// all three load, behind the guard. Elsewhere still nothing.
t = await open('/image-gallery', { noHead: true })
assert.deepEqual([t.has(), t.w.ggAdGuard, t.w.ggGtm], [ALL, 1, 1])
t = await open('/access', { noHead: true })
assert.deepEqual([t.has(), t.w.ggAdGuard], [NONE, undefined])

// Never staff, Global Privacy Control or the sandbox: nothing loads, nothing is kept.
const staff = ['groundgoat_admin', 'groundgoat_sales', 'groundgoat_sales_manager'].map((t) => ({ store: { user: JSON.stringify({ account_type: t }) } }))
for (const o of [...staff, { store: { user: '{"email":"x@groundgoat.com"}' } }, { store: { gg_internal: '1' } }, { gpc: true }, { sandbox: true }] as Opts[]) {
  for (const path of [...AD_PAGES, BACK]) {
    const t = await open(path, o)
    t.meta.trackCompleteRegistration(); t.google.trackGoogleSignUp()
    t.google.trackCheckoutResult({ session_id: 'cs_1', paid: true, value: 9, currency: 'USD' })
    t.finish()
    assert.deepEqual(t.has(), NONE, path)
    assert.deepEqual([t.reported, t.store.gg_ad_events], [[], undefined], path)
  }
}

const signUp = (t: any) => { t.meta.trackCompleteRegistration(); t.google.trackGoogleSignUp(); t.finish() }
const SIGN_UP = ['google sign_up', 'meta CompleteRegistration']
const waiting = (store: any) => JSON.parse(store.gg_ad_events || '[]').length
/** Later visits never report it again. */
async function never(store: any) {
  assert.equal(waiting(store), 0)
  for (const path of ['/', '/access', BACK, '/signin']) assert.deepEqual((await open(path, { store })).reported, [], path)
}

// Sign-up on /signup: at once.
let store: any = {}
t = await open('/signup', { store })
signUp(t)
assert.deepEqual([t.reported.sort(), waiting(store)], [SIGN_UP, 0], 'sent now, nothing kept')
t.go('/premium'); t.go('/signup') // and the back button
assert.deepEqual(t.reported, SIGN_UP)
await never(store)

// Sign-up by the emailed link: on the next ad page, in the same tab...
store = {}
t = await open('/auth/magic-link?token=a', { store })
signUp(t); t.go('/account/areas')
assert.deepEqual([t.reported, t.has(), waiting(store)], [[], NONE, 2])
t.go('/signup')
assert.deepEqual(t.reported.sort(), SIGN_UP)
await never(store)
// ...or on a later visit.
store = {}
signUp(await open('/auth/magic-link?token=a', { store }))
assert.deepEqual((await open('/access', { store })).reported, [])
assert.deepEqual((await open('/signin', { store })).reported.sort(), SIGN_UP)
await never(store)

// The scripts ran, the tab went to another page and came back to sign up: they
// stay off, and the sign-up is counted on the way back from Stripe.
store = {}
t = await open('/', { store })
t.go('/tutorials'); t.go('/signup')
signUp(t)
assert.deepEqual([t.reported, t.w.ggAdStop, waiting(store)], [[], 1, 2])
assert.deepEqual((await open(BACK, { store })).reported.sort(), SIGN_UP)
await never(store)

// Trial and purchase, on the page Stripe returns to. Reloading does not repeat them.
const facts = { session_id: 'cs_1', value: 49.5, currency: 'USD' }
for (const [result, event] of [[{ ...facts, paid: false, free_trial: true, value: 0 }, 'google start_trial'], [{ ...facts, paid: true }, 'google purchase cs_1 49.5 USD']] as const) {
  store = customer()
  t = await open(BACK, { store })
  t.google.trackCheckoutResult(result); t.google.trackCheckoutResult(result); t.finish()
  assert.deepEqual([t.reported, waiting(store)], [[event], 0], 'sent now, nothing kept')
  t.go('/access'); t.go(BACK); t.google.trackCheckoutResult(result); t.finish() // back button
  assert.deepEqual(t.reported, [event])
  t = await open(BACK, { store })
  t.google.trackCheckoutResult(result); t.finish()
  assert.deepEqual(t.reported, [])
  await never(store)

  // Off to the map before Google's script was ready: counted on the next ad page.
  store = customer()
  t = await open(BACK, { store, scripts: false })
  t.google.trackCheckoutResult(result); t.go('/access'); t.run()
  assert.deepEqual([t.reported, waiting(store)], [[], 1])
  assert.deepEqual((await open('/', { store })).reported, [event])
  await never(store)
}
// Neither paid nor a trial: nothing.
t = await open(BACK)
t.google.trackCheckoutResult({ ...facts, paid: false, value: 0 }); t.finish()
assert.deepEqual(t.reported, [])

// Meta's script still loading at sign-up: sent when it is there, once.
store = {}
t = await open('/signup', { store, scripts: false })
signUp(t)
assert.deepEqual(t.reported, [])
t.run(); t.go('/premium')
assert.deepEqual(t.reported.sort(), SIGN_UP)
await never(store)

// A browser that refuses storage still counts it once.
t = await open('/auth/magic-link?token=a', { blocked: true })
signUp(t); t.go('/signup'); t.go('/premium')
assert.deepEqual(t.reported.sort(), SIGN_UP)

// Google's no-script frame follows the same list.
assert.ok(readFileSync(new URL('../components/GoogleTagManagerNoScript.tsx', import.meta.url), 'utf8').includes('!AD_PAGES.includes(pathname)) return null'))
console.log('PASS ad events')

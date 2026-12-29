// No ad tag (Google, Meta, TikTok) gets a secret, a page's ?query, or anything
// from staff. Run: node src/lib/adPrivacy.test.mts
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import vm from 'node:vm'

registerHooks({
  resolve: (spec, ctx, next) => next(spec.startsWith('@/lib/') ? new URL(`./${spec.slice(6)}.ts`, import.meta.url).href : spec, ctx),
})
const { SECRET_PAGES, AD_TAGS_OFF_JS, adTagsOff, onAdPage, adPageReady } = await import('./internalVisitor.ts')
const { AD_GUARD_JS } = await import('./adGuard.ts')

// Every page that reads a secret from its address is on the list, and nothing else is.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const pages = execSync('git ls-files src/app', { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('/page.tsx') && !f.startsWith('src/app/admin/'))
const secret = pages.filter((f) => /(?:[pP]arams|[pP]arams\(\)|\.search\))\??\.get\('(token|t|code|email|access_token|refresh_token)'\)/.test(read(`../../${f}`)))
  .map((f) => f.slice('src/app'.length, -'/page.tsx'.length))
assert.deepEqual(secret.sort(), [...SECRET_PAGES].sort())
// The same pages have the stricter Referrer-Policy (the later rule wins).
process.env.NEXT_PUBLIC_API_URL ??= ''
const { createRequire } = await import('node:module')
const headers = await createRequire(import.meta.url)('../../next.config.js').headers()
assert.equal(headers[0].source, '/:path*')
assert.deepEqual(headers.slice(1).map((h: any) => h.source).sort(), [...SECRET_PAGES].sort())
for (const h of headers.slice(1)) assert.deepEqual(h.headers, [{ key: 'Referrer-Policy', value: 'strict-origin' }])

/** A browser with the guard on; `sent` = what really left. */
function browser(address: string, storage: Record<string, string> = {}, gpc = false) {
  const sent: { how: string; url: string; body?: any }[] = []
  const src = (how: string) => class {
    get src() { return '' }
    set src(url: string) { sent.push({ how, url }) }
  }
  const w: any = {
    location: new URL(address), URL, URLSearchParams, FormData, Response, Request, JSON, RegExp, Object, String, Promise,
    localStorage: { getItem: (k: string) => storage[k] ?? null, setItem: (k: string, v: string) => { storage[k] = v } },
    navigator: { globalPrivacyControl: gpc, sendBeacon: (url: string, body: any) => { sent.push({ how: 'beacon', url, body }); return true } },
    fetch: async (url: any, o: any) => { sent.push({ how: 'fetch', url: url.url ?? url, body: o?.body }); return new Response('') },
    XMLHttpRequest: class { u = ''; open(_m: string, u: string) { this.u = u } send(body: any) { sent.push({ how: 'xhr', url: this.u, body }) } },
    HTMLImageElement: src('image'), HTMLScriptElement: src('script'), HTMLIFrameElement: src('iframe'),
    HTMLFormElement: class { elements: any[] = []; action = ''; getAttribute() { return this.action } submit() { sent.push({ how: 'form', url: this.action, body: this.elements.map((e) => e.value).join('&') }) } },
  }
  w.window = w
  vm.runInNewContext(AD_GUARD_JS, w)
  const say = (page: string) => {
    const e = encodeURIComponent
    new w.HTMLImageElement().src = `https://www.facebook.com/tr/?id=1&ev=PageView&dl=${e(page)}&rl=${e(page)}&ts=5`
    new w.HTMLScriptElement().src = `https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/?url=${e(page)}&ref=${e(page)}&data=${e(e(page))}&tiba=x`
    w.navigator.sendBeacon('https://www.google-analytics.com/g/collect?v=2', `dl=${e(page)}&en=page_view`)
    w.fetch(`https://www.google.com/ccm/collect?en=page_view&dl=${e(page)}&auid=7`, { method: 'POST' })
    const x = new w.XMLHttpRequest(); x.open('POST', 'https://www.facebook.com/tr/'); x.send(new URLSearchParams({ dl: page, ev: 'x' }))
    const d = new FormData(); d.append('dl', page); w.navigator.sendBeacon('https://www.facebook.com/tr/', d)
    const f = new w.HTMLFormElement(); f.action = 'https://www.facebook.com/tr/'; f.elements = [{ value: page }]; f.submit()
    const user = { anonymous_id: 'a1', auto_email: 'HASH', auto_phone_number: 'HASHP', auto_zip_code: 'ADDRESS', auto_city: 'ADDRESS' }
    for (const event of ['Pageview', 'EnrichAM', 'ClickButton', undefined]) {
      w.navigator.sendBeacon('https://analytics.tiktok.com/api/v2/pixel', JSON.stringify({ event, context: { user, page: { url: page, referrer: page } }, properties: { x: 1 } }))
    }
  }
  return { w, sent, say }
}
const text = (s: any) => s.url + ' ' + (s.body instanceof FormData ? [...s.body.values()].join(' ') : String(s.body ?? ''))

// Ordinary page: the address without ?query and #hash, everything else kept.
for (const page of ['https://www.groundgoat.com/access?focusLat=SECRET&b=SECRET#SECRET', 'https://groundgoat.com/#SECRET', 'https://www.groundgoat.com?x=SECRET']) {
  const b = browser(page)
  b.say(page)
  assert.equal(b.sent.length, page.includes('/access') ? 7 : 9) // no TikTok on the map
  for (const s of b.sent) { assert.ok(!text(s).includes('SECRET'), text(s)); assert.ok(text(s).includes('groundgoat.com'), text(s)) }
  assert.ok(b.sent[0].url.endsWith('&ts=5') && b.sent[1].url.endsWith('&tiba=x') && b.sent[3].url.endsWith('&auid=7'))
}
// TikTok: page views and hashed email / phone, never an address or a click.
const t = browser('https://www.groundgoat.com/premium?ttclid=1')
t.say('https://www.groundgoat.com/premium?ttclid=1')
const tiktok = t.sent.filter((s) => s.url.includes('tiktok')).map((s) => JSON.parse(s.body))
const sentUser = { user: { anonymous_id: 'a1', auto_email: 'HASH', auto_phone_number: 'HASHP' }, page: { url: 'https://www.groundgoat.com/premium', referrer: 'https://www.groundgoat.com/premium' } }
assert.deepEqual(tiktok, ['Pageview', 'EnrichAM'].map((event) => ({ event, context: sentUser, properties: {} })))
t.sent.length = 0
t.w.navigator.sendBeacon('https://analytics.tiktok.com/api/v2/pixel', new Uint8Array(3))
assert.equal(t.sent.length, 0, 'unreadable: not sent')

// Moving on to a product page in the same tab: TikTok gets nothing there.
for (const page of ['/account', '/account/subscription', '/contact', '/access', '/map-portfolio', '/configure-map', '/admin']) {
  t.w.location = new URL(page, 'https://www.groundgoat.com')
  t.say(t.w.location.href)
  assert.ok(!t.sent.some((s) => s.url.includes('tiktok')), page)
}
t.w.location = new URL('https://www.groundgoat.com/premium'); t.w.ggTikTokStop = 1
t.say(t.w.location.href)
assert.ok(!t.sent.some((s) => s.url.includes('tiktok')), 'back from a product page')

// Nothing at all from a secret page, staff, /admin or GPC.
const none: [string, Record<string, string>?, boolean?][] = [
  ...SECRET_PAGES.flatMap((p) => [[`https://www.groundgoat.com${p}?t=1`], [`https://www.groundgoat.com${p}/`]] as [string][]),
  ['https://www.groundgoat.com/anything?x=1&token=a'], ['https://www.groundgoat.com/?code=a'], ['https://www.groundgoat.com/signup?email=a%40b.com'],
  ['https://www.groundgoat.com/admin/users'], ['https://www.groundgoat.com/', { gg_internal: '1' }],
  ['https://www.groundgoat.com/', { user: '{"account_type":"groundgoat_sales"}' }], ['https://www.groundgoat.com/', {}, true],
]
for (const [address, storage, gpc] of none) {
  const b = browser(address, storage, gpc)
  b.say(address)
  assert.equal(b.sent.length, 0, address)
  // The page's own rule gives the same answer as the <head> one.
  Object.assign(globalThis, { window: b.w, localStorage: b.w.localStorage })
  Object.defineProperty(globalThis, 'navigator', { value: b.w.navigator, configurable: true })
  assert.equal(adTagsOff(), true, address)
  assert.equal(vm.runInNewContext(`(function(){${AD_TAGS_OFF_JS}return gi})()`, b.w), true, address)
}
// Staff sign in on an open tab: it stops without a reload.
const store: Record<string, string> = {}
const open = browser('https://www.groundgoat.com/premium', store)
open.say('https://www.groundgoat.com/')
assert.equal(open.sent.length, 9)
store.user = '{"account_type":"groundgoat_admin"}'
open.say('https://www.groundgoat.com/admin/users')
assert.equal(open.sent.length, 9)

// Other hosts are left alone, our API and the map included.
const o = browser('https://www.groundgoat.com/auth/magic-link?token=a')
const link = 'https://www.groundgoat.com/access?listing=5'
for (const url of ['https://api.groundgoat.com/api/x?u=' + link, 'https://tiles.groundgoat.com/', 'https://js.stripe.com/v3', 'https://www.google.com/maps/dir/?api=1']) {
  await o.w.fetch(url, { body: link })
  assert.deepEqual(o.sent.pop(), { how: 'fetch', url, body: link })
}

// A sign-up finished on the magic-link page is counted once, on the next page.
const g = globalThis as any
g.window = { location: { pathname: '/auth/magic-link', search: '?token=a' } }
g.localStorage = { getItem: () => null, setItem() {} }
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
let counted = 0
onAdPage(() => { counted++ }); adPageReady()
assert.equal(counted, 0)
g.window.location = { pathname: '/account/areas', search: '' }
adPageReady(); adPageReady()
assert.equal(counted, 1)
assert.ok(read('../components/AdClickCapture.tsx').includes('adPageReady()'))
// Every tag asks the shared rule; the guard is the first thing in the Google snippet.
for (const f of ['metaPixel.ts', 'tiktokPixel.ts', 'googleTags.ts']) assert.ok(/\|\| (?:adTagsOff|tikTokOff)\(\)\) return/.test(read(`./${f}`)), f)
assert.ok(read('../components/GoogleTagManager.tsx').includes('const GTM_HEAD_SNIPPET = `${AD_GUARD_JS}'))
console.log('PASS ad privacy')

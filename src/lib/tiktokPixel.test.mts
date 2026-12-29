// The TikTok pixel follows the Meta one's rules and runs only on marketing
// pages, sign-in and sign-up; the legal pages name no ad company. Run: node src/lib/tiktokPixel.test.mts
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

// The pixel files import '@/lib/…', which plain node does not know.
registerHooks({
  resolve: (spec, ctx, next) => next(spec.startsWith('@/lib/') ? new URL(`./${spec.slice(6)}.ts`, import.meta.url).href : spec, ctx),
})

type Case = { path?: string; search?: string; user?: unknown; mark?: string; gpc?: boolean; sandbox?: boolean }
let fresh = 0
/** Two page views in a new browser; the scripts asked for and what was queued. */
async function visit(c: Case) {
  const store: Record<string, string> = {}
  if (c.user) store.user = JSON.stringify(c.user)
  if (c.mark) store.gg_internal = c.mark
  const scripts: string[] = []
  const win: any = { location: { pathname: c.path ?? '/', search: c.search ?? '' } }
  const set = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true })
  set('window', win)
  set('navigator', { globalPrivacyControl: c.gpc })
  set('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v } })
  set('document', { createElement: () => ({}), head: { appendChild: (s: any) => { scripts.push(s.src) } } })
  process.env.NEXT_PUBLIC_IS_SANDBOX = c.sandbox ? 'true' : 'false'
  fresh++
  const { trackMetaPageView } = await import(`./metaPixel.ts?${fresh}`)
  const { trackTikTokPageView } = await import(`./tiktokPixel.ts?${fresh}`)
  for (let i = 0; i < 2; i++) { trackMetaPageView(); trackTikTokPageView() }
  return { scripts, ttq: win.ttq, meta: scripts.some((s) => s.includes('facebook')), tiktok: scripts.some((s) => s.includes('tiktok')) }
}

// [who, where, Meta loads, TikTok loads]. Google and every page: adEvents.test.mts.
const cases: [string, Case, boolean, boolean?][] = [
  ['visitor', { path: '/premium' }, true, true],
  ['home', {}, true, true],
  ['sign-in', { path: '/signin' }, true, true],
  ['sign-up', { path: '/signup' }, true, true],
  ['contact', { path: '/contact' }, false],
  ['signed-in subscriber', { path: '/access', user: { account_type: 'individual', email: 'a@b.com' } }, false],
  ['firm admin', { path: '/account', user: { account_type: 'firm_admin', email: 'a@b.com' } }, false],
  ['back from Stripe', { path: '/account', search: '?subscription=success&session_id=cs_1' }, true],
  ['staff page', { path: '/admin/users' }, false],
  ['admin', { path: '/premium', user: { account_type: 'groundgoat_admin' } }, false],
  ['sales', { path: '/premium', user: { account_type: 'groundgoat_sales' } }, false],
  ['our email', { path: '/premium', user: { account_type: 'individual', email: 'x@groundgoat.com' } }, false],
  ['staff browser, signed out', { path: '/premium', mark: '1' }, false],
  ['Global Privacy Control', { path: '/premium', gpc: true }, false],
  ['sign-in link', { path: '/auth/magic-link', search: '?token=x' }, false],
  ['sandbox site', { path: '/premium', sandbox: true }, false],
]
for (const [name, c, meta, tiktok = false] of cases) {
  const r = await visit(c)
  assert.equal(r.tiktok, tiktok, `${name}: TikTok`)
  assert.equal(r.meta, meta, `${name}: Meta`)
  if (!tiktok) assert.equal(r.ttq, undefined, `${name}: nothing set up`)
}

// Loaded once with our pixel id; one page view per page.
const { scripts, ttq } = await visit({ path: '/premium' })
assert.deepEqual(scripts.filter((s) => s.includes('tiktok')),
  ['https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=DCPFLAJC77U2DH3IAIJ0&lib=ttq'])
assert.deepEqual([...ttq], [['page'], ['page']])

// Drawn once for the whole site, beside Meta, with the same page rule.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const layout = read('../app/layout.tsx')
assert.ok(layout.includes('<MetaPixel />') && layout.includes('<TikTokPixel />'))
const code = (p: string) => read(p).replace(/\/\*\*[\s\S]*?\*\//, '')
assert.equal(code('../components/TikTokPixel.tsx').replaceAll('TikTok', 'Meta').replaceAll('tiktok', 'meta'), code('../components/MetaPixel.tsx'))
const csp = read('../../next.config.js')
assert.ok(/"script-src [^"]*https:\/\/analytics\.tiktok\.com/.test(csp) && csp.includes("  'https://analytics.tiktok.com',"))

// Every page of the site, from src/app: only these ten have ad tags. A new page
// has none until it is put on the list here and in internalVisitor.ts.
const { AD_PAGES, tikTokOff } = await import('./internalVisitor.ts')
const { adPageReady } = await import('./adEvents.ts')
const routes = execSync('git ls-files src/app', { encoding: 'utf8' }).split('\n').filter((f) => f.endsWith('/page.tsx'))
  .map((f) => f.slice('src/app'.length, -'/page.tsx'.length) || '/')
assert.ok(routes.length > 70 && routes.includes('/access') && routes.includes('/account/team'))
const allowed = ['/', '/basic', '/expo-awards', '/image-gallery', '/management-firm', '/premium', '/privacy', '/signin', '/signup', '/terms']
assert.deepEqual([...AD_PAGES].sort(), allowed)
for (const path of [...routes, '/some-new-page']) {
  const r = await visit({ path })
  assert.deepEqual([r.tiktok, r.meta], [allowed.includes(path), allowed.includes(path)], path)
}
// Moved on inside the tab: stopped, and still stopped back on a marketing page.
const tab = await visit({ path: '/premium' })
assert.equal(tikTokOff(), false)
;(globalThis as any).window.location.pathname = '/access'; adPageReady()
;(globalThis as any).window.location.pathname = '/premium'; adPageReady()
assert.equal(tikTokOff(), true)
assert.ok(tab.tiktok)
for (const f of ['./tiktokPixel.ts', '../components/TikTokPixel.tsx']) assert.ok(!/\.identify\(/.test(read(f)), f)

// The legal pages name no advertising or social company (owner 12/29).
for (const page of ['privacy', 'terms']) {
  assert.ok(!/\b(Google (Ads|Tag|and|Analytics)|Meta|Facebook|Instagram|TikTok|gclid|adssettings)\b/.test(read(`../app/${page}/page.tsx`)), page)
}
assert.ok(read('../app/privacy/page.tsx').includes('When you sign in, create an account, start a free trial, or subscribe, we may tell our advertising and analytics partners'))
console.log('PASS TikTok pixel')

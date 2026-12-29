// The TikTok pixel loads under exactly the same rules as the Meta one, and
// the Privacy Policy names every ad partner. Run: node src/lib/tiktokPixel.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

// The pixel files import '@/lib/…', which plain node does not know.
registerHooks({
  resolve: (spec, ctx, next) => next(spec.startsWith('@/lib/') ? new URL(`./${spec.slice(6)}.ts`, import.meta.url).href : spec, ctx),
})

type Case = { path?: string; user?: unknown; mark?: string; gpc?: boolean; sandbox?: boolean }
let fresh = 0
/** Two page views in a new browser; the scripts asked for and what was queued. */
async function visit(c: Case) {
  const store: Record<string, string> = {}
  if (c.user) store.user = JSON.stringify(c.user)
  if (c.mark) store.gg_internal = c.mark
  const scripts: string[] = []
  const win: any = { location: { pathname: c.path ?? '/' } }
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

const cases: [string, Case, boolean][] = [
  ['visitor', {}, true],
  ['signed-in subscriber', { path: '/access', user: { account_type: 'individual', email: 'a@b.com' } }, true],
  ['firm admin', { path: '/account', user: { account_type: 'firm_admin', email: 'a@b.com' } }, true],
  ['staff page', { path: '/admin/users' }, false],
  ['admin', { user: { account_type: 'groundgoat_admin' } }, false],
  ['sales', { user: { account_type: 'groundgoat_sales' } }, false],
  ['our email', { user: { account_type: 'individual', email: 'x@groundgoat.com' } }, false],
  ['staff browser, signed out', { mark: '1' }, false],
  ['Global Privacy Control', { gpc: true }, false],
  ['sandbox site', { sandbox: true }, false],
]
for (const [name, c, loads] of cases) {
  const r = await visit(c)
  assert.equal(r.tiktok, loads, `${name}: TikTok`)
  assert.equal(r.meta, r.tiktok, `${name}: same as Meta`)
  if (!loads) assert.equal(r.ttq, undefined, `${name}: nothing set up`)
}

// Loaded once with our pixel id; page views only.
const { scripts, ttq } = await visit({})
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

// The policy never names Google and Meta without TikTok.
const policy = read('../app/privacy/page.tsx').replace(/<[^>]+>/g, '')
assert.ok(policy.includes('the Meta (Facebook/Instagram) Pixel, and the TikTok Pixel run on our website'))
assert.ok(policy.includes('Advertising partners (Google, Meta, and TikTok)'))
assert.ok(policy.includes('does not load Google, Meta, or TikTok advertising tags'))
for (const sentence of policy.split(/(?<=\.)\s/)) {
  if (/\bMeta\b/.test(sentence)) assert.ok(/Google/.test(sentence) && /TikTok/.test(sentence), sentence)
}
console.log('PASS TikTok pixel')

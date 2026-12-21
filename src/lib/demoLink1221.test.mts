// "Schedule a demo" on the Management Firm page (owner 12/21).
// Run: node src/lib/demoLink1221.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEMO_BOOKING_URL } from './links.ts'
import { funnelRequest, FUNNEL_EVENTS } from './funnelEvent.ts'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const API = 'https://api.example'

// One place for the booking link.
assert.equal(DEMO_BOOKING_URL, 'https://calendly.com/jmurphy-groundgoat/30min')
assert.ok(!/calendly\.com/.test(read('../components/PlanLanding.tsx')), 'the page uses the constant, not its own copy')

// The click lands in our own funnel log, signed in or not, with the page.
assert.ok((FUNNEL_EVENTS as readonly string[]).includes('demo_link_clicked'))
const anon = funnelRequest(API, 'demo_link_clicked', { token: null, detail: 'management-firm top' })!
assert.equal(anon.url, `${API}/api/signup-events/anon`)
assert.deepEqual(JSON.parse(anon.init.body), { event: 'demo_link_clicked', platform: 'web', detail: 'management-firm top' })
const signedIn = funnelRequest(API, 'demo_link_clicked', { token: 'jwt', detail: 'management-firm price' })!
assert.equal(signedIn.url, `${API}/api/signup-events`)
assert.equal(signedIn.init.headers.Authorization, 'Bearer jwt')

// The page: a plain new-tab link (no Calendly script), firm page only, top
// and price area, logged with the page name, never waited on.
const landing = read('../components/PlanLanding.tsx')
assert.ok(landing.includes('href={DEMO_BOOKING_URL}'))
assert.ok(landing.includes('target="_blank"'))
assert.ok(/rel="noopener[^"]*"/.test(landing))
assert.ok(landing.includes('(opens in a new tab)'), 'screen readers hear it opens a new tab')
assert.ok(landing.includes('Schedule a demo'))
assert.ok(landing.includes("funnelEvent(API_URL, 'demo_link_clicked', { detail: `${page} ${spot}` })"))
assert.ok(!/await funnelEvent\(/.test(landing))
assert.equal((landing.match(/<DemoLink page=\{c\.slug\}/g) || []).length, 2, 'top + price area')
assert.equal((landing.match(/\{isFirm && \(\s*<div[^>]*>\s*(<p[^>]*>[^<]*<\/p>\s*)?<DemoLink/g) || []).length, 2, 'only on the firm page')
assert.ok(!/<script[^>]*calendly|assets\.calendly\.com/i.test(landing), 'no third-party script')
// Solid gray secondary; Start Subscription stays the pink primary.
assert.ok(/className="btn-solid-secondary [^"]*focus-visible:ring-2/.test(landing))
assert.ok(landing.includes('btn-primary inline-flex'))
assert.ok(landing.includes('Nothing is charged for 30 days · {billedLine} · Cancel anytime'))

console.log('demoLink1221: all passed')

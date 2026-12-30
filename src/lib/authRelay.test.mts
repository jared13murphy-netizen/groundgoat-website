// Run: node src/lib/authRelay.test.mts
// The website's own route to our server (12/23): what may go through it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  relayTarget, relayUpstream, relaySitePath, relaySegments, relayPathAllowed, relayLimits, relayRequestHeaders, relayResponseHeaders,
  relayLocation, relayEnter, relayLeave, RELAY_PATHS, RELAY_PREFIX, RELAY_MAX_BODY, RELAY_AREAS,
  RELAY_CLOSED_AREAS, RELAY_DATA_MAX_BODY, RELAY_UPLOAD_MAX_BODY, RELAY_MAX_INFLIGHT, RELAY_MAX_UPLOADS,
} from './authRelay.ts'
import { SITE_API_PREFIX, siteUrl } from './apiReach.ts'

const H = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null })

// ---- the sign-in steps keep their one method each ------------------------------
{
  assert.equal(SITE_API_PREFIX, RELAY_PREFIX)
  assert.equal(siteUrl('https://www.x', '/api/auth/login'), 'https://www.x/api/relay/auth/login')
  assert.equal(relayTarget(['auth', 'login'], 'POST'), '/api/auth/login')
  assert.equal(relayTarget(['auth', 'forgot-password'], 'post'), '/api/auth/forgot-password')
  assert.equal(relayTarget(['auth', 'reset-password', 'check'], 'GET'), '/api/auth/reset-password/check')
  assert.equal(relayTarget(['auth', 'me'], 'GET'), '/api/auth/me')
  assert.equal(relayTarget(['signup-events', 'anon'], 'POST'), '/api/signup-events/anon')
  for (const p of Object.keys(RELAY_PATHS)) assert.ok(relayTarget(p.split('/'), RELAY_PATHS[p]), p)
  assert.equal(relayTarget(['auth', 'login'], 'GET'), null)
  assert.equal(relayTarget(['auth', 'me'], 'POST'), null)
  assert.equal(RELAY_MAX_BODY, 65536)
}

// ---- the whole signed-in website goes through ----------------------------------
{
  const ok: Array<[string, string]> = [
    ['GET', 'listings'], ['GET', 'listings/upcoming/auctions'], ['GET', 'listings/123e4567-e89b-12d3-a456-426614174000'],
    ['GET', 'map/tracts'], ['POST', 'map/chat-filter'], ['GET', 'map/parcel-sale-dots'], ['POST', 'map/basemap-session'],
    ['GET', 'regrid/config'], ['GET', 'regrid/parcel'], ['GET', 'regrid/tile/14/4000/6000.mvt'],
    ['GET', 'tiles/soils/12/1/2.mvt'], ['POST', 'reports/jobs'], ['GET', 'reports/jobs/abc/download'],
    ['GET', 'watchlist'], ['POST', 'watchlist/abc'], ['DELETE', 'watchlist/abc'],
    ['GET', 'tracts/abc/image'], ['GET', 'card-image/parcel/abc'], ['GET', 'comparables/parcel/abc'],
    ['POST', 'auth/refresh'], ['POST', 'auth/register'], ['PUT', 'auth/profile'], ['PATCH', 'notes/1'],
    ['POST', 'mailings/quote'], ['GET', 'subscriptions'], ['POST', 'subscriptions/checkout'],
    ['GET', 'firms/admin-contact'], ['HEAD', 'tracts/abc/image'], ['POST', 'analytics/visit'],
    // Saved Explore map switches (owner 12/24)
    ['GET', 'users/me/map-settings/web'], ['PUT', 'users/me/map-settings/web'],
  ]
  for (const [m, p] of ok) {
    assert.equal(relayTarget(p.split('/'), m), `/api/${p}`, `${m} ${p}`)
    assert.equal(relayPathAllowed(`/api/${p}`, m), true, `${m} ${p}`)
  }
  // parts are re-encoded, never trusted as written
  assert.equal(relayTarget(['card-image', 'parcel', 'a b&c=d'], 'GET'), '/api/card-image/parcel/a%20b%26c%3Dd')
  assert.equal(relayTarget(['health'], 'GET'), '/health')
  assert.equal(relayTarget(['health'], 'POST'), null)
  assert.equal(relayTarget(['health', 'x'], 'GET'), null)
  assert.equal(relayPathAllowed('/api/health', 'GET'), false)
}

// ---- never webhook, timed-job, machine or unknown paths; never an open proxy -----
{
  // staff screens go the same way as everyone (our server checks the token and role as before)
  for (const p of ['admin/users', 'admin/command-center/overview', 'staging/1', 'companies', 'scraper/run', 'nightly/x']) {
    assert.equal(relayTarget(p.split('/'), 'GET'), `/api/${p}`)
  }
  const refused = [
    'webhooks/stripe', 'webhooks/apple', 'cron/private-treaty-check', 'sync', 'finance/qbo/callback', 'finance/overview',
    'dashboard/stats', 'mobile/crash-report', 'ads/google-conversions.csv', 'v2/usage',
    'relay/auth/me', 'scraper-proxy/x', '3d-viewer',
    // a machine name anywhere in an open area
    'firms/webhook', 'listings/internal/x', 'map/cron/x', 'subscriptions/webhooks/stripe', 'admin/cron/run',
    'admin/CRON/run', 'auth/google/callback',
    // unknown areas are closed until added on purpose
    'brand-new-area/x', 'internal/ws-relay', 'static/x.html', 'docs', 'openapi.json',
  ]
  for (const p of refused) {
    for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
      assert.equal(relayTarget(p.split('/'), m), null, `${m} ${p}`)
      assert.equal(relayPathAllowed(`/api/${p}`, m), false, `${m} ${p}`)
    }
  }
  // tricks with the path
  for (const segs of [[], ['auth', ''], ['auth', '..', 'admin'], ['listings', '.'], ['listings', 'a/b'],
    ['listings', 'a\\b'], ['listings', 'x?y=1'], ['listings', 'x#y'], ['listings', 'a\u0000b'], ['listings', 'a\nb'],
    ['..', 'admin'], ['listings', 'x'.repeat(2100)]]) {
    assert.equal(relayTarget(segs, 'GET'), null, JSON.stringify(segs).slice(0, 60))
  }
  assert.equal(relayTarget(undefined, 'GET'), null)
  for (const m of ['OPTIONS', 'TRACE', 'CONNECT', '', 'get listings']) assert.equal(relayTarget(['listings'], m), null, m)
  // no area is both open and closed
  for (const a of RELAY_AREAS) assert.equal(RELAY_CLOSED_AREAS.has(a), false, a)
  for (const a of ['webhooks', 'cron', 'sync', 'internal']) assert.equal(RELAY_AREAS.has(a), false, a)

  // the URL path the route handler is given -> decoded parts
  assert.deepEqual(relaySegments('/api/relay/auth/me'), ['auth', 'me'])
  assert.deepEqual(relaySegments('/api/relay/card-image/parcel/a%20b'), ['card-image', 'parcel', 'a b'])
  assert.equal(relaySegments('/api/relay/listings/..%2Fadmin'), null)   // an encoded slash
  assert.equal(relaySegments('/api/relay/listings/%2e%2e/admin'), null) // encoded dots
  assert.equal(relaySegments('/api/relay/listings//x'), null)
  assert.equal(relaySegments('/api/relay/listings/'), null)
  assert.equal(relaySegments('/api/relay/listings/%E0%A4%A'), null)     // broken encoding
  assert.equal(relaySegments('/api/relay'), null)
  assert.equal(relaySegments('/api/other/auth/me'), null)
  assert.equal(relayTarget(relaySegments('/api/relay/cron%2Frun') ?? undefined, 'GET'), null)
  assert.equal(relayTarget(relaySegments('/api/relay/%63ron/run') ?? undefined, 'GET'), null) // "cron" spelled in escapes
}

// ---- map tile files: exactly this shape, read-only -------------------------------
{
  assert.deepEqual(relayUpstream(['ptiles', 'il', '14', '4200', '6200.mvt'], 'GET'), { host: 'api', path: '/ptiles/il/14/4200/6200.mvt' })
  assert.deepEqual(relayUpstream(['ptiles', 'il-v12', '14', '4200', '6200.mvt'], 'HEAD'), { host: 'api', path: '/ptiles/il-v12/14/4200/6200.mvt' })
  assert.deepEqual(relayUpstream(['auth', 'me'], 'GET'), { host: 'api', path: '/api/auth/me' })
  assert.deepEqual(relayUpstream(['health'], 'GET'), { host: 'api', path: '/health' })
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(relayUpstream(['ptiles', 'il', '14', '4200', '6200.mvt'], m), null)
  for (const segs of [['ptiles'], ['ptiles', 'il'], ['ptiles', 'IL', '1', '2', '3.mvt'], ['ptiles', 'il', '1', '2', '3.png'],
    ['ptiles', 'il', '1', '2', '3.mvt', 'x'], ['ptiles', '..', '1', '2', '3.mvt'], ['ptiles', 'il', '-1', '2', '3.mvt'],
    ['t'], ['t', 'tiles', 'x.pmtiles'], ['t', 'index'], ['t', 'api', 'admin', 'users'], []]) {
    assert.equal(relayUpstream(segs, 'GET'), null, segs.join('/'))
  }
  assert.equal(relayUpstream(undefined, 'GET'), null)
  // the browser's side of the same rule
  assert.equal(relaySitePath('api', '/api/listings/x', 'GET'), '/api/relay/listings/x')
  assert.equal(relaySitePath('api', '/api/admin/users', 'GET'), '/api/relay/admin/users')
  assert.equal(relaySitePath('api', '/ptiles/il/14/1/2.mvt', 'GET'), '/api/relay/ptiles/il/14/1/2.mvt')
  for (const [h, p] of [['api', '/api/webhooks/stripe'], ['api', '/api/ptiles/il/14/1/2.mvt'], ['api', '/api/health'],
    ['api', '/health'], ['api', '/static/x.html'], ['api', '/ws/listings'], ['api', '/ptiles/il/14/1/2.mvt/x'],
    ['tiles', '/api/auth/me'], ['tiles', '/ptiles/il/14/1/2.mvt'], ['tiles', '/tiles/highways.pmtiles']] as const) {
    assert.equal(relaySitePath(h, p, 'GET'), null, `${h} ${p}`)
  }
  // what the browser builds always resolves back to the same place on the server
  for (const p of ['/api/map/tracts', '/ptiles/il/14/1/2.mvt', '/api/card-image/parcel/a b']) {
    const up = relayUpstream(relaySegments(relaySitePath('api', p, 'GET')!)!, 'GET')
    assert.deepEqual(up, { host: 'api', path: p.replace(' ', '%20') })
  }
  assert.deepEqual(relayLimits('/ptiles/il/14/1/2.mvt', 'GET', null), { kind: 'tile', maxBody: 0, timeoutMs: 20000 })
}

// ---- limits by kind -------------------------------------------------------------
{
  assert.deepEqual(relayLimits('/api/auth/login', 'POST', 'application/json'), { kind: 'signin', maxBody: 65536, timeoutMs: 15000 })
  assert.equal(relayLimits('/health', 'GET', null).kind, 'signin')
  assert.equal(relayLimits('/api/tiles/soils/1/2/3.mvt', 'GET', null).kind, 'tile')
  assert.equal(relayLimits('/api/regrid/tile/1/2/3.mvt', 'GET', null).kind, 'tile')
  assert.equal(relayLimits('/api/card-image/parcel/x', 'GET', null).kind, 'tile')
  const data = relayLimits('/api/reports/jobs', 'POST', 'application/json; charset=utf-8')
  assert.deepEqual(data, { kind: 'data', maxBody: RELAY_DATA_MAX_BODY, timeoutMs: 300000 })
  assert.equal(relayLimits('/api/listings', 'GET', null).kind, 'data')
  assert.equal(relayLimits('/api/analytics/visit', 'POST', 'text/plain').kind, 'data')
  const up = relayLimits('/api/notes/1/photos', 'POST', 'multipart/form-data; boundary=x')
  assert.deepEqual(up, { kind: 'upload', maxBody: RELAY_UPLOAD_MAX_BODY, timeoutMs: 300000 })
  assert.equal(relayLimits('/api/firm/logo', 'PUT', 'image/png').kind, 'upload')
  // a picture sent as text inside JSON (firm logo up to 5 MB = ~7 MB of JSON, map pictures, drawn boundaries)
  assert.deepEqual(relayLimits('/api/firm/logo', 'PUT', 'application/json', '7000000'),
    { kind: 'upload', maxBody: RELAY_UPLOAD_MAX_BODY, timeoutMs: 300000 })
  assert.equal(relayLimits('/api/firm/logo', 'PUT', 'application/json', String(RELAY_DATA_MAX_BODY)).kind, 'data')
  assert.equal(relayLimits('/api/admin/staging/1', 'POST', 'application/json', 30 * 1024 * 1024).kind, 'upload')
  assert.equal(relayLimits('/api/listings', 'GET', null, '9000000').kind, 'data')            // a read has no body
  assert.equal(relayLimits('/api/auth/login', 'POST', 'application/json', '9000000').kind, 'signin')  // sign-in steps stay small
  assert.ok(RELAY_UPLOAD_MAX_BODY >= 8 * 1024 * 1024)
}

// ---- how many at once ------------------------------------------------------------
{
  const g = { total: 0, uploads: 0 }
  for (let i = 0; i < RELAY_MAX_UPLOADS; i++) assert.equal(relayEnter(g, 'upload'), true)
  assert.equal(relayEnter(g, 'upload'), false)          // uploads full: other kinds still pass
  assert.equal(relayEnter(g, 'data'), true)
  for (let i = g.total; i < RELAY_MAX_INFLIGHT; i++) assert.equal(relayEnter(g, 'tile'), true)
  assert.equal(relayEnter(g, 'data'), false)            // full
  assert.equal(relayEnter(g, 'signin'), false)
  assert.equal(g.total, RELAY_MAX_INFLIGHT)             // a refusal counts nothing
  relayLeave(g, 'data')
  assert.equal(relayEnter(g, 'signin'), true)
  relayLeave(g, 'upload')
  assert.deepEqual(g, { total: RELAY_MAX_INFLIGHT - 1, uploads: RELAY_MAX_UPLOADS - 1 })
  const z = { total: 0, uploads: 0 }
  relayLeave(z, 'upload')
  assert.deepEqual(z, { total: 0, uploads: 0 })         // never below zero
}

// ---- headers in: allowed ones + the forwarded-for exactly as nginx gave it ---
{
  const out = relayRequestHeaders(H({
    'content-type': 'application/json', authorization: 'Bearer t', 'user-agent': 'Mozilla/5.0',
    'x-gg-repeat': '1', 'x-gg-request': 'page-1', 'idempotency-key': 'press-1', cookie: 'session=secret', 'x-forwarded-for': '6.6.6.6, 44.1.2.3',
    'x-real-ip': '9.9.9.9', host: 'www.groundgoat.com', origin: 'https://evil.example',
    'x-cron-secret': 's', 'x-relay-signature': 'sig', 'x-timezone': 'America/Chicago', range: 'bytes=0-9',
    'x-forwarded-host': 'evil.example', 'stripe-signature': 'sig', 'x-gg-client': 'app',
  }))
  assert.deepEqual(out, {
    'x-gg-client': 'web',                                // always the relay's own word, never the browser's
    'content-type': 'application/json', authorization: 'Bearer t', 'user-agent': 'Mozilla/5.0',
    'x-gg-repeat': '1', 'x-gg-request': 'page-1', 'idempotency-key': 'press-1', 'x-timezone': 'America/Chicago', range: 'bytes=0-9', 'x-forwarded-for': '6.6.6.6, 44.1.2.3',
  })
  assert.equal(relayRequestHeaders(H({}))['x-gg-client'], 'web')
  // no forwarded-for given: none made up
  assert.equal(relayRequestHeaders(H({ 'content-type': 'application/json' }))['x-forwarded-for'], undefined)
}

// ---- headers out: never Set-Cookie, never stored by a shared cache ------------
{
  const up = H({ 'content-type': 'application/json', 'set-cookie': 'a=b', 'retry-after': '30',
    'access-control-allow-origin': '*', 'cache-control': 'public, max-age=3600' })
  assert.deepEqual(relayResponseHeaders(up), { 'cache-control': 'no-store', 'content-type': 'application/json', 'retry-after': '30' })
  assert.equal(relayResponseHeaders(up, 'data')['cache-control'], 'private, no-store')
  assert.equal(relayResponseHeaders(up, 'upload')['cache-control'], 'private, no-store')
  // a map tile: that one browser may keep it, never a shared cache, at most a day
  assert.equal(relayResponseHeaders(up, 'tile')['cache-control'], 'private, max-age=3600')
  assert.equal(relayResponseHeaders(H({ 'cache-control': 'public, max-age=31536000' }), 'tile')['cache-control'], 'private, max-age=86400')
  assert.equal(relayResponseHeaders(H({ 'cache-control': 'no-store, max-age=60' }), 'tile')['cache-control'], 'private, no-store')
  assert.equal(relayResponseHeaders(H({ 'cache-control': 's-maxage=60' }), 'tile')['cache-control'], 'private, no-store')
  assert.equal(relayResponseHeaders(H({}), 'tile')['cache-control'], 'private, no-store')
  // a refusal or an error is never kept
  for (const st of [403, 404, 500, 302]) assert.equal(relayResponseHeaders(up, 'tile', st)['cache-control'], 'private, no-store')
  assert.equal(relayResponseHeaders(up, 'tile', 206)['cache-control'], 'private, max-age=3600')
  const pdf = relayResponseHeaders(H({ 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="r.pdf"',
    'content-length': '10', 'content-encoding': 'gzip', 'x-total-count': '7' }), 'data')
  assert.deepEqual(pdf, { 'cache-control': 'private, no-store', 'content-type': 'application/pdf',
    'content-disposition': 'attachment; filename="r.pdf"', 'x-total-count': '7' })
}

// ---- a redirect never sends the browser to the blocked address or lets the relay roam
{
  const API = 'https://api.example'
  assert.equal(relayLocation('https://api.example/api/tracts/1/image?w=600', API), '/api/relay/tracts/1/image?w=600')
  assert.equal(relayLocation('/api/listings/', API), null)
  assert.equal(relayLocation('/api/listings/x', API), '/api/relay/listings/x')
  assert.equal(relayLocation('https://api.example/api/webhooks/stripe', API), null)
  assert.equal(relayLocation('https://api.example/docs', API), null)
  assert.equal(relayLocation('https://files.example/pic.jpg?sig=1', API), 'https://files.example/pic.jpg?sig=1')
  assert.equal(relayLocation('http://files.example/pic.jpg', API), null)
  assert.equal(relayLocation('javascript:alert(1)', API), null)
  assert.equal(relayLocation(null, API), null)
}

// ---- the route handler applies these rules -----------------------------------
{
  const r = readFileSync(new URL('../app/api/relay/[...path]/route.ts', import.meta.url), 'utf8')
  assert.match(r, /relayUpstream\(relaySegments\(new URL\(req\.url\)\.pathname\) \?\? undefined, req\.method\)/)
  assert.match(r, /headers: relayRequestHeaders\(req\.headers\)/)
  assert.match(r, /relayResponseHeaders\(up\.headers, kind, up\.status\)/)
  assert.match(r, /relayLimits\(target, req\.method, req\.headers\.get\('content-type'\), req\.headers\.get\('content-length'\)\)/)
  assert.match(r, /relayEnter\(gate, kind\)/)
  assert.match(r, /plain\(503, 'Busy', \{ 'retry-after': '2' \}\)/)
  assert.match(r, /cache: 'no-store'/)
  assert.match(r, /credentials: 'omit'/)
  assert.match(r, /redirect: 'manual'/)
  assert.match(r, /export const dynamic = 'force-dynamic'/)
  assert.match(r, /plain\(413/)
  assert.match(r, /plain\(504/)
  assert.match(r, /req\.signal\.addEventListener\('abort', onGone\)/)
  // the target host is fixed: nothing from the request chooses it
  assert.match(r, /const base = API_URL\n/)
  assert.match(r, /fetch\(`\$\{base\}\$\{target\}\$\{req\.nextUrl\.search\}`/)
  assert.equal((r.match(/\bfetch\(/g) || []).length, 1)
  assert.doesNotMatch(r, /cookie/i)
  for (const m of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) assert.match(r, new RegExp(`export const ${m} = relay`))
}

console.log('authRelay: all passed')

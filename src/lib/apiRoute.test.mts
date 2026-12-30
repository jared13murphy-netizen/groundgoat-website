// Run: node src/lib/apiRoute.test.mts
// The website asks for its data at its own address, always (owner 12/23),
// and a failed answer never signs anyone out or shows "choose a plan".
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  createApiRouter, apiPathOf, siteUrlFor, SITE_ROUTE_PREFIX,
  ACCOUNT_READS, isAccountRead, isRealAccountAnswer, accountReadWaitMs,
} from './apiRoute.ts'
import { RELAY_AREAS, RELAY_CLOSED_AREAS, RELAY_PREFIX, RELAY_UPLOAD_MAX_BODY, relaySitePath } from './authRelay.ts'
import { whoAmIOutcome, whoAmIWaitMs } from './signinRoute.ts'
import { mayLeavePage, SIGNED_OUT } from './signedOut.ts'

/** Every place that clears the sign-in token. Each one is a person's own choice (sign out, delete the
 *  account) or follows our server's own "not signed in" answer. */
const TOKEN_CLEARS = [
  'app/signup/page.tsx',                 // our server said the saved sign-in is no longer good (401/403)
  'app/account/page.tsx', 'app/account/page.tsx', 'app/account/page.tsx',   // same (behind mayLeavePage); Sign out; account deleted
  'app/account/profile/page.tsx',        // account deleted
  'components/Navigation.tsx',           // Sign out (and our server's own 401/403 to "who am I")
  'components/portal/PortalNavBar.tsx',  // Sign out
  'lib/fetchWithAuth.ts',                // our server refused the refresh token itself (401)
]
const API = 'https://api.example'
const SITE = 'https://www.example'
const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
const tick = () => new Promise(r => setImmediate(r))

type Handler = (url: string, init: any) => Promise<Response> | Response
/** A browser: `site` says what the website's own address answers. A request
 *  to any other address is recorded and FAILS, as on a network that blocks it. */
function page(site: Handler) {
  const calls: Array<{ url: string; method: string; init: any }> = []
  const timers: Array<{ fn: () => void; ms: number; live: boolean }> = []
  const deps = {
    fetch: async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input.url
      calls.push({ url, method: String(init?.method || (typeof input === 'object' && input.method) || 'GET'), init })
      if (url.startsWith(SITE)) return site(url, init)
      if (url.startsWith(API)) throw new TypeError('Failed to fetch')      // the second address: blocked
      return json(200, { other: true })
    },
    apiUrl: API, siteOrigin: SITE, sitePath: relaySitePath,
    setTimer: (fn: () => void, ms: number) => { const t = { fn, ms, live: true }; timers.push(t); return t },
    clearTimer: (t: any) => { if (t) t.live = false },
  }
  return {
    calls, router: createApiRouter(deps),
    /** let every waiting timer run */
    fireAll: () => { for (const t of timers) if (t.live) { t.live = false; t.fn() } },
    waits: () => timers.map(t => t.ms),
    urls: () => calls.map(c => `${c.method} ${c.url}`),
    toApi: () => calls.filter(c => c.url.startsWith(API)),
  }
}
const ok: Handler = async (url) => json(200, { url })

// ---- addresses ---------------------------------------------------------------------
{
  assert.equal(SITE_ROUTE_PREFIX, RELAY_PREFIX)
  assert.deepEqual(apiPathOf(`${API}/api/listings?x=1#h`, API), { pathname: '/api/listings', search: '?x=1' })
  assert.equal(apiPathOf('https://api.example.evil.test/api/listings', API), null)
  assert.equal(apiPathOf('https://other.example/api/listings', API), null)
  assert.equal(apiPathOf('/api/relay/listings', API), null)
  assert.equal(siteUrlFor(`${API}/api/listings/upcoming/auctions?limit=5`, 'GET', API, SITE, relaySitePath),
    `${SITE}/api/relay/listings/upcoming/auctions?limit=5`)
  assert.equal(siteUrlFor(`${API}/api/tiles/soils/12/1/2.mvt`, 'GET', `${API}/`, `${SITE}/`, relaySitePath), `${SITE}/api/relay/tiles/soils/12/1/2.mvt`)
  assert.equal(siteUrlFor(`${API}/api/admin/users?limit=5`, 'GET', API, SITE, relaySitePath), `${SITE}/api/relay/admin/users?limit=5`)
  assert.equal(siteUrlFor(`${API}/ptiles/il/14/4200/6200.mvt?e=1&s=abc`, 'GET', API, SITE, relaySitePath), `${SITE}/api/relay/ptiles/il/14/4200/6200.mvt?e=1&s=abc`)
  // machine paths are never passed on by the website
  for (const p of ['/api/webhooks/stripe', '/api/cron/x', '/api/sync', '/api/finance/qbo/callback', '/internal/ws-relay',
    '/static/3d-viewer.html', '/health', '/api/brand-new/x', '/docs', '/ptiles/../api/admin/users']) {
    assert.equal(siteUrlFor(`${API}${p}`, 'GET', API, SITE, relaySitePath), null, p)
    assert.equal(siteUrlFor(`${API}${p}`, 'POST', API, SITE, relaySitePath), null, p)
  }
}

// ---- every request for our data goes to the website's own address: nothing to the second address, ever
{
  const n = page(ok)
  const auth = { Authorization: 'Bearer t' }
  const r = await n.router.fetch(`${API}/api/listings/upcoming/auctions?limit=5`, { headers: auth })
  assert.equal((await r.json()).url, `${SITE}/api/relay/listings/upcoming/auctions?limit=5`)
  await n.router.fetch(`${API}/api/reports/jobs`, { method: 'POST', headers: auth, body: '{"job_type":"parcel"}' })
  await n.router.fetch(`${API}/api/watchlist/9`, { method: 'DELETE', headers: auth })
  await n.router.fetch(new URL(`${API}/api/regrid/config?header_auth=1`), { headers: auth })
  await n.router.fetch(`${API}/api/admin/users`, { headers: auth })
  await n.router.fetch(`${API}/api/auth/login`, { method: 'POST', body: '{}' })
  await n.router.fetch(new Request(`${API}/api/notes/1`, { method: 'PATCH', headers: auth, body: '{"a":1}' }))
  await n.router.fetch('https://server.arcgisonline.com/tile/1/2/3')             // not ours: untouched
  await n.router.fetch(`${SITE}/api/scraper-proxy/x`)                             // already the website's own
  assert.deepEqual(n.urls(), [
    `GET ${SITE}/api/relay/listings/upcoming/auctions?limit=5`, `POST ${SITE}/api/relay/reports/jobs`,
    `DELETE ${SITE}/api/relay/watchlist/9`, `GET ${SITE}/api/relay/regrid/config?header_auth=1`,
    `GET ${SITE}/api/relay/admin/users`, `POST ${SITE}/api/relay/auth/login`, `PATCH ${SITE}/api/relay/notes/1`,
    'GET https://server.arcgisonline.com/tile/1/2/3', `GET ${SITE}/api/scraper-proxy/x`,
  ])
  assert.equal(n.toApi().length, 0)
  // the same request: sign-in header, body, the page's own stop switch
  assert.equal(n.calls[0].init.headers.Authorization, 'Bearer t')
  assert.equal(n.calls[1].init.body, '{"job_type":"parcel"}')
  const ctrl = new AbortController()
  await n.router.fetch(`${API}/api/map/tracts`, { signal: ctrl.signal })
  assert.equal(n.calls.at(-1)!.init.signal, ctrl.signal)
  assert.equal(n.calls[0].init.signal, undefined)
  // pictures, map tiles (the map's worker), the beacon
  assert.equal(n.router.sameOrigin(`${API}/api/card-image/parcel/a%20b`), `${SITE}/api/relay/card-image/parcel/a%20b`)
  assert.equal(n.router.sameOrigin(`${API}/api/tiles/soils/12/1/2.mvt`), `${SITE}/api/relay/tiles/soils/12/1/2.mvt`)
  assert.equal(n.router.sameOrigin(`${API}/api/analytics/visit`, 'POST'), `${SITE}/api/relay/analytics/visit`)
  assert.equal(n.router.sameOrigin('https://tiles.example/ptiles/il/1/2/3.mvt'), 'https://tiles.example/ptiles/il/1/2/3.mvt')
  // an answer of any status is handed to the page as it is (the page's own handling is unchanged)
  for (const st of [400, 403, 404, 409, 422, 429, 500, 503]) {
    const e = page(async () => json(st))
    assert.equal((await e.router.fetch(`${API}/api/reports/jobs`, { method: 'POST', headers: auth, body: '{}' })).status, st)
    assert.equal(e.calls.length, 1)                                               // asked once: a write is never repeated
  }
  // the website itself unreachable (offline): the page's own error handling, as before
  const off = page(async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(off.router.fetch(`${API}/api/listings`), TypeError)
  assert.equal(off.calls.length, 1)
}

// ---- THE SIGN-OUT RULE: the reads that decide "signed in?" and "has a plan?" only ever hand a page a real answer
{
  assert.deepEqual([...ACCOUNT_READS], ['/api/auth/me', '/api/subscriptions/areas'])
  assert.equal(isAccountRead('/api/auth/me', 'GET'), true)
  assert.equal(isAccountRead('/api/subscriptions/areas', 'get'), true)
  assert.equal(isAccountRead('/api/auth/me', 'DELETE'), false)        // deleting the account is not a read
  assert.equal(isAccountRead('/api/auth/profile', 'GET'), false)
  assert.deepEqual([0, 1, 2, 3, 4, 50].map(accountReadWaitMs), [2000, 4000, 8000, 15000, 15000, 15000])
  for (const st of [200, 204, 401, 403]) assert.equal(isRealAccountAnswer(st), true, String(st))
  for (const st of [null, 400, 404, 405, 408, 413, 429, 500, 502, 503, 504]) assert.equal(isRealAccountAnswer(st), false, String(st))

  const good = { Authorization: 'Bearer good' }
  const rounds = async (n: ReturnType<typeof page>, times: number) => {
    for (let i = 0; i < times; i++) { await tick(); await tick(); n.fireAll(); await tick(); await tick() }
  }
  for (const path of ACCOUNT_READS) {
    // no answer, an error, busy, a gateway, a changed request: the page is told NOTHING, however long it lasts
    const failures: Array<[string, Handler]> = [
      ['no answer', async () => { throw new TypeError('Failed to fetch') }],
      ...[500, 502, 503, 504, 429, 404, 405, 400].map(st => [`a ${st}`, (async () => json(st)) as Handler] as [string, Handler]),
    ]
    for (const [name, failing] of failures) {
      let fixed = false
      const n = page((u, i) => fixed ? json(200, { ok: 1 }) : failing(u, i))
      let got: any = null
      const p = n.router.fetch(`${API}${path}`, { headers: good }).then(r => { got = r.status }, e => { got = `threw ${e.name}` })
      await rounds(n, 8)
      assert.equal(got, null, `${path}: ${name} is never handed to the page`)
      assert.ok(n.calls.length >= 8)                                   // it keeps asking by itself
      assert.deepEqual(n.waits().filter(w => w !== 20000).slice(0, 5), [2000, 4000, 8000, 15000, 15000])
      fixed = true
      await rounds(n, 2); await p
      assert.equal(got, 200, `${path}: the real answer arrives once there is one`)
      assert.equal(n.toApi().length, 0)
    }
    // our server's own "not signed in" is a real answer: handed over at once (signed out as before)
    for (const st of [401, 403]) {
      const n = page(async () => json(st))
      assert.equal((await n.router.fetch(`${API}${path}`, { headers: { Authorization: 'Bearer expired' } })).status, st)
      assert.equal(n.calls.length, 1)
    }
    // the page itself stops waiting (it was closed): the wait ends
    const na = page(async () => json(503))
    const ctrl = new AbortController()
    const pa = na.router.fetch(`${API}${path}`, { headers: good, signal: ctrl.signal })
    await rounds(na, 1); ctrl.abort()
    const ended = await pa.then(r => r.status, e => e.name)
    assert.ok(ended === 'AbortError' || ended === 503)
    // no token sent (a signed-out visitor): not held, the answer is whatever came
    const ns = page(async () => json(500))
    assert.equal((await ns.router.fetch(`${API}${path}`)).status, 500)
    assert.equal(ns.calls.length, 1)
  }
  // Headers object and lower-case header names count as a token too
  const nh = page(async () => json(503))
  let gh: any = null
  void nh.router.fetch(`${API}/api/auth/me`, { headers: new Headers({ authorization: 'Bearer x' }) }).then(r => { gh = r.status })
  await rounds(nh, 3)
  assert.equal(gh, null)

  // pages that loop themselves use the same table
  assert.equal(whoAmIOutcome(200), 'ok')
  assert.equal(whoAmIOutcome(401), 'signed_out')
  assert.equal(whoAmIOutcome(403), 'signed_out')
  for (const st of [null, 500, 502, 503, 504, 429, 404, 405, 408]) assert.equal(whoAmIOutcome(st), 'ask_again', String(st))
  assert.deepEqual([0, 1, 2, 3, 9].map(whoAmIWaitMs), [2000, 4000, 8000, 15000, 15000])
}

// ---- a page's catch block may only send someone to sign-in / home for the sign-out answer itself
{
  assert.equal(mayLeavePage(new Error(SIGNED_OUT)), true)
  assert.equal(mayLeavePage(new Error('Not authenticated')), true)
  for (const e of [new TypeError('Failed to fetch'), new Error('Failed to load'), new SyntaxError('Unexpected token <'),
    Object.assign(new Error('x'), { name: 'AbortError' }), null, undefined, 'Not authenticated', { message: 'nope' }]) {
    assert.equal(mayLeavePage(e), false)
  }
}

// ---- every area a website page calls is decided: passed on, or closed on purpose --------
const root = new URL('..', import.meta.url).pathname
const files: string[] = []
{
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(ts|tsx)$/.test(f) && !/\.test\.m?ts$/.test(f)) files.push(p)
    }
  }
  walk(root)
  // the website's own server routes (not our server's): /api/relay, /api/scraper-proxy, /api/3d-viewer
  const own = new Set(['relay', 'scraper-proxy', '3d-viewer'])
  const undecided = new Map<string, string>()
  const used = new Set<string>()
  for (const p of files) {
    for (const m of readFileSync(p, 'utf8').matchAll(/\/api\/([a-z0-9][a-z0-9_-]*)/g)) {
      if (own.has(m[1])) continue
      used.add(m[1])
      if (!RELAY_AREAS.has(m[1]) && !RELAY_CLOSED_AREAS.has(m[1])) undecided.set(m[1], p.slice(root.length))
    }
  }
  assert.deepEqual([...undecided], [], 'a page calls an area lib/authRelay has not decided on')
  for (const a of RELAY_AREAS) assert.ok(used.has(a), `${a} is passed on but no page calls it`)
}

// ---- THE PERMANENT CHECKS on the website's own source ------------------------------------
{
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
  const inst = read('./apiRouteInstall.ts')
  // one wrapper, installed before any page asks; no way around it
  assert.match(inst, /window\.fetch = \(\(input: any, init\?: any\) => r\.fetch\(input, init\)\) as typeof fetch/)
  assert.match(inst, /sitePath: relaySitePath,/)
  assert.match(inst, /\ninstallApiRoute\(\)\n/)
  // pictures get the website's own address when their address is set (a firm logo's address comes from our server's answer)
  assert.match(inst, /Object\.defineProperty\(proto, 'src', \{/)
  assert.match(inst, /proto\.setAttribute = function \(name: string, value: string\)/)
  // installed BEFORE the time-zone wrapper, so that one stays outermost and still sees our server's address
  const tz = read('./timezoneHeader.ts')
  assert.ok(tz.indexOf("import './apiRouteInstall'") >= 0 && tz.indexOf("import './apiRouteInstall'") < tz.indexOf('const API_URL'))
  assert.match(read('../components/SiteAnalytics.tsx'), /import '@\/lib\/timezoneHeader'/)
  assert.match(read('../app/layout.tsx'), /<SiteAnalytics \/>/)

  // Anything the browser asks for WITHOUT fetch must take its address from sameOrigin():
  // a picture, a link, a map tile, a socket, a beacon, a frame built from our server's address.
  const offenders: string[] = []
  for (const p of files) {
    if (/\/app\/api\//.test(p)) continue                                 // the website's own server routes
    const rel = p.slice(root.length)
    const lines = readFileSync(p, 'utf8').split('\n')
    lines.forEach((line, i) => {
      const t = line.trim()
      if (t.startsWith('//') || t.startsWith('*')) return
      const bad =
        /(src|href|poster|action)=\{[^}]*\$\{(API_URL|API_BASE|apiUrl)\}/.test(line) ||          // straight into markup
        /new EventSource\([^)]*API_URL/.test(line) ||
        (/new WebSocket\(/.test(line) && rel !== 'lib/liveEvents.ts') ||
        /sendBeacon\(\s*`\$\{API_URL\}/.test(line) ||
        /window\.open\(\s*`\$\{API_URL\}/.test(line) ||
        /location\.(href|assign|replace)\s*(=|\()\s*`\$\{API_URL\}/.test(line) ||
        /tiles: \[`\$\{API_URL\}/.test(line) && !/transformRequest|sameOrigin/.test(readFileSync(p, 'utf8'))
      if (bad) offenders.push(`${rel}:${i + 1}`)
    })
  }
  assert.deepEqual(offenders, [], 'built from our server\'s address without sameOrigin()')
  // the known places that do build such an address all go through sameOrigin()
  assert.match(read('./esriImageryClient.ts'), /const own = sameOrigin\(url\)/)
  assert.match(read('../components/map/ExploreMap.tsx'), /return \{ url: sameOrigin\(url\) \}/)
  // 12/28: a map that attaches the sign-in to our own tiles must do it BEFORE
  // esriTransformRequest (which also answers for our tiles, without the
  // sign-in: the staff tract editor drew no parcel lines, and Crops by Year
  // on the Explore map got 403).
  for (const f of ['../components/admin/TractMapEditor.tsx', '../components/map/ExploreMap.tsx']) {
    const src = read(f)
    const start = src.indexOf('transformRequest: (url: string')
    assert.ok(start > 0, f)
    const body = src.slice(start, src.indexOf('\n    })', start))
    const own = body.indexOf('ownTileRequest(url)'), esri = body.indexOf('esriTransformRequest(url')
    assert.ok(own > 0 && esri > own, `${f}: signed-in tiles before esriTransformRequest`)
    assert.ok(!/Authorization/.test(body), `${f}: the sign-in is attached by ownTileRequest only`)
  }
  {
    const src = read('../components/map/ExploreMap.tsx')
    const signedIn = src.split('\n').find((l) => l.includes('return ownTileRequest(url)')) || ''
    for (const p of ['/api/tiles/csb-fields/', '/api/regrid/tile/']) assert.ok(signedIn.includes(p), `ExploreMap signs in ${p}`)
  }
  assert.match(read('./esriImageryClient.ts'), /url: sameOrigin\(url\), headers: token \? \{ Authorization: `Bearer \$\{token\}` \} : \{\}/)
  assert.match(read('../components/SiteAnalytics.tsx'), /sameOrigin\(`\$\{API_URL\}\/api\/analytics\/visit`, 'POST'\)/)
  assert.match(read('../components/CardThumb.tsx'), /sameOrigin\(`\$\{API_URL\}\/api\/card-image\//)
  assert.match(read('../components/mapping/MyMapsShell.tsx'), /sameOrigin\(`\$\{API_URL\}\/api\/card-image\//)
  assert.match(read('../components/portal/PortalTractDetail.tsx'), /sameOrigin\(`\$\{API_URL\}\/api\/tracts\//)
  assert.match(read('../app/api/3d-viewer/route.ts'), /'\/api\/relay\/' \+ u\.slice\(5\)/)
  // THE ONE EXCEPTION (12/23): the live socket (watch counts changing while a page is open) still
  // connects to our server's address. The website's nginx does not pass a socket through (measured on
  // sandbox: 404 at the website's address, 101 at our server's), and that file is not ours to change
  // here. Where the address is blocked the page works without it, exactly as before.
  assert.match(read('./liveEvents.ts'), /const WS_URL = API_URL\.replace\(\/\^http\/, 'ws'\) \+ '\/ws\/listings'/)

  // the largest single upload stays well under what the website's server lets through (measured 12/23:
  // 26 MB passes on the live site): note files go one a request (15 MB each), never ten in one
  const notes = read('./notes.ts')
  assert.match(notes, /for \(const f of files\) \{\n    const fd = new FormData\(\)\n    fd\.append\('files', f, f\.name\)/)
  assert.ok(RELAY_UPLOAD_MAX_BODY >= 26 * 1024 * 1024)

  // fetchWithAuth never gives up on an account read by itself (no 20 s limit, no "3 tries then fail")
  const fwa = read('./fetchWithAuth.ts')
  assert.match(fwa, /if \(isAccountReadUrl\(url, init\.method\)\) return fetch\(url, init\)/)

  // SIGN-OUT RULE in the pages: every catch block that sends a person to sign-in or home, in a file that
  // reads "who am I", asks mayLeavePage() first; the token is only ever cleared where a person chose to
  // (sign out, delete account) or our server's own answer said so.
  const loose: string[] = []
  for (const p of files) {
    const src = readFileSync(p, 'utf8')
    if (!src.includes('/api/auth/me')) continue
    for (const m of src.matchAll(/\} catch(?: \(\w+(?:: any)?\))? \{\n((?:.*\n){1,8}?)\s*\}/g)) {
      const body = m[1]
      if (/router\.(push|replace)\('\/(signin)?'\)|location\.href = '\/signin'/.test(body) && !/mayLeavePage\(/.test(body)) {
        loose.push(`${p.slice(root.length)}: ${body.trim().split('\n')[0].trim().slice(0, 60)}`)
      }
    }
  }
  assert.deepEqual(loose, [], 'a catch block leaves the page without mayLeavePage()')
  const clears: string[] = []
  for (const p of files) {
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      if (/(?:removeItem|safeStorage\.remove)\('auth_token'\)/.test(line)) clears.push(`${p.slice(root.length)}:${i + 1}`)
    })
  }
  assert.deepEqual(clears.map(c => c.replace(/:\d+$/, '')).sort(), TOKEN_CLEARS.slice().sort(),
    'a new place clears the sign-in token: it must follow the sign-out rule, then be listed here')
}

console.log('apiRoute: all passed')

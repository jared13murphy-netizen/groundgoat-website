// The website's own route to our server (12/23):
// www.groundgoat.com/api/relay/<path> -> <API>/api/<path>, server to server.
//
// Why: the website used to ask for its data at a second address
// (api.groundgoat.com). Work networks and security tools treat a second
// address differently: one blocked it, another removed the sign-in header on
// the way and turned POSTs into GETs. Owner 12/23: the website always asks at
// its own address. The browser side is lib/apiRoute; this is the server side.
// It ships inside the website: no nginx or host change anywhere.
//
// Rules (pure, so node tests them directly; the route handler is
// src/app/api/relay/[...path]/route.ts, and the browser's lib/apiRoute uses
// the SAME relaySitePath, so both sides agree on what is passed on):
//   - an ALLOW-LIST of the first path part (RELAY_AREAS): the areas the
//     website's pages call. Anything else answers 404, so a new server area
//     is closed until someone adds it here on purpose.
//   - never machine paths, wherever they sit: any path part named cron,
//     webhook(s), internal or callback is refused, and the webhook, timed-job
//     and sync areas are closed (Stripe/Apple call our server directly). The
//     X-Cron-Secret and signature headers are never passed on either.
//   - staff screens go the same way as everyone: our server checks the
//     person's sign-in token and role exactly as before (nothing about this
//     route is trusted by our server except the visitor-address rule below).
//   - never an open proxy: the target host is fixed (our server); the caller
//     only chooses a path under /api/ made of plain parts (no "..", no
//     slashes or control characters inside a part; each part is re-encoded).
//   - the visitor's address: the X-Forwarded-For our nginx gave this request
//     (nginx appends the visitor last, so anything a caller wrote sits to its
//     left) is passed on UNCHANGED. Our server's limiter takes the rightmost
//     public address after setting aside exactly one hop: this website
//     server's own address (main._client_address_key, TRUSTED_RELAY_IPS).
//   - only the headers in PASS_REQUEST_HEADERS go on (Authorization among
//     them); never cookies. Only PASS_RESPONSE_HEADERS come back; never
//     Set-Cookie. Answers are never stored by anything in between
//     (private, no-store; map tiles alone may be kept by that one browser).
//   - size and time limits by kind of request (relayLimits); answers are
//     handed on as they arrive (report PDFs, downloads).

export const RELAY_PREFIX = '/api/relay'
/** The sign-in steps keep their own small limits. */
export const RELAY_MAX_BODY = 64 * 1024
export const RELAY_TIMEOUT_MS = 15000

export type RelayMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
const METHODS: readonly string[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']

/** The sign-in steps (the first relay, 12/23): each with its one method. */
export const RELAY_PATHS: Readonly<Record<string, 'GET' | 'POST'>> = {
  'auth/login': 'POST',
  'auth/forgot-password': 'POST',
  'auth/reset-password': 'POST',
  'auth/reset-password/check': 'GET',
  'auth/send-code': 'POST',
  'auth/resend-code': 'POST',
  'auth/verify-code': 'POST',
  'auth/me': 'GET',
  'subscriptions/areas': 'GET',
  'signup-events/anon': 'POST',
}

/** First path part (after /api/) of every area the website's pages call.
 *  lib/apiRoute.test.mts reads the website's own source and fails when a
 *  page calls an area that is neither here nor in RELAY_CLOSED_AREAS, so a
 *  new feature cannot be forgotten silently. */
export const RELAY_AREAS: ReadonlySet<string> = new Set([
  'admin', 'analytics', 'auth', 'batch-discover', 'batch-scrape', 'calendar', 'cancel-feedback',
  'card-image', 'companies', 'comparables', 'contact', 'equipment', 'firm', 'firms', 'geo', 'grain',
  'ground-truth', 'indiana', 'iowa', 'listings', 'mailings', 'map', 'mapping',
  'marketing', 'me', 'my-maps', 'mydec', 'nebraska', 'nightly', 'notes', 'notifications',
  'parcel-enrichment', 'parcels', 'places', 'presence', 'pricing', 'promo-codes', 'public', 'referral',
  'regrid', 'reports', 'sandbox', 'scrape-equipment', 'scraper', 'scraper-run-log', 'signup-events',
  'staging', 'states', 'subscriptions', 'tiles', 'tracts', 'tutorials', 'updates', 'users', 'watchlist',
])

/** Areas never passed on: other machines call these on our server directly
 *  (payment and store webhooks, timed jobs, the accounting sign-in return),
 *  or nothing on the website's pages uses them. */
export const RELAY_CLOSED_AREAS: ReadonlySet<string> = new Set([
  'ads', 'api', 'cron', 'dashboard', 'finance', 'market-analysis', 'mobile', 'sync', 'v2', 'webhooks',
])

/** A path part with one of these names is refused wherever it sits. */
const CLOSED_PARTS: ReadonlySet<string> = new Set(['cron', 'webhook', 'webhooks', 'internal', 'callback'])

/** www.../api/relay/health -> <API>/health: "can the website's server reach
 *  ours?" for lib/apiRoute's check. */
export const RELAY_HEALTH = 'health'

const MAX_PATH_CHARS = 2000

function partOk(s: unknown): s is string {
  if (typeof s !== 'string' || !s || s === '.' || s === '..') return false
  // no slash of either kind, no control characters, no query or fragment marks
  return !/[\/\\?#\u0000-\u001f\u007f]/.test(s)
}

/** The backend path for a relay request (decoded path parts after
 *  /api/relay/), or null when not allowed. */
export function relayTarget(segments: string[] | undefined, method: string): string | null {
  if (!Array.isArray(segments) || !segments.length) return null
  const m = String(method || '').toUpperCase()
  if (!METHODS.includes(m)) return null
  if (!segments.every(partOk)) return null
  if (segments.length === 1 && segments[0] === RELAY_HEALTH) return m === 'GET' ? '/health' : null
  if (!RELAY_AREAS.has(segments[0])) return null
  if (segments.some(s => CLOSED_PARTS.has(s.toLowerCase()))) return null
  const fixed = RELAY_PATHS[segments.join('/')]
  if (fixed && fixed !== m) return null
  const path = `/api/${segments.map(encodeURIComponent).join('/')}`
  return path.length > MAX_PATH_CHARS ? null : path
}

/** The decoded path parts of a URL path under `prefix` ('/api/relay' on the
 *  website, '/api' on our server), or null when it is not under it or is not
 *  made of plain parts. */
export function relaySegments(pathname: string, prefix: string = RELAY_PREFIX): string[] | null {
  if (typeof pathname !== 'string' || !pathname.startsWith(`${prefix}/`)) return null
  const raw = pathname.slice(prefix.length + 1).split('/')
  const out: string[] = []
  for (const r of raw) {
    let d: string
    try { d = decodeURIComponent(r) } catch { return null }
    if (!partOk(d)) return null
    out.push(d)
  }
  return out.length ? out : null
}

// ---- map tile files --------------------------------------------------------------
// The parcel map's tile files are plain files at <host>/ptiles/<st>/<z>/<x>/<y>.mvt
// (signed in the query string). Where our server's own address serves them
// (the sandbox), the website passes exactly that shape on, read-only:
//   /api/relay/ptiles/...  ->  <our server>/ptiles/...
// Production serves them from the tile address (tiles.groundgoat.com), which
// is this website's own server and is not touched here.

export type RelayHost = 'api'
export interface RelayUpstream { host: RelayHost; path: string }

const PTILES_PARTS = [/^[a-z]{2}(-v[1-9][0-9]{0,8})?$/, /^[0-9]{1,2}$/, /^[0-9]{1,8}$/, /^[0-9]{1,8}\.mvt$/]

function ptilesPath(parts: string[]): string | null {
  if (parts.length !== 4 || !parts.every((s, i) => PTILES_PARTS[i].test(s))) return null
  return `/ptiles/${parts.join('/')}`
}

/** Where a relay request goes on our server; null when not allowed. The
 *  route handler uses only this. */
export function relayUpstream(segments: string[] | undefined, method: string): RelayUpstream | null {
  if (!Array.isArray(segments) || !segments.length) return null
  const m = String(method || '').toUpperCase()
  if (segments[0] === 'ptiles') {
    const path = m === 'GET' || m === 'HEAD' ? ptilesPath(segments.slice(1)) : null
    return path ? { host: 'api', path } : null
  }
  const path = relayTarget(segments, m)
  return path ? { host: 'api', path } : null
}

/** The website path (/api/relay/...) for a request the pages would send to
 *  our server at `pathname`, or null when it is not passed on. The browser
 *  (lib/apiRoute) asks this, so both sides follow one rule. */
export function relaySitePath(host: 'api' | 'tiles', pathname: string, method: string): string | null {
  if (host !== 'api') return null
  let segs: string[] | null = null
  if (pathname.startsWith('/api/')) {
    segs = relaySegments(pathname, '/api')
    // names the route keeps for itself are never an /api/ area
    if (segs && (segs[0] === RELAY_HEALTH || segs[0] === 'ptiles')) return null
  } else if (pathname.startsWith('/ptiles/')) {
    segs = relaySegments(pathname, '')
  }
  if (!segs || !relayUpstream(segs, method)) return null
  return `${RELAY_PREFIX}/${segs.map(encodeURIComponent).join('/')}`
}

/** May this request to our server (path starting /api/...) go by the
 *  website's route? */
export function relayPathAllowed(apiPathname: string, method: string): boolean {
  return apiPathname.startsWith('/api/') && relaySitePath('api', apiPathname, method) !== null
}

// ---- limits by kind of request -----------------------------------------------

export type RelayKind = 'signin' | 'tile' | 'upload' | 'data'

export interface RelayLimits {
  kind: RelayKind
  /** Largest request body, bytes. */
  maxBody: number
  /** How long our server gets to START answering, ms. */
  timeoutMs: number
}

export const RELAY_DATA_MAX_BODY = 2 * 1024 * 1024
export const RELAY_UPLOAD_MAX_BODY = 50 * 1024 * 1024
/** A report, a spreadsheet or a staff job built while the person waits can take a while. */
export const RELAY_DATA_TIMEOUT_MS = 300000
export const RELAY_TILE_TIMEOUT_MS = 20000

export function relayLimits(
  target: string, method: string, contentType: string | null | undefined, contentLength?: string | number | null,
): RelayLimits {
  const p = target.replace(/^\/api\//, '')
  const m = method.toUpperCase()
  if (target === '/health' || RELAY_PATHS[p]) return { kind: 'signin', maxBody: RELAY_MAX_BODY, timeoutMs: RELAY_TIMEOUT_MS }
  if (!target.startsWith('/api/')) return { kind: 'tile', maxBody: 0, timeoutMs: RELAY_TILE_TIMEOUT_MS } // tile files
  if ((m === 'GET' || m === 'HEAD') && /^(tiles|regrid\/tile|card-image)\//.test(p)) {
    return { kind: 'tile', maxBody: 0, timeoutMs: RELAY_TILE_TIMEOUT_MS }
  }
  const ct = String(contentType || '').toLowerCase()
  const isText = !ct || ct.startsWith('application/json') || ct.startsWith('text/')
    || ct.startsWith('application/x-www-form-urlencoded')
  // A big write is an upload whatever it is called: a logo, a map picture or
  // a drawn boundary is sent as text inside JSON (a 5 MB logo is ~7 MB of it).
  const big = Number(contentLength || 0) > RELAY_DATA_MAX_BODY
  if (m !== 'GET' && m !== 'HEAD' && (!isText || big)) {
    return { kind: 'upload', maxBody: RELAY_UPLOAD_MAX_BODY, timeoutMs: RELAY_DATA_TIMEOUT_MS }
  }
  return { kind: 'data', maxBody: RELAY_DATA_MAX_BODY, timeoutMs: RELAY_DATA_TIMEOUT_MS }
}

// ---- how many at once ----------------------------------------------------------
// The website server only passes bytes along, but every request in flight
// holds a connection, and every visitor's data now comes this way. A hard
// ceiling keeps a flood from ever starving the pages themselves: past it the
// answer is 503 + Retry-After and the browser tries again by itself
// (fetchWithAuth already does for reads). Uploads are held in memory while
// they pass, so only a few at once.

export const RELAY_MAX_INFLIGHT = 600
export const RELAY_MAX_UPLOADS = 12

export interface RelayGate { total: number; uploads: number }

export function relayEnter(gate: RelayGate, kind: RelayKind): boolean {
  if (gate.total >= RELAY_MAX_INFLIGHT) return false
  if (kind === 'upload' && gate.uploads >= RELAY_MAX_UPLOADS) return false
  gate.total++
  if (kind === 'upload') gate.uploads++
  return true
}

export function relayLeave(gate: RelayGate, kind: RelayKind): void {
  gate.total = Math.max(0, gate.total - 1)
  if (kind === 'upload') gate.uploads = Math.max(0, gate.uploads - 1)
}

// ---- headers -------------------------------------------------------------------

const PASS_REQUEST_HEADERS = [
  'content-type', 'accept', 'accept-language', 'authorization', 'user-agent', 'x-gg-repeat', 'x-gg-request', 'idempotency-key',
  'x-timezone', 'range', 'if-none-match', 'if-modified-since',
]
const PASS_RESPONSE_HEADERS = [
  'content-type', 'content-disposition', 'retry-after', 'etag', 'last-modified',
  'content-range', 'accept-ranges', 'x-total-count', 'www-authenticate',
]

/** Says "this is the website" to our server, which cannot tell by itself: the
 *  browser's Origin is not passed on. Set here on every request, never copied
 *  from the browser. The server files a new account as a website or an app
 *  sign-up by it (ad_conversions.signup_platform). */
export const CLIENT_HEADER = 'x-gg-client'

/** Headers to send on: the allowed ones, who is asking (CLIENT_HEADER), plus
 *  the visitor's forwarded-for exactly as our nginx gave it (never one the
 *  relay makes up). */
export function relayRequestHeaders(incoming: { get(name: string): string | null }): Record<string, string> {
  const out: Record<string, string> = { [CLIENT_HEADER]: 'web' }
  for (const h of PASS_REQUEST_HEADERS) {
    const v = incoming.get(h)
    if (v) out[h] = v
  }
  const xff = incoming.get('x-forwarded-for')
  if (xff) out['x-forwarded-for'] = xff
  return out
}

/** Headers to hand back. Never Set-Cookie. Never stored by a shared cache:
 *  everything is `private, no-store`, except map tiles, which that one
 *  browser may keep for as long as our server allowed (still `private`). */
export function relayResponseHeaders(
  upstream: { get(name: string): string | null },
  kind: RelayKind = 'signin',
  status: number = 200,
): Record<string, string> {
  const out: Record<string, string> = { 'cache-control': kind === 'signin' ? 'no-store' : 'private, no-store' }
  if (kind === 'tile' && (status === 200 || status === 206)) {
    const cc = upstream.get('cache-control') || ''
    const age = /(?:^|[\s,])max-age=(\d+)/i.exec(cc)
    if (age && !/no-store|no-cache/i.test(cc) && Number(age[1]) > 0) {
      out['cache-control'] = `private, max-age=${Math.min(Number(age[1]), 86400)}`
    }
  }
  for (const h of PASS_RESPONSE_HEADERS) {
    const v = upstream.get(h)
    if (v) out[h] = v
  }
  return out
}

/** A redirect from our server: one to our own server's /api/ path is turned
 *  into the same path on this route (the browser cannot reach the other
 *  address); one to anywhere else (a picture on our file store) is handed to
 *  the browser as is. The relay itself never follows a redirect. */
export function relayLocation(location: string | null, apiUrl: string): string | null {
  if (!location) return null
  let u: URL
  try { u = new URL(location, apiUrl) } catch { return null }
  let api: URL
  try { api = new URL(apiUrl) } catch { return null }
  if (u.origin !== api.origin) return /^https:$/.test(u.protocol) ? u.href : null
  const segs = relaySegments(u.pathname, '/api')
  if (!segs || relayTarget(segs, 'GET') === null) return null
  return `${RELAY_PREFIX}/${segs.map(encodeURIComponent).join('/')}${u.search}`
}

// Sign-in requests that always reach Ground Goat (12/23).
//
// A paying subscriber on his bank's work computer pressed "Reset password"
// five times. The server never heard one of them (every request that reaches
// it is logged) and the page said "sent" every time: it never looked at the
// answer. A work network that blocks or drops api.groundgoat.com looks like
// that.
//
// The rule for every sign-in step (sign in, forgot password, set a new
// password, send / re-send / check the sign-up code):
//   - only a real answer from our server counts; success only when it says so
//   - no answer: send it again by itself, first by the other route —
//     www.groundgoat.com/api/relay (the website's own server passes it to ours,
//     same limits, the visitor's own address kept; lib/authRelay) — then
//     both routes once more; the person never has to press the button again
//   - a route that worked is used first for the rest of the visit
//   - a repeat is marked X-GG-Repeat: 1, so the server gives the same answer
//     (same code, same link) if the first one did get through after all
//   - the device offline: say so, and send it by itself once it is back
//   - every time the second route was needed, or nothing answered, the
//     server's sign-up log gets a row (sent later if nothing answers now)
//
// Import-free, so node runs its tests directly.

export const SITE_API_PREFIX = '/api/relay'
export const ROUTE_KEY = 'gg_api_route'
export const PENDING_KEY = 'gg_reach_pending'
export const REPEAT_HEADER = 'X-GG-Repeat'

export type Route = 'api' | 'site'

export interface StoreLike {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
}

export interface ReachDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  sleep: (ms: number) => Promise<void>
  /** This tab (sessionStorage): which route worked. */
  session: StoreLike | null
  /** This browser (localStorage): log rows waiting to be sent. */
  local: StoreLike | null
  /** https://www.groundgoat.com (window.location.origin). */
  siteOrigin: string
  online: () => boolean
  /** Resolves when the device is back online (or after maxMs). */
  waitOnline: (maxMs: number) => Promise<boolean>
}

export interface ReachOpts {
  /** What the person was doing, for the log row: 'login', 'forgot_password', ... */
  action: string
  /** The address the person typed (kept in the log row's detail only). */
  email?: string | null
  /** Told when the device is offline and the request waits for it. */
  onOffline?: () => void
  timeoutMs?: number
  deps?: Partial<ReachDeps>
  /** Filled in: whether the answer came from a repeat (an earlier try had
   *  no answer, so the server may have done the work already) and by which
   *  route. */
  info?: { repeated?: boolean; route?: Route }
}

/** offline: the browser has no connection. unreachable: some try got no
 *  response at all (blocked or dropped). server: every try got a real
 *  502 / 503 / 504 — our side answered, so the network is not to blame. */
export type ReachFailure = 'offline' | 'unreachable' | 'server'

export class ReachError extends Error {
  kind: ReachFailure
  constructor(kind: ReachFailure, detail: string) {
    super(detail)
    this.kind = kind
    this.name = 'ReachError'
  }
}

export function isReachError(e: unknown): e is ReachError {
  return !!e && typeof e === 'object' && (e as any).name === 'ReachError' && !!(e as any).kind
}

/** What the page says when nothing answered. Plain; never "try again". */
export function reachErrorText(kind: ReachFailure): string {
  if (kind === 'offline') {
    return "You're offline. Connect to the internet and this page will send it by itself."
  }
  // Our own server answered 502 / 503 / 504: the 5xx sign-in line, never
  // "your network may be blocking us".
  // (The same words as signinRoute's 5xx line; this file stays import-free
  // and the test holds the two equal.)
  if (kind === 'server') return "Something went wrong on our side. Email info@groundgoat.com and we'll get you in."
  return "We couldn't reach Ground Goat from this network. A work or school network may be blocking us. Email info@groundgoat.com and we'll get you in."
}

/** The same request by the website's own address. */
export function siteUrl(siteOrigin: string, path: string): string {
  const p = path.startsWith('/api/') ? path.slice(4) : path.startsWith('/') ? path : `/${path}`
  return `${siteOrigin.replace(/\/+$/, '')}${SITE_API_PREFIX}${p}`
}

export function urlFor(route: Route, apiUrl: string, siteOrigin: string, path: string): string {
  return route === 'site' ? siteUrl(siteOrigin, path) : `${apiUrl.replace(/\/+$/, '')}${path}`
}

/** The order of tries: the route that worked first, then the other, then
 *  both once more. */
export function routeOrder(preferred: Route): Route[] {
  return preferred === 'site' ? ['site', 'api', 'site', 'api'] : ['api', 'site', 'api', 'site']
}

// Waits before each try (the first and the switch to the other route go at once).
const WAITS = [0, 0, 1000, 2500]

/** Gateway answers (the load balancer or nginx, not our server) count as no
 *  answer: the other route may well get through. */
export function isNoAnswerStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504
}

function preferredRoute(session: StoreLike | null): Route {
  try { return session?.getItem(ROUTE_KEY) === 'site' ? 'site' : 'api' } catch { return 'api' }
}

function rememberRoute(session: StoreLike | null, route: Route) {
  try {
    if (route === 'site') session?.setItem(ROUTE_KEY, 'site')
    else session?.removeItem(ROUTE_KEY)
  } catch { /* private mode */ }
}

function errName(e: unknown): string {
  if (e && typeof e === 'object') {
    const n = (e as any).name || 'Error'
    return n === 'AbortError' ? 'timeout' : String(n)
  }
  return 'Error'
}

function defaultDeps(): ReachDeps {
  const w: any = typeof window !== 'undefined' ? window : null
  const safe = (name: 'sessionStorage' | 'localStorage') => {
    try { return w ? (w[name] as StoreLike) : null } catch { return null }
  }
  return {
    fetch: (url, init) => fetch(url, init),
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    session: safe('sessionStorage'),
    local: safe('localStorage'),
    siteOrigin: w?.location?.origin || 'https://www.groundgoat.com',
    online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    waitOnline: (maxMs) => new Promise(resolve => {
      if (!w) return resolve(true)
      const done = (ok: boolean) => { w.removeEventListener('online', onUp); clearTimeout(t); resolve(ok) }
      const onUp = () => done(true)
      const t = setTimeout(() => done(false), maxMs)
      w.addEventListener('online', onUp)
    }),
  }
}

// ---- the sign-up log rows ----------------------------------------------------

export interface ReachEvent { event: 'auth_route_fallback' | 'auth_unreachable'; detail: string; at: number }

export function eventDetail(action: string, email: string | null | undefined, tries: string[], route?: Route): string {
  const typed = (email || '').trim().toLowerCase()
  const via = route ? ` -> answered by ${route === 'site' ? 'www.groundgoat.com' : 'api.groundgoat.com'}` : ''
  return `${action}: ${tries.join(', ')}${via}${typed ? `; typed ${typed}` : ''}`.slice(0, 300)
}

function readPending(local: StoreLike | null): ReachEvent[] {
  try {
    const v = JSON.parse(local?.getItem(PENDING_KEY) || '[]')
    return Array.isArray(v) ? v.filter(x => x && typeof x.event === 'string') : []
  } catch { return [] }
}

function writePending(local: StoreLike | null, list: ReachEvent[]) {
  try {
    if (list.length) local?.setItem(PENDING_KEY, JSON.stringify(list.slice(-10)))
    else local?.removeItem(PENDING_KEY)
  } catch { /* storage full / private mode */ }
}

async function postEvent(d: ReachDeps, apiUrl: string, route: Route, ev: ReachEvent): Promise<boolean> {
  try {
    const r = await d.fetch(urlFor(route, apiUrl, d.siteOrigin, '/api/signup-events/anon'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: ev.event, platform: 'web', detail: ev.detail }),
      keepalive: true,
    })
    // 400 = the server knows nothing of this event (older build): drop it
    return r.ok || r.status === 400 || r.status === 422
  } catch { return false }
}

/** Send the log rows that could not be sent before (oldest first). Never throws. */
export async function flushPending(apiUrl: string, route: Route, deps?: Partial<ReachDeps>): Promise<void> {
  const d = { ...defaultDeps(), ...deps }
  const list = readPending(d.local)
  if (!list.length) return
  const left: ReachEvent[] = []
  for (const ev of list) {
    if (!(await postEvent(d, apiUrl, route, ev))) left.push(ev)
  }
  writePending(d.local, left)
}

async function logEvent(d: ReachDeps, apiUrl: string, route: Route | null, ev: ReachEvent) {
  if (route && (await postEvent(d, apiUrl, route, ev))) return
  writePending(d.local, [...readPending(d.local), ev])
}

// ---- the request --------------------------------------------------------------

async function once(d: ReachDeps, url: string, init: RequestInit, timeoutMs: number, repeat: boolean): Promise<Response> {
  const headers = new Headers(init.headers || {})
  if (repeat) headers.set(REPEAT_HEADER, '1')
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const t = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  try {
    return await d.fetch(url, { ...init, headers, signal: ctrl?.signal })
  } finally {
    if (t) clearTimeout(t)
  }
}

/**
 * Send one sign-in request to our server and return its answer (any status:
 * the caller reads it). Throws ReachError only when no route answered.
 * `path` starts with /api/ (e.g. '/api/auth/forgot-password').
 */
export async function reach(apiUrl: string, path: string, init: RequestInit, opts: ReachOpts): Promise<Response> {
  const d: ReachDeps = { ...defaultDeps(), ...opts.deps }
  const timeoutMs = opts.timeoutMs ?? 12000
  const order = routeOrder(preferredRoute(d.session))
  const tries: string[] = []
  let attempt = 0
  // 'server' only when EVERY try got a real 502 / 503 / 504; any try with no
  // response (a blocking network) keeps main's network line.
  let everyTryGateway = true

  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < order.length; i++) {
      const route = order[i]
      if (WAITS[i]) await d.sleep(WAITS[i])
      try {
        const r = await once(d, urlFor(route, apiUrl, d.siteOrigin, path), init, timeoutMs, attempt > 0)
        attempt++
        // The www route answers 404/405 only when the relay is not there
        // (an older website build): no answer either.
        if (isNoAnswerStatus(r.status) || (route === 'site' && (r.status === 404 || r.status === 405))) {
          if (!isNoAnswerStatus(r.status)) everyTryGateway = false
          tries.push(`${route} ${r.status}`)
          continue
        }
        rememberRoute(d.session, route)
        if (opts.info) { opts.info.repeated = attempt > 1; opts.info.route = route }
        if (tries.length) {
          void logEvent(d, apiUrl, route, {
            event: 'auth_route_fallback', detail: eventDetail(opts.action, opts.email, tries, route), at: Date.now(),
          })
        }
        void flushPending(apiUrl, route, d)
        return r
      } catch (e) {
        attempt++
        everyTryGateway = false
        tries.push(`${route} ${errName(e)}`)
      }
    }
    // Nothing answered. Offline: wait for the connection, then once more.
    if (round === 0 && !d.online()) {
      opts.onOffline?.()
      if (await d.waitOnline(5 * 60 * 1000)) continue
      break
    }
    break
  }

  const kind: ReachFailure = !d.online() ? 'offline' : everyTryGateway && tries.length ? 'server' : 'unreachable'
  void logEvent(d, apiUrl, null, {
    event: 'auth_unreachable', detail: eventDetail(opts.action, opts.email, [...tries, kind]), at: Date.now(),
  })
  throw new ReachError(kind, tries.join(', '))
}

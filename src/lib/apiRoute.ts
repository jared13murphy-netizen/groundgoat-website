// The website asks for its data at its own address, always (owner 12/23).
//
// A paying subscriber on his bank's work computer could open
// www.groundgoat.com but saw an empty site, was signed out, and was shown
// "choose a plan": his bank's security service treated our second address,
// api.groundgoat.com, differently (it removed the sign-in header on the way
// and turned POSTs into GETs; other networks block that address outright).
//
// So there is no second address any more. Every request a page makes for our
// data goes to the address the page itself came from:
//   <API>/api/<path>  ->  <this website>/api/relay/<path>
// and the website's server passes it to ours (lib/authRelay: same limits, the
// visitor's own address kept, the sign-in header passed, never cookies). No
// checking, no fallback, no remembering: one route for every visitor.
//
// It is one wrapper around window.fetch (as lib/timezoneHeader already is),
// so every page, present and future, follows it without knowing. Requests
// the browser makes without fetch (a picture, a map tile inside the map's
// worker, the page-view beacon) ask sameOrigin() for the address. The one
// exception is the live socket (lib/liveEvents): the website's nginx does not
// pass a socket through, so it still connects to our server's address; a
// page works without it.
//
// THE SIGN-OUT RULE, in this same one place for every page: the two reads
// every page uses to decide "is this person signed in?" and "do they have a
// plan?" (ACCOUNT_READS, carrying a sign-in token) only ever come back with
// a REAL answer from our server: a yes (2xx) or its own "not signed in"
// (401/403). No answer, an error, a busy or restarting server is never
// handed to the page: the read is asked again, a few seconds apart, until a
// real answer comes. So no page can sign anyone out, send them to the home,
// sign-in or plans page, or show "no plan / choose a plan", on a failed
// answer. The page keeps its loading state meanwhile.
//
// Import-free, so node runs its tests directly: the path rule (lib/authRelay
// relaySitePath) is handed in, and lib/apiRouteInstall puts it on the page.

/** = lib/authRelay RELAY_PREFIX (the tests hold them equal). */
export const SITE_ROUTE_PREFIX = '/api/relay'

/** lib/authRelay relaySitePath: the website path (/api/relay/...) for a
 *  request to our server, or null when that path is not passed on at all. */
export type SitePathFn = (host: 'api' | 'tiles', pathname: string, method: string) => string | null

export interface RouteDeps {
  /** The browser's own fetch (never the wrapped one). */
  fetch: (input: any, init?: any) => Promise<Response>
  /** Our server's address as the pages were built with it. */
  apiUrl: string
  /** https://www.groundgoat.com (window.location.origin). */
  siteOrigin: string
  sitePath: SitePathFn
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (t: unknown) => void
  /** Told after every ask of an account read: the path and the answer's
   *  status (null = no answer). For lib/pageOutcome's "asked again N times" only;
   *  it decides nothing, and whatever it does cannot change the read. */
  onAccountAsk?: (pathname: string, status: number | null) => void
}

function trimSlash(s: string): string { return s.replace(/\/+$/, '') }

/** The path + query of a request to our server, or null when the URL is not
 *  on our server's address. */
export function apiPathOf(url: string, apiUrl: string): { pathname: string; search: string } | null {
  const base = trimSlash(apiUrl)
  if (!base || typeof url !== 'string' || !url.startsWith(base)) return null
  const rest = url.slice(base.length)
  if (rest && rest[0] !== '/' && rest[0] !== '?') return null // api.groundgoat.com.evil.example
  const hash = rest.indexOf('#')
  const noHash = hash >= 0 ? rest.slice(0, hash) : rest
  const q = noHash.indexOf('?')
  return q >= 0 ? { pathname: noHash.slice(0, q), search: noHash.slice(q) } : { pathname: noHash, search: '' }
}

/** The same request at the website's own address, or null when the URL is
 *  not our server's or the path is one the website never passes on. */
export function siteUrlFor(url: string, method: string, apiUrl: string, siteOrigin: string, sitePath: SitePathFn): string | null {
  const p = apiPathOf(url, apiUrl)
  const path = p && sitePath('api', p.pathname, method)
  return p && path ? `${trimSlash(siteOrigin)}${path}${p.search}` : null
}

// ---- THE SIGN-OUT RULE -------------------------------------------------------------

/** The reads that decide "signed in?" and "has a plan?" on every page. */
export const ACCOUNT_READS: readonly string[] = ['/api/auth/me', '/api/subscriptions/areas']

export function isAccountRead(pathname: string, method: string): boolean {
  const m = String(method || 'GET').toUpperCase()
  return m === 'GET' && ACCOUNT_READS.includes(pathname.replace(/\/+$/, ''))
}

/** Is this status our server's own answer to an account read? Only a yes or
 *  its own "not signed in"; anything else (an error, busy, a gateway) is not. */
export function isRealAccountAnswer(status: number | null): boolean {
  if (status === null) return false
  return (status >= 200 && status < 300) || status === 401 || status === 403
}

/** One ask of an account read may take this long before it is asked again. */
export const ACCOUNT_READ_TIMEOUT_MS = 20000

/** Waits between asks of an account read: 2 s, 4 s, 8 s, then every 15 s. */
export function accountReadWaitMs(attempt: number): number {
  return Math.min(15000, 2000 * Math.pow(2, Math.max(0, Math.min(attempt, 10))))
}

function methodOf(input: any, init?: any): string {
  return String(init?.method || (typeof input === 'object' && input && 'method' in input ? input.method : '') || 'GET').toUpperCase()
}

function urlOf(input: any): string {
  if (typeof input === 'string') return input
  if (input && typeof input.href === 'string') return input.href
  if (input && typeof input.url === 'string') return input.url
  return String(input)
}

function authOf(input: any, init?: any): string | null {
  try {
    const h = init?.headers ?? (input && typeof input === 'object' && 'headers' in input ? input.headers : null)
    if (!h) return null
    if (typeof h.get === 'function') return h.get('authorization') || null
    if (Array.isArray(h)) { const e = h.find((x: any) => String(x?.[0]).toLowerCase() === 'authorization'); return e ? String(e[1]) : null }
    for (const k of Object.keys(h)) if (k.toLowerCase() === 'authorization') return h[k] ? String(h[k]) : null
    return null
  } catch { return null }
}

export interface ApiRouter {
  /** The wrapped fetch. */
  fetch: (input: any, init?: any) => Promise<Response>
  /** The website's own address for a request to our server (unchanged when
   *  the URL is not our server's, or is a path the website never passes on). */
  sameOrigin: (url: string, method?: string) => string
}

export function createApiRouter(deps: RouteDeps): ApiRouter {
  const d = deps

  function sameOrigin(url: string, method: string = 'GET'): string {
    return siteUrlFor(url, method, d.apiUrl, d.siteOrigin, d.sitePath) || url
  }

  /** One request, at the website's own address. */
  function send(input: any, init: any, url: string, method: string): Promise<Response> {
    const via = siteUrlFor(url, method, d.apiUrl, d.siteOrigin, d.sitePath)
    if (!via) return d.fetch(input, init)
    if (typeof input === 'string' || (input && typeof input.href === 'string')) return d.fetch(via, init)
    // a Request object: the same request (method, headers, body) at the new address
    try { return d.fetch(new (input.constructor as any)(via, input), init) } catch { return d.fetch(input, init) }
  }

  /** An account read (THE SIGN-OUT RULE): only a real answer is handed back. */
  async function accountRead(input: any, init: any, url: string, method: string, pathname: string): Promise<Response> {
    const caller: AbortSignal | undefined = init?.signal ?? undefined
    for (let attempt = 0; ; attempt++) {
      let r: Response | null = null
      // each ask has its own time limit, so a dropped connection cannot hold the wait for ever
      const ctrl = new AbortController()
      const stop = () => ctrl.abort()
      caller?.addEventListener('abort', stop, { once: true })
      const limit = d.setTimer(stop, ACCOUNT_READ_TIMEOUT_MS)
      try { r = await send(input, { ...(init || {}), signal: ctrl.signal }, url, method) } catch (e) { if (caller?.aborted) throw e }
      d.clearTimer(limit)
      if (d.onAccountAsk && !caller?.aborted) { try { d.onAccountAsk(pathname, r ? r.status : null) } catch { /* counting only */ } }
      if (r && isRealAccountAnswer(r.status)) return r
      if (caller?.aborted) { if (r) return r; throw new DOMException('Aborted', 'AbortError') }
      await new Promise<void>(resolve => {
        const t = d.setTimer(() => resolve(), accountReadWaitMs(attempt))
        caller?.addEventListener('abort', () => { d.clearTimer(t); resolve() }, { once: true })
      })
      if (caller?.aborted) throw new DOMException('Aborted', 'AbortError')
    }
  }

  function routedFetch(input: any, init?: any): Promise<Response> {
    const url = urlOf(input)
    const method = methodOf(input, init)
    const p = apiPathOf(url, d.apiUrl)
    if (!p) return d.fetch(input, init)
    const plain = typeof input === 'string' || (input && typeof input.href === 'string')
    if (plain && isAccountRead(p.pathname, method) && authOf(input, init)) return accountRead(input, init, url, method, p.pathname)
    return send(input, init, url, method)
  }

  return { fetch: routedFetch, sameOrigin }
}

// Puts lib/apiRoute's rule on the page (12/23): one wrapper around
// window.fetch, installed at module load (lib/timezoneHeader imports this
// first, so it runs before any page asks for anything), plus the address for
// the requests fetch does not make: pictures, map tiles, the page-view
// beacon.
import { createApiRouter, siteUrlFor, isRealAccountAnswer, type ApiRouter } from './apiRoute'
import { relaySitePath } from './authRelay'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

let router: ApiRouter | null = null

/** Wrap window.fetch once. Runs at module load, before any page asks for anything. */
export function installApiRoute(): void {
  if (typeof window === 'undefined') return
  const w = window as any
  if (w.__ggApiRoute) { router = w.__ggApiRoute; return }
  const original: typeof fetch = window.fetch.bind(window)
  const r = createApiRouter({
    fetch: original,
    apiUrl: API_URL,
    siteOrigin: window.location.origin,
    sitePath: relaySitePath,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as any),
    // lib/pageOutcome's "asked again N times, last answer S": how often an
    // account read got no real answer and was asked again (a count, nothing else).
    onAccountAsk: (_path, status) => {
      if (isRealAccountAnswer(status)) return
      const a = (w.__ggAccountAsks ||= { n: 0, last: null })
      a.n += 1
      a.last = status
    },
  })
  router = r
  w.__ggApiRoute = r
  window.fetch = ((input: any, init?: any) => r.fetch(input, init)) as typeof fetch
  installPictureRoute()
}

/** Pictures: an <img> is not a fetch, so the wrapper never sees it. Every
 *  picture whose address is our server's (built by a page, or handed back in
 *  one of our server's answers, like a firm logo) is given the website's own
 *  address at the moment its address is set, on every page, in this one
 *  place. A picture that still fails at our server's address (written into
 *  the page some other way) is asked for once more at the website's own. */
function installPictureRoute(): void {
  const own = (v: unknown): unknown =>
    typeof v === 'string' ? (siteUrlFor(v, 'GET', API_URL, window.location.origin, relaySitePath) || v) : v
  try {
    const proto = HTMLImageElement.prototype
    const desc = Object.getOwnPropertyDescriptor(proto, 'src')
    if (desc?.set && desc.get) {
      const set = desc.set, get = desc.get
      Object.defineProperty(proto, 'src', {
        configurable: true, enumerable: desc.enumerable,
        get() { return get.call(this) },
        set(v) { set.call(this, own(v)) },
      })
    }
    const setAttr = proto.setAttribute
    proto.setAttribute = function (name: string, value: string) {
      return setAttr.call(this, name, String(name).toLowerCase() === 'src' ? (own(value) as string) : value)
    }
  } catch { /* an old browser: the retry below still covers it */ }
  try {
    document.addEventListener('error', (ev) => {
      const el = ev.target as any
      if (!el || el.tagName !== 'IMG' || el.dataset?.ggRouted) return
      const src: string = el.currentSrc || el.getAttribute?.('src') || ''
      const via = siteUrlFor(src, 'GET', API_URL, window.location.origin, relaySitePath)
      if (!via) return
      el.dataset.ggRouted = '1'
      ev.stopPropagation() // the page's own "no picture" handling waits for the second try
      el.src = via
    }, true)
  } catch { /* no document */ }
}

/** The website's own address for a request to our server that the browser
 *  makes without fetch (a picture, a map tile, a beacon). On the server
 *  (page rendering) the address is left as it is. */
export function sameOrigin(url: string, method: string = 'GET'): string {
  if (router) return router.sameOrigin(url, method)
  if (typeof window === 'undefined') return url
  return siteUrlFor(url, method, API_URL, window.location.origin, relaySitePath) || url
}

installApiRoute()

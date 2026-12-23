// Puts lib/apiRoute's rule on the page (12/23): one wrapper around
// window.fetch, installed at module load (lib/timezoneHeader imports this
// first, so it runs before any page asks for anything), plus the address for
// the requests fetch does not make: pictures, map tiles, the page-view
// beacon, the live socket.
import { createApiRouter, siteUrlFor, type ApiRouter } from './apiRoute'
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
  })
  router = r
  w.__ggApiRoute = r
  window.fetch = ((input: any, init?: any) => r.fetch(input, init)) as typeof fetch
  installPictureRoute()
}

/** A safety net for pictures: an <img> that still points at our server's
 *  address (a new page that forgot sameOrigin) and fails to load is asked
 *  for once more at the website's own address. */
function installPictureRoute(): void {
  try {
    document.addEventListener('error', (ev) => {
      const el = ev.target as any
      if (!el || el.tagName !== 'IMG' || el.dataset?.ggRouted) return
      const src: string = el.currentSrc || el.src || ''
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

/** The live socket at the website's own address (next.config.js passes
 *  /ws/listings on to our server). */
export function sameOriginSocket(path: string): string {
  if (typeof window === 'undefined') return `${API_URL.replace(/^http/, 'ws')}${path}`
  return `${window.location.origin.replace(/^http/, 'ws')}${path}`
}

installApiRoute()

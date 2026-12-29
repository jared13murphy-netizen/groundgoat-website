/**
 * Browser side of esriImagery.ts: ONE session manager per page run, shared
 * by every map on the page, and the two helpers each MapLibre map uses:
 *
 *   const map = new maplibregl.Map({ ..., transformRequest: esriTransformRequest,
 *     style: { sources: { sat: imageryRasterSource() }, ... } })
 *   const detach = attachEsriImagery(map, 'sat')   // call detach() on unmount
 *
 * The map is created at once with whatever imagery is ready: the paid
 * template if the session already arrived (e.g. moving between maps on the
 * same page run), a local see-through placeholder while a signed-in user's
 * session is still on its way (at most 4 s; no keyless tile is fetched), else
 * today's keyless one (signed out, flag off). If the source changes later
 * (session arrives, wait ends, or it ends and we fall back) the raster
 * source's tiles are swapped once. Token refreshes change nothing on the
 * map: transformRequest reads the current token.
 */
import { sameOrigin } from './apiRouteInstall'
import maplibregl from '@/lib/maplibre'
import {
  ImagerySessionManager, KEYLESS_IMAGERY_ATTRIBUTION, KEYLESS_IMAGERY_TILE_URL,
  PENDING_IMAGERY_PROTOCOL, tileUrlForMap,
  type ImageryState, type SessionResponse,
} from './esriImagery'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

/** Remembers that the server's last answer was "no paid imagery" (flag off,
 *  budget): the next load then shows keyless imagery at once instead of
 *  waiting. Not a secret — only '1' or absent. */
const PAID_OFF_KEY = 'gg_esri_imagery_off'

function rememberAnswer(r: SessionResponse): void {
  try {
    if (r.enabled === false) localStorage.setItem(PAID_OFF_KEY, '1')
    else if (r.enabled && r.mode === 'esri') localStorage.removeItem(PAID_OFF_KEY)
  } catch { /* storage blocked: nothing to remember */ }
}

/** Signed in (a stored sign-in) and the server did not last say "off". */
function shouldWaitForPaid(): boolean {
  try {
    return !!localStorage.getItem('auth_token') && localStorage.getItem(PAID_OFF_KEY) !== '1'
  } catch { return false }
}

// 1x1 fully transparent PNG: every placeholder tile while the paid session
// is on its way. Answered in the page, never sent over the network.
const BLANK_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='
let pendingProtocolAdded = false
function addPendingProtocol(): void {
  if (pendingProtocolAdded) return
  pendingProtocolAdded = true
  try {
    const bin = atob(BLANK_PNG_B64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    maplibregl.addProtocol(PENDING_IMAGERY_PROTOCOL, async () => ({ data: bytes.buffer.slice(0) }))
  } catch { /* the wait still ends in keyless/paid imagery; tiles just error */ }
}

async function fetchSession(runId: string): Promise<SessionResponse> {
  const controller = new AbortController()
  // 10 s: only for a server that never answers. A slow answer (a busy
  // page, a slow link) is still worth waiting for — at 6 s a 6 s answer was
  // aborted on every try and the map never switched to paid (sandbox 12/1).
  const t = setTimeout(() => controller.abort(), 10_000)
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    try {
      const jwt = localStorage.getItem('auth_token')
      if (jwt) headers.Authorization = `Bearer ${jwt}`
    } catch { /* storage blocked: signed-out limits apply */ }
    const res = await fetch(`${API_URL}/api/map/basemap-session`, {
      method: 'POST', headers, body: JSON.stringify({ client_run_id: runId }),
      signal: controller.signal, cache: 'no-store',
    })
    // The answer is here: the time limit is for a server that never
    // answers, not for a busy page. The Explore Map's start-up keeps the
    // main thread busy for seconds, and the 6 s abort could fire before
    // the body was read, throwing away a good session (sandbox 12/1: the
    // map then stayed on keyless imagery until the 5-minute retry).
    clearTimeout(t)
    if (!res.ok) throw new Error(`basemap-session ${res.status}`)
    const body = (await res.json()) as SessionResponse
    rememberAnswer(body)
    return body
  } finally {
    clearTimeout(t)
  }
}

let manager: ImagerySessionManager | null = null

/** The page-run manager (created and started on first use, browser only). */
export function esriImagery(): ImagerySessionManager | null {
  if (typeof window === 'undefined') return null
  if (!manager) {
    addPendingProtocol()
    manager = new ImagerySessionManager({ fetchSession })
    // Signed in: no keyless current imagery until the session call settles
    // (at most 4 s). Signed out / server last said off: keyless at once.
    void manager.start({ waitForPaid: shouldWaitForPaid() })
    try {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') manager?.onVisible()
      })
    } catch { /* no document: nothing to watch */ }
  }
  return manager
}

/** Start the session early (e.g. at app load) without building a map. */
export function warmEsriImagery(): void { esriImagery() }

// Also every map's one place for "which address": tiles from our own server
// are asked for at the website's own address (lib/apiRoute; the map's worker
// fetches them, not window.fetch).
export const esriTransformRequest = (url: string, resourceType?: string) => {
  const esri = esriImagery()?.transformRequest(url, resourceType)
  if (esri) return esri
  const own = sameOrigin(url)
  return own !== url ? { url: own } : undefined
}

/** A tile from our own server that needs the person's sign-in: asked for at
 *  the website's own address, with the sign-in attached. A map's
 *  transformRequest must use this BEFORE esriTransformRequest for such tiles
 *  (that one also answers for our tiles, without the sign-in). */
export const ownTileRequest = (url: string): { url: string; headers: Record<string, string> } => {
  let token: string | null = null
  try { token = localStorage.getItem('auth_token') } catch { /* storage blocked: no sign-in to attach */ }
  return { url: sameOrigin(url), headers: token ? { Authorization: `Bearer ${token}` } : {} }
}

export function currentImagery(): ImageryState {
  return esriImagery()?.state() ?? {
    mode: 'fallback', tileUrl: KEYLESS_IMAGERY_TILE_URL, tileSize: 256,
    attribution: KEYLESS_IMAGERY_ATTRIBUTION, waybackEnabled: true,
  }
}

/** The current imagery tile template (paid, or the local placeholder while
 *  a signed-in user's session is on its way), or `fallback` (the page's own
 *  keyless URL, so a page is unchanged while the paid imagery is off). */
export function imageryTileUrl(fallback: string): string {
  return tileUrlForMap(currentImagery(), fallback)
}

export function imageryAttribution(fallback?: string): string | undefined {
  const s = currentImagery()
  return s.mode === 'fallback' ? fallback : s.attribution
}

/** For maps built with `attributionControl: false`: unchanged (false)
 *  while the paid imagery is off; a compact control while it is on, since
 *  Esri requires its attribution wherever its imagery shows. */
export function imageryAttributionControl(): false | { compact: boolean } {
  return currentImagery().mode === 'esri' ? { compact: true } : false
}

/** A raster source spec for the current imagery (no token in it). */
export function imageryRasterSource(extra: Record<string, unknown> = {}) {
  const s = currentImagery()
  return { type: 'raster' as const, tiles: [s.tileUrl], tileSize: 256, attribution: s.attribution, ...extra }
}

type RasterLike = { setTiles?: (t: string[]) => unknown; attribution?: string; _options?: { attribution?: string } }

/** Set a raster source's attribution so it survives the next setTiles.
 *  MapLibre's setTiles re-runs load(), which copies `attribution` back from
 *  the source's construction options (_options) — setting only
 *  `source.attribution` is overwritten, and the map kept showing the old
 *  keyless credit after the paid imagery arrived (sandbox 11/30). Call this
 *  BEFORE setTiles. */
export function setSourceAttribution(source: unknown, attribution: string): void {
  const src = source as RasterLike | undefined
  if (!src) return
  src.attribution = attribution
  if (src._options && typeof src._options === 'object') src._options.attribution = attribution
}
type MapLike = { getSource: (id: string) => unknown; once?: (ev: 'remove' | 'load', fn: () => void) => unknown;
  getContainer?: () => HTMLElement }

/** "Powered by Esri" must stay visible while the paid imagery shows. MapLibre
 *  collapses its attribution to an "i" button on narrow maps (< 640 px, so
 *  every phone) and on maps built with { compact: true } once the user
 *  moves the map, which hid the credit (sandbox 11/30). This small label sits
 *  bottom-left only while the paid imagery is on AND the attribution text is
 *  collapsed; otherwise it is hidden. Returns a cleanup function. */
function poweredByEsriBadge(map: MapLike, isPaid: () => boolean): { update: () => void; remove: () => void } {
  const noop = { update: () => {}, remove: () => {} }
  let container: HTMLElement | undefined
  try { container = map.getContainer?.() } catch { container = undefined }
  if (!container || typeof document === 'undefined') return noop
  const badge = document.createElement('div')
  badge.className = 'gg-esri-powered-by'
  badge.textContent = 'Powered by Esri'
  // Sits in MapLibre's bottom-right control corner, just left of the "i"
  // attribution button. Bottom-left was covered by the Explore Map's
  // left-side panels (Listing Detail, Comparable Sales) on desktop, so the
  // credit vanished whenever a panel was open (sandbox 12/1).
  const corner = container.querySelector('.maplibregl-ctrl-bottom-right')
  const style = 'pointer-events:none;font:10px/14px system-ui,sans-serif;color:#222;'
    + 'background:rgba(255,255,255,0.75);padding:0 5px;border-radius:3px;display:none'
  if (corner) {
    badge.classList.add('maplibregl-ctrl')
    badge.setAttribute('style', `${style};margin:0 6px 15px 0;float:right;clear:none`)
    corner.appendChild(badge)
  } else {
    badge.setAttribute('style', `position:absolute;left:6px;bottom:4px;z-index:2;${style}`)
    container.appendChild(badge)
  }
  // A compact control opens expanded (MapLibre) — on the admin maps that
  // is a long white box over the map's legend until the first drag
  // (sandbox 11/30). While the paid imagery is on, fold it once; this
  // label keeps the credit visible and the "i" still opens the full text.
  let folded = false
  const update = () => {
    const attrib = container!.querySelector('.maplibregl-ctrl-attrib')
    if (!folded && attrib && isPaid() && attrib.classList.contains('maplibregl-compact')
        && attrib.classList.contains('maplibregl-compact-show')) {
      folded = true
      attrib.classList.remove('maplibregl-compact-show')
      attrib.removeAttribute('open')
    }
    const textShown = !!attrib && (!attrib.classList.contains('maplibregl-compact')
      || attrib.classList.contains('maplibregl-compact-show'))
    badge.style.display = isPaid() && !textShown ? 'block' : 'none'
  }
  let obs: MutationObserver | null = null
  try {
    obs = new MutationObserver(update)
    obs.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  } catch { obs = null }
  update()
  return { update, remove: () => { try { obs?.disconnect(); badge.remove() } catch { /* gone */ } } }
}

/** Keep `sourceId` on the current imagery. `isOverridden()` lets a page that
 *  shows another imagery in the same source (Explore Map's past-year
 *  Wayback) stop the swap while that is shown. Returns an unsubscribe. */
export function attachEsriImagery(map: MapLike, sourceId: string,
                                  isOverridden: () => boolean = () => false,
                                  onPaid?: () => void): () => void {
  const m = esriImagery()
  if (!m) return () => {}
  let applied = currentImagery().tileUrl
  // `onPaid` (maps built with attributionControl: false) adds the Esri
  // attribution control when the paid imagery arrives after the map was
  // built; built in paid mode, imageryAttributionControl() already did.
  let paidSeen = currentImagery().mode === 'esri'
  let waitingForLoad = false
  let done = false
  const apply = (s: ImageryState) => {
    if (s.mode === 'esri' && !paidSeen) {
      paidSeen = true
      try { onPaid?.() } catch { /* never break the map over a credit line */ }
    }
    if (isOverridden() || s.tileUrl === applied) return
    let src: RasterLike | undefined
    try { src = map.getSource(sourceId) as RasterLike | undefined } catch { src = undefined }
    if (!src?.setTiles) {
      // MapLibre builds an inline style on the NEXT animation frame, so a
      // session that lands before that finds no source yet. There is no
      // later state change to retry on, and the map stayed on today's
      // keyless imagery for good (sandbox 12/1: 2 of 9 Explore Map loads).
      // Retry once the style has loaded.
      if (!waitingForLoad && !done) {
        waitingForLoad = true
        try {
          map.once?.('load', () => { waitingForLoad = false; if (!done) apply(currentImagery()) })
        } catch { waitingForLoad = false }
      }
      return
    }
    try {
      // The attribution control re-reads this on the source's data event,
      // which setTiles fires — "Powered by Esri" follows the swap.
      setSourceAttribution(src, s.attribution)
      src.setTiles([s.tileUrl])
      applied = s.tileUrl
    } catch { /* map gone: nothing to do */ }
  }
  // The session may have arrived between the style being built and now.
  apply(m.state())
  const badge = poweredByEsriBadge(map, () => currentImagery().mode === 'esri')
  const unsub = m.subscribe((s) => { apply(s); badge.update() })
  const unsubscribe = () => { if (done) return; done = true; unsub(); badge.remove() }
  try { map.once?.('remove', unsubscribe) } catch { /* fine: caller unsubscribes */ }
  return unsubscribe
}

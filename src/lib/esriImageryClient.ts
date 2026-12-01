/**
 * Browser side of esriImagery.ts: ONE session manager per page run, shared
 * by every map on the page, and the two helpers each MapLibre map uses:
 *
 *   const map = new maplibregl.Map({ ..., transformRequest: esriTransformRequest,
 *     style: { sources: { sat: imageryRasterSource() }, ... } })
 *   const detach = attachEsriImagery(map, 'sat')   // call detach() on unmount
 *
 * The map is created at once with whatever imagery is ready (the paid
 * template if the session already arrived, else today's keyless one) and
 * never waits. If the source changes later (session arrives, or it ends and
 * we fall back) the raster source's tiles are swapped once. Token refreshes
 * change nothing on the map: transformRequest reads the current token.
 */
import {
  ImagerySessionManager, KEYLESS_IMAGERY_ATTRIBUTION, KEYLESS_IMAGERY_TILE_URL,
  type ImageryState, type SessionResponse,
} from './esriImagery'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

async function fetchSession(runId: string): Promise<SessionResponse> {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), 6_000)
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
    if (!res.ok) throw new Error(`basemap-session ${res.status}`)
    return (await res.json()) as SessionResponse
  } finally {
    clearTimeout(t)
  }
}

let manager: ImagerySessionManager | null = null

/** The page-run manager (created and started on first use, browser only). */
export function esriImagery(): ImagerySessionManager | null {
  if (typeof window === 'undefined') return null
  if (!manager) {
    manager = new ImagerySessionManager({ fetchSession })
    void manager.start()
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

export const esriTransformRequest = (url: string, resourceType?: string) =>
  esriImagery()?.transformRequest(url, resourceType)

export function currentImagery(): ImageryState {
  return esriImagery()?.state() ?? {
    mode: 'fallback', tileUrl: KEYLESS_IMAGERY_TILE_URL, tileSize: 256,
    attribution: KEYLESS_IMAGERY_ATTRIBUTION, waybackEnabled: true,
  }
}

/** The current imagery tile template, or `fallback` (the page's own
 *  keyless URL, so a page is unchanged while the paid imagery is off). */
export function imageryTileUrl(fallback: string): string {
  const s = currentImagery()
  return s.mode === 'esri' ? s.tileUrl : fallback
}

export function imageryAttribution(fallback?: string): string | undefined {
  const s = currentImagery()
  return s.mode === 'esri' ? s.attribution : fallback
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
type MapLike = { getSource: (id: string) => unknown; once?: (ev: 'remove', fn: () => void) => unknown }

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
  const apply = (s: ImageryState) => {
    if (s.mode === 'esri' && !paidSeen) {
      paidSeen = true
      try { onPaid?.() } catch { /* never break the map over a credit line */ }
    }
    if (isOverridden() || s.tileUrl === applied) return
    try {
      const src = map.getSource(sourceId) as RasterLike | undefined
      if (src?.setTiles) {
        // The attribution control re-reads this on the source's data event,
        // which setTiles fires — "Powered by Esri" follows the swap.
        setSourceAttribution(src, s.attribution)
        src.setTiles([s.tileUrl])
        applied = s.tileUrl
      }
    } catch { /* map gone or style not loaded yet: next change retries */ }
  }
  // The session may have arrived between the style being built and now.
  apply(m.state())
  const unsubscribe = m.subscribe(apply)
  try { map.once?.('remove', unsubscribe) } catch { /* fine: caller unsubscribes */ }
  return unsubscribe
}

// Deep-link focus (?focusLat=&focusLng=&focusZoom=, /go share links).
// Root cause of "the map stays at the U.S. view" (sandbox D11): the page set
// the target and then CLEARED it after 10 s; the map only flies once its
// 'load' event has fired, and a slow first load (or a background tab, where
// the browser pauses the map's animation frames) took longer than that, so
// the target was gone before the map was ready. Now the target stays until
// the map reports it has flown there; nothing times it out.
// Import-free so node can test it directly.

export interface FocusTarget { lat: number; lng: number; zoom: number }

/** Read and check the focus query (null when absent or not a real place). */
export function parseFocusParams(get: (key: string) => string | null): FocusTarget | null {
  const latStr = get('focusLat')
  const lngStr = get('focusLng')
  if (!latStr || !lngStr) return null
  const lat = Number(latStr)
  const lng = Number(lngStr)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  const z = Number(get('focusZoom') || '15')
  const zoom = Number.isFinite(z) ? Math.min(20, Math.max(1, z)) : 15
  return { lat, lng, zoom }
}

/** Should the map fly now? Only once it is ready, and once per target. */
export function shouldFly(target: FocusTarget | null | undefined, mapReady: boolean, lastFlown: FocusTarget | null): boolean {
  if (!target || !mapReady) return false
  return target !== lastFlown
}

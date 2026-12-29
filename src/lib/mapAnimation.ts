/**
 * The ONE way to animate a map layer frame by frame (12/29).
 *
 * Until a MapLibre map goes idle for the first time it re-places ALL its labels
 * on EVERY frame (after that, every 300 ms). An animation that repaints from
 * the start keeps that first idle from ever coming: the green today-dot pulse
 * did, for a layer that is hidden in 2D, and the parcel map crawled. So:
 *   - nothing animates before the map's first idle;
 *   - the loop stops while none of its layers is visible, and starts again
 *     when one is shown;
 *   - nothing animates for someone whose device asks for reduced motion (the
 *     layer keeps the look it was given).
 */
export interface AnimatedMap {
  on(type: any, fn: any): any
  off(type: any, fn: any): any
  once(type: any, fn: any): any
  getLayer(id: string): any
  getLayoutProperty(id: string, name: any): any
  triggerRepaint(): void
}

/** Maps seen idle: a second animation must not wait for an idle the first one now prevents. */
const idled = new WeakSet<object>()

/** Runs `frame(now)` every animation frame while a layer of `layerIds` is visible. Returns stop(). */
export function animateMapLayers(map: AnimatedMap, layerIds: string[], frame: (now: number) => void): () => void {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return () => {}
  let raf = 0
  let stopped = false
  const visible = () => {
    try {
      return layerIds.some((id) => !!map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none')
    } catch { return false /* style swapping or map removed */ }
  }
  const step = (now: number) => {
    raf = 0
    if (stopped || !visible()) return
    raf = requestAnimationFrame(step) // before frame(): its style change may call wake()
    try { frame(now) } catch {/* style swapping: next frame */}
  }
  // 'styledata' fires when a layer is added, shown or hidden.
  const wake = () => { if (!stopped && !raf && visible()) raf = requestAnimationFrame(step) }
  const start = () => {
    idled.add(map)
    if (stopped) return
    map.on('styledata', wake)
    wake()
  }
  if (idled.has(map)) start()
  else {
    map.once('idle', start)
    map.triggerRepaint() // already idle -> still fires idle
  }
  return () => {
    stopped = true
    if (raf) cancelAnimationFrame(raf)
    try { map.off('idle', start); map.off('styledata', wake) } catch {/* map removed */}
  }
}

/**
 * A map pop-up never sits under anything that floats on the map (owner 12/30):
 * the icon bar, the account button, the logo, the zoom buttons, the bottom
 * buttons. One rule for every pop-up: whenever one appears or changes size,
 * the map moves just enough to leave it in the clear. Marks: data-gg-map-control
 * (and the account button's data-gg-nav-avoid).
 */
export interface Box { left: number; top: number; right: number; bottom: number }

const GAP = 8
const CONTROLS = '[data-gg-map-control], [data-gg-nav-avoid] > button, [data-gg-sandbox], .maplibregl-ctrl-group'

/** How far the card has to move on screen, [right, down], to be inside `view` and off every control. */
export function popupShift(card: Box, view: Box, controls: Box[]): [number, number] {
  const w = card.right - card.left
  const h = card.bottom - card.top
  const left = Math.max(view.left + GAP, Math.min(card.left, view.right - GAP - w))
  const over = controls.filter((c) => c.left < left + w + GAP && c.right > left - GAP)
  const upper = (c: Box) => (c.top + c.bottom) / 2 < (view.top + view.bottom) / 2
  const highest = Math.max(view.top + GAP, ...over.filter(upper).map((c) => c.bottom + GAP))
  const lowest = Math.min(view.bottom - GAP, ...over.filter((c) => !upper(c)).map((c) => c.top - GAP))
  // The top wins when a card is taller than the room: its X is up there.
  const top = Math.max(highest, Math.min(card.top, lowest - h))
  return [Math.round(left - card.left), Math.round(top - card.top)]
}

type Pannable = { getContainer(): HTMLElement; panBy(offset: [number, number], options?: { duration: number }): unknown }

/** Watches this map's pop-ups. Not the ones that follow the mouse. Returns the undo. */
export function keepPopupsClear(map: Pannable): () => void {
  let frame = 0
  const changed = new Set<HTMLElement>()
  const fit = () => {
    frame = 0
    changed.forEach((el) => {
      if (!el.isConnected) return
      const controls = Array.from(document.querySelectorAll<HTMLElement>(CONTROLS))
        .map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
      const [dx, dy] = popupShift(el.getBoundingClientRect(), map.getContainer().getBoundingClientRect(), controls)
      // The camera goes the other way to the card.
      if (dx || dy) map.panBy([-dx, -dy], { duration: 300 })
    })
    changed.clear()
  }
  const watch = new MutationObserver((changes) => {
    for (const change of changes) {
      const at = change.target instanceof Element ? change.target : change.target.parentElement
      const nodes = [at, ...Array.from(change.addedNodes)].filter((n): n is Element => n instanceof Element)
      for (const n of nodes) {
        const popup = n.closest('.maplibregl-popup') as HTMLElement | null
        if (popup && !popup.classList.contains('neighbor-popup')) changed.add(popup)
      }
    }
    if (changed.size && !frame) frame = requestAnimationFrame(fit)
  })
  watch.observe(map.getContainer(), { childList: true, subtree: true })
  return () => { watch.disconnect(); cancelAnimationFrame(frame) }
}

'use client'

// A browser keeps only about 16 live maps on one page (each is a WebGL
// context). On Auction Staging every open tract holds two maps, so after
// roughly eight tracts the browser killed the oldest ones — "Too many active
// WebGL contexts. Oldest context will be lost" — and the page stopped working
// until a refresh (Haley, 12/7; reproduced with 9 open tracts).
//
// This keeps the page under the limit: when too many maps are alive, the ones
// that are scrolled far out of view AND have nothing unsaved are put away
// (their map is released). Scrolling back to one brings it straight back from
// the saved data. A map with unsaved work, or one on screen, is never touched.

import { useEffect, type RefObject } from 'react'

export const MAP_BUDGET = 12

export type MapEntry = {
  id: number
  visible: boolean
  lastVisibleAt: number
  canPark: () => boolean
  park: () => void
}

/** Which maps to put away so at most `budget` stay alive: off-screen ones
 *  with nothing unsaved, the longest-unseen first. */
export function pickToPark(entries: MapEntry[], budget: number = MAP_BUDGET): MapEntry[] {
  const over = entries.length - budget
  if (over <= 0) return []
  return entries
    .filter((e) => !e.visible && e.canPark())
    .sort((a, b) => a.lastVisibleAt - b.lastVisibleAt)
    .slice(0, over)
}

const live = new Map<number, MapEntry>()
let nextId = 1

function enforce() {
  for (const e of pickToPark(Array.from(live.values()))) {
    live.delete(e.id)
    try { e.park() } catch { /* a map that will not park is left alone */ }
  }
}

/** Call from a component that owns one map. `active` = its map is mounted.
 *  `park` must unmount the map (the component remounts it when it is next
 *  scrolled into view). `canParkRef.current()` says whether that is safe. */
export function useMapBudget(
  active: boolean,
  wrapperRef: RefObject<HTMLElement | null>,
  canParkRef: RefObject<() => boolean>,
  park: () => void,
): void {
  useEffect(() => {
    if (!active) return
    const el = wrapperRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const entry: MapEntry = {
      id: nextId++,
      visible: true,
      lastVisibleAt: Date.now(),
      canPark: () => { try { return !!canParkRef.current?.() } catch { return false } },
      park,
    }
    live.set(entry.id, entry)
    const io = new IntersectionObserver((list) => {
      for (const x of list) {
        entry.visible = x.isIntersecting
        if (x.isIntersecting) entry.lastVisibleAt = Date.now()
      }
      enforce()
    }, { rootMargin: '600px 0px' })
    io.observe(el)
    enforce()
    return () => { io.disconnect(); live.delete(entry.id) }
    // park / refs are stable for the life of the mounted map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])
}

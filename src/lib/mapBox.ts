// Map boxes sent to the server (owner 12/23 live check, Kentucky): the first
// "hunting land sales in kentucky" dots request asked for
//   min_lat=41.706 max_lat=39.147 min_lng=-89.571 max_lng=-92.774
// — the map was still on Story County, IA, and the search clipped that old
// view to Kentucky's bounds. The two boxes do not touch, so the clip came out
// inside-out, the server answered 0 and the map showed no sales until the
// camera landed. One rule for every box the map sends: a box that is
// inside-out, has no area, or holds a non-number is never sent.

export interface Box { south: number; north: number; west: number; east: number }

/** True when the box can be asked for: four finite numbers, south < north
 *  and west < east (the map never crosses the antimeridian). */
export function isUsableBox(b: Box | null | undefined): b is Box {
  if (!b) return false
  const { south, north, west, east } = b
  if (![south, north, west, east].every((v) => typeof v === 'number' && Number.isFinite(v))) return false
  return south < north && west < east
}

/** The part of `view` inside `target`, or null when the two do not overlap
 *  (never an inside-out box). */
export function intersectBoxes(view: Box, target: Box): Box | null {
  const out = {
    south: Math.max(view.south, target.south),
    north: Math.min(view.north, target.north),
    west: Math.max(view.west, target.west),
    east: Math.min(view.east, target.east),
  }
  return isUsableBox(out) ? out : null
}

/** The box a search's first dots request asks for: the current view clipped
 *  to the search area when the map is already over it; the search area
 *  itself when the map is somewhere else (a stale view from the last search,
 *  or a map not laid out yet). Null only when neither is a usable box. */
export function searchDotsBox(view: Box | null | undefined, target: Box): Box | null {
  if (isUsableBox(view)) {
    const clipped = intersectBoxes(view, target)
    if (clipped) return clipped
  }
  return isUsableBox(target) ? target : null
}

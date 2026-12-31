// The explore map's loaded-ground record: fixed half-degree cells. A request
// always asks for whole cells, so "this cell is loaded" means all of it is
// (12/31: asking for the visible part only and marking the whole cell left
// sale pins missing after a short move).

export interface Box { min_lat: number; max_lat: number; min_lng: number; max_lng: number }

export const CELL_DEG = 0.5

/** The box grown outward to cell edges: what to ask the server for. */
export function snapToCells(b: Box): Box {
  const down = (v: number) => Math.floor(v / CELL_DEG) * CELL_DEG
  const up = (v: number) => Math.ceil(v / CELL_DEG) * CELL_DEG
  return { min_lat: down(b.min_lat), max_lat: up(b.max_lat), min_lng: down(b.min_lng), max_lng: up(b.max_lng) }
}

/** The cells lying wholly inside the box: the only ones its answer covers. */
export function cellsWithin(b: Box): string[] {
  const keys: string[] = []
  for (let lat = Math.ceil(b.min_lat / CELL_DEG); (lat + 1) * CELL_DEG <= b.max_lat; lat++) {
    // num-ok: a map cell's index, never shown
    for (let lng = Math.ceil(b.min_lng / CELL_DEG); (lng + 1) * CELL_DEG <= b.max_lng; lng++) keys.push(`${lat},${lng}`)
  }
  return keys
}

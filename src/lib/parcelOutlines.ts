// Which parcel did staff click? Its current id, for Snap to parcel (which then
// takes the parcel's exact outline from our server). Never drawn: the lines on
// screen are the Explore map's (lib/parcelLines), whose tiles carry no id.
//
// Read from the staff-only parcel tile of our server, which has every parcel,
// small lots in town too (the customer lookup leaves those out). Asked for
// with fetchWithAuth like any other read, so the sign-in renews itself.
//
// Free of app imports (node runs the tests directly).
import { VectorTile } from '@mapbox/vector-tile'
import PbfReader from 'pbf'

type Pt = [number, number]
export interface Outline {
  id: string
  parcelnumb: string | null
  owner: string | null
  polygons: Pt[][][]
}

/** Tiles this small answer quickly, in town too. */
const ZOOM = 15
const KEEP_MS = 10 * 60 * 1000
const KEEP_TILES = 80

const tileX = (lng: number, z: number) => ((lng + 180) / 360) * 2 ** z
const tileY = (lat: number, z: number) => {
  const s = Math.sin((lat * Math.PI) / 180)
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z
}
const lngOf = (x: number, z: number) => (x / 2 ** z) * 360 - 180
const latOf = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI

export function readOutlines(bytes: ArrayBuffer, z: number, x: number, y: number): Outline[] {
  const layer = new VectorTile(new PbfReader(new Uint8Array(bytes))).layers.parcels
  const out: Outline[] = []
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i)
    if (f.type !== 3 || !f.properties.ll_uuid) continue
    const polygons: Pt[][][] = []
    let area = 0
    for (const ring of f.loadGeometry()) {
      const pts = ring.map((p): Pt => [lngOf(x + p.x / layer.extent, z), latOf(y + p.y / layer.extent, z)])
      let a = 0
      for (let k = 0; k < ring.length - 1; k++) a += ring[k].x * ring[k + 1].y - ring[k + 1].x * ring[k].y
      // the first ring, and every ring turning the same way, starts a polygon
      if (!polygons.length || Math.sign(a) === Math.sign(area)) { area = a; polygons.push([pts]) }
      else polygons[polygons.length - 1].push(pts)
    }
    out.push({
      id: String(f.properties.ll_uuid), polygons,
      parcelnumb: f.properties.parcelnumb == null ? null : String(f.properties.parcelnumb),
      owner: f.properties.owner == null ? null : String(f.properties.owner),
    })
  }
  return out
}

function inRing([px, py]: Pt, r: Pt[]): boolean {
  let hit = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}
const size = (o: Outline) => o.polygons.reduce((sum, [r]) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return sum + Math.abs(a) / 2
}, 0)
const word = (v: unknown) => (v == null || v === '' ? null : String(v))
const holds = (o: Outline, at: Pt) => o.polygons.some(([outer, ...holes]) => inRing(at, outer) && !holes.some((h) => inRing(at, h)))

export interface OutlineDeps {
  /** One tile's bytes; throws when it could not be read. */
  read: (z: number, x: number, y: number) => Promise<ArrayBuffer>
  now: () => number
}

export function createParcelOutlines(d: OutlineDeps) {
  const tiles = new Map<string, { at: number; outlines: Outline[] }>()
  const asking = new Map<string, Promise<Outline[]>>()
  const key = (z: number, x: number, y: number) => `${z}/${x}/${y}`

  function kept(z: number, x: number, y: number): Outline[] | null {
    const t = tiles.get(key(z, x, y))
    return t && d.now() - t.at < KEEP_MS ? t.outlines : null
  }
  function load(z: number, x: number, y: number): Promise<Outline[]> {
    const have = kept(z, x, y)
    if (have) return Promise.resolve(have)
    const k = key(z, x, y)
    let p = asking.get(k)
    if (!p) {
      p = (async () => {
        const outlines = readOutlines(await d.read(z, x, y), z, x, y)
        // The server also answers a failed read with an empty tile: not kept.
        if (outlines.length) {
          tiles.delete(k)
          tiles.set(k, { at: d.now(), outlines })
          if (tiles.size > KEEP_TILES) tiles.delete(tiles.keys().next().value as string)
        }
        return outlines
      })().finally(() => { asking.delete(k) })
      asking.set(k, p)
    }
    return p
  }

  return {
    /** The parcel at a clicked point: null = none there; throws = not readable
     *  (an empty tile where the map draws parcels counts as not readable).
     *  The drawn tile carries no id. Of the parcels holding the point: the one
     *  with the clicked parcel's number (or, like it, none), then its owner,
     *  then the smallest, then the lowest id. */
    async at(lng: number, lat: number, clicked: { parcelnumb?: unknown; owner?: unknown }): Promise<string | null> {
      const all = await load(ZOOM, Math.floor(tileX(lng, ZOOM)), Math.floor(tileY(lat, ZOOM)))
      if (!all.length) throw new Error('empty')
      const here = all.filter((o) => holds(o, [lng, lat]))
      const pn = word(clicked.parcelnumb), own = word(clicked.owner)
      const same = here.filter((o) => word(o.parcelnumb) === pn)
      // A click a hair off the true line (the drawn one is coarser) is still
      // the parcel that was clicked.
      const named = same.length || !pn ? [] : all.filter((o) => word(o.parcelnumb) === pn && (!own || word(o.owner) === own))
      const from = same.length ? same : named.length === 1 ? named : here
      const other = (o: Outline) => (own && word(o.owner) === own ? 0 : 1)
      return [...from].sort((a, b) => other(a) - other(b) || size(a) - size(b) || (a.id < b.id ? -1 : 1))[0]?.id ?? null
    },
  }
}

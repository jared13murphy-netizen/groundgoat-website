/**
 * A place tapped zoomed out. Below zoom 13 the places files carry only its
 * point, its `cat` and its number (the feature id), so that every place fits in
 * a tile however crowded the city; zoom 13 has every field. This finds the
 * place there. Same rule as the app (src/utils/places.js placeDetails).
 * Free of app imports (node runs the tests directly).
 */
import { VectorTile } from '@mapbox/vector-tile'
import PbfReader from 'pbf'

/** The one zoom with every field. */
export const DETAILS_ZOOM = 13

type Pt = [number, number]
export interface TappedPlace { id?: number | string; properties: Record<string, any>; at: Pt }

/** No name or address on it yet. */
export const placeNeedsDetails = (p: Record<string, any> | null | undefined): boolean => !(p?.id || p?.osm)

export function detailTile([lng, lat]: Pt): { z: number; x: number; y: number } {
  const n = 2 ** DETAILS_ZOOM
  return {
    z: DETAILS_ZOOM,
    x: Math.floor(((lng + 180) / 360) * n),
    y: Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n),
  }
}

/** The tapped place's fields, or null when the tile does not hold it. Two places may share a number: the closest is meant. */
export function placeInTile(bytes: ArrayBuffer, tile: { z: number; x: number; y: number }, tapped: TappedPlace): Record<string, any> | null {
  const layer = bytes.byteLength ? new VectorTile(new PbfReader(new Uint8Array(bytes))).layers.poi : undefined
  let best: Record<string, any> | null = null, bestD = Infinity
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i)
    if ((tapped.id != null && Number(f.id) !== Number(tapped.id)) || f.properties.cat !== tapped.properties.cat) continue
    const [lng, lat] = (f.toGeoJSON(tile.x, tile.y, tile.z).geometry as GeoJSON.Point).coordinates
    const d = Math.abs(lng - tapped.at[0]) + Math.abs(lat - tapped.at[1])
    if (d < bestD) { best = f.properties; bestD = d }
  }
  return best
}

/**
 * Places on the Explore map (owner 12/28). Rules: lib/places.ts; pop-up: placePopup.ts.
 * One symbol layer per archive (pin + name). Every pin is drawn, overlapping when
 * close; only names give way. An archive is added only while places show, from zoom 9,
 * for the states in view; everything is removed when they are hidden.
 */
import type maplibregl from 'maplibre-gl'
import {
  PLACE_CATS, SEARCH_CATS, PLACE_PIN_SIZE, PLACES_ATTRIBUTION, PLACES_MINZOOM, placeCatFilter, placeFileKind, placeFilesInView, type PlaceCat,
} from '@/lib/places'
import { PIN_H, PIN_W, drawPlacePin } from '@/lib/mapPin'
import { askAgainIfGateway, keepTrying } from '@/lib/keepTrying'
import { detailTile, placeInTile, placeNeedsDetails } from '@/lib/placeDetails'
import { TILES_BASE_URL } from './nationalLayers'

const PREFIX = 'gg-places-'
/** Source id = layer id, one per archive. */
export const placeLayerId = (file: string) => PREFIX + file.replace('.pmtiles', '')
const iconId = (cat: string) => `gg-place-icon-${cat}`

/** The places layers now on the map, bottom to top. */
export function placeLayerIds(map: maplibregl.Map): string[] {
  return map.getLayersOrder().filter((id) => id.startsWith(PREFIX))
}

/** One pin image per category (lib/mapPin.ts). */
export async function loadPlaceIcons(map: maplibregl.Map): Promise<void> {
  await Promise.all([...PLACE_CATS, ...SEARCH_CATS].map(async ({ cat, color }) => {
    if (map.hasImage(iconId(cat))) return
    const glyph = await map.loadImage(`/map-icons/gg-poi-${cat}.png`).then((r) => r.data).catch(() => null)
    const c = document.createElement('canvas')
    c.width = PIN_W * 2; c.height = PIN_H * 2
    const g = c.getContext('2d')
    if (!g) return
    drawPlacePin(g, 2, color, glyph as CanvasImageSource | null)
    if (!map.hasImage(iconId(cat))) map.addImage(iconId(cat), g.getImageData(0, 0, c.width, c.height), { pixelRatio: 2 })
  }))
}

/** A pin with its name under it: the look of every place on the map. */
const PIN_LOOK: Pick<maplibregl.SymbolLayerSpecification, 'layout' | 'paint'> = {
  layout: {
    'icon-image': ['concat', 'gg-place-icon-', ['get', 'cat']],
    // The tip is the place; the same size at every zoom.
    'icon-anchor': 'bottom', 'icon-size': PLACE_PIN_SIZE,
    // Best-known first = the order of the files. No symbol-sort-key: with
    // one the map draws every rank of every tile on its own.
    'symbol-z-order': 'source',
    // Nothing hides a pin: not another place, not a town's name (owner 12/29,
    // 12/30), and text-optional: not its own name either.
    'icon-allow-overlap': true, 'icon-ignore-placement': true,
    'text-field': ['step', ['zoom'], '', 13, ['coalesce', ['get', 'name'], '']],
    'text-font': ['Open Sans Bold'], 'text-size': 11, 'text-max-width': 9,
    'text-anchor': 'top', 'text-offset': [0, 0.2], 'text-optional': true,
  },
  paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.4 },
}

/** Make the map hold what the view and the chosen categories need. Runs when a
 *  move ends; the same files and choice as before touch nothing. */
export function syncPlaces(map: maplibregl.Map, files: string[], cats: PlaceCat[]): void {
  const filter = placeCatFilter(cats) as any
  const kinds = new Set(cats.map((c) => c.kind))
  for (const id of placeLayerIds(map)) {
    if (kinds.has(placeFileKind(`${id}.pmtiles`))) {
      if (JSON.stringify(map.getFilter(id)) !== JSON.stringify(filter)) map.setFilter(id, filter)
    } else { map.removeLayer(id); map.removeSource(id) }
  }
  if (map.getZoom() < PLACES_MINZOOM) return
  const b = map.getBounds()
  const view = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }
  // Above the parcel labels, below tracts, sale dots and every pin.
  const before = map.getLayer('tract-polygon-fill') ? 'tract-polygon-fill' : undefined
  for (const file of placeFilesInView(files, view, cats)) {
    const id = placeLayerId(file)
    if (map.getLayer(id)) continue
    map.addSource(id, {
      type: 'vector', url: `pmtiles://${TILES_BASE_URL}/tiles/${file}`, attribution: PLACES_ATTRIBUTION[placeFileKind(file)],
    })
    map.addLayer({
      id, type: 'symbol', source: id, 'source-layer': 'poi', minzoom: PLACES_MINZOOM, filter,
      ...PIN_LOOK,
    }, before)
  }
}

export function removePlaces(map: maplibregl.Map): void {
  for (const id of placeLayerIds(map)) { map.removeLayer(id); map.removeSource(id) }
}

/** The one place chosen in the search box: a pin of its own over everything,
 *  whatever kinds are on and however crowded it is. null = take it away. */
export const FOUND_LAYER = 'gg-place-found'
export function showFoundPlace(map: maplibregl.Map, place: GeoJSON.Feature<GeoJSON.Point> | null): void {
  if (map.getLayer(FOUND_LAYER)) map.removeLayer(FOUND_LAYER)
  if (map.getSource(FOUND_LAYER)) map.removeSource(FOUND_LAYER)
  if (!place) return
  map.addSource(FOUND_LAYER, { type: 'geojson', data: place })
  map.addLayer({ id: FOUND_LAYER, type: 'symbol', source: FOUND_LAYER, ...PIN_LOOK })
}

/** The place under a tap, the top one where pins overlap (a few pixels of slack, for fingers), or null. */
export function placeAt(map: maplibregl.Map, p: { x: number; y: number }, pad = 6): maplibregl.MapGeoJSONFeature | null {
  const layers = [...placeLayerIds(map), ...(map.getLayer(FOUND_LAYER) ? [FOUND_LAYER] : [])]
  if (!layers.length) return null
  try {
    return map.queryRenderedFeatures(p as maplibregl.Point, { layers })[0]
      ?? (pad ? map.queryRenderedFeatures([[p.x - pad, p.y - pad], [p.x + pad, p.y + pad]], { layers })[0] : null) ?? null
  } catch { return null /* layer torn down mid-click */ }
}

/** The fields of the tapped place. Zoomed out they come from its zoom 17 tile
 *  (lib/placeDetails.ts): one request, asked again by itself while the connection
 *  is away. Not there, or refused: what the map has, whose kind and directions
 *  still work. null = no longer wanted (`alive`). */
export async function placeFields(f: maplibregl.MapGeoJSONFeature, alive: () => boolean): Promise<Record<string, any> | null> {
  const properties = f.properties || {}
  if (!placeNeedsDetails(properties)) return properties
  const at = (f.geometry as GeoJSON.Point).coordinates as [number, number]
  const t = detailTile(at)
  try {
    const bytes = await keepTrying(async () => {
      const r = askAgainIfGateway(await fetch(`${TILES_BASE_URL}/tiles/${f.source.slice(PREFIX.length)}.pmtiles/${t.z}/${t.x}/${t.y}.pbf`))
      return r.ok && r.status !== 204 ? r.arrayBuffer() : new ArrayBuffer(0)
    }, { alive })
    return placeInTile(bytes, t, { id: f.id, properties, at }) ?? properties
  } catch { return alive() ? properties : null }
}

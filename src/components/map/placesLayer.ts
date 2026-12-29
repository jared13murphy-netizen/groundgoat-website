/**
 * Places on the Explore map (owner 12/28). Rules: lib/places.ts; pop-up: placePopup.ts.
 * One symbol layer per archive (icon + name). Every icon with room is drawn; names
 * give way to each other. An archive is added only while places show, from zoom 9,
 * for the states in view; everything is removed when they are hidden.
 */
import type maplibregl from 'maplibre-gl'
import {
  PLACE_CATS, PLACES_ATTRIBUTION, PLACES_MINZOOM, placeCatFilter, placeFileKind, placeFilesInView, type PlaceCat,
} from '@/lib/places'
import { TILES_BASE_URL } from './nationalLayers'

const PREFIX = 'gg-places-'
/** Source id = layer id, one per archive. */
export const placeLayerId = (file: string) => PREFIX + file.replace('.pmtiles', '')
const iconId = (cat: string) => `gg-place-icon-${cat}`

/** The places layers now on the map, bottom to top. */
export function placeLayerIds(map: maplibregl.Map): string[] {
  return map.getLayersOrder().filter((id) => id.startsWith(PREFIX))
}

/** Coloured dot + white ring + the category's glyph, one image each. */
export async function loadPlaceIcons(map: maplibregl.Map): Promise<void> {
  await Promise.all(PLACE_CATS.map(async ({ cat, color }) => {
    if (map.hasImage(iconId(cat))) return
    const glyph = await map.loadImage(`/map-icons/gg-poi-${cat}.png`).then((r) => r.data).catch(() => null)
    const c = document.createElement('canvas')
    c.width = c.height = 48
    const g = c.getContext('2d')
    if (!g) return
    g.beginPath(); g.arc(24, 24, 20, 0, Math.PI * 2)
    g.fillStyle = color; g.fill()
    g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.stroke()
    if (glyph) g.drawImage(glyph, 11, 11, 26, 26)
    if (!map.hasImage(iconId(cat))) map.addImage(iconId(cat), g.getImageData(0, 0, 48, 48), { pixelRatio: 2 })
  }))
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
      layout: {
        'icon-image': ['concat', 'gg-place-icon-', ['get', 'cat']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.55, 12, 0.8, 14, 1],
        // Best-known first = the order of the files. No symbol-sort-key: with
        // one the map draws every rank of every tile on its own.
        'symbol-z-order': 'source',
        // Without this a town's name hides the icon (Carthage IL, owner 12/29).
        // Icons do not pile up: the filter leaves out the ones without room.
        'icon-allow-overlap': true,
        'text-field': ['step', ['zoom'], '', 13, ['coalesce', ['get', 'name'], '']],
        'text-font': ['Open Sans Bold'], 'text-size': 11, 'text-max-width': 9,
        'text-anchor': 'top', 'text-offset': [0, 1.1], 'text-optional': true,
      },
      paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.4 },
    }, before)
  }
}

export function removePlaces(map: maplibregl.Map): void {
  for (const id of placeLayerIds(map)) { map.removeLayer(id); map.removeSource(id) }
}

/** The place under a tap (a few pixels of slack, for fingers), or null. */
export function placeAt(map: maplibregl.Map, p: { x: number; y: number }, pad = 6): maplibregl.MapGeoJSONFeature | null {
  const layers = placeLayerIds(map)
  if (!layers.length) return null
  try {
    return map.queryRenderedFeatures(p as maplibregl.Point, { layers })[0]
      ?? (pad ? map.queryRenderedFeatures([[p.x - pad, p.y - pad], [p.x + pad, p.y + pad]], { layers })[0] : null) ?? null
  } catch { return null /* layer torn down mid-click */ }
}

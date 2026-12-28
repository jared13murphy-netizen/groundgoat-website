/**
 * Show Places on the Explore map (owner 12/28). Rules: lib/places.ts.
 * One symbol layer per archive (icon + name), so places never pile on top of
 * each other. An archive is added only while the switch is on, from zoom 9,
 * for the states in view; everything is removed when the switch goes off.
 */
import maplibregl from 'maplibre-gl'
import {
  PLACE_CATS, PLACES_ATTRIBUTION, PLACES_MINZOOM, directionsUrl, placeFileKind, placeFilesInView, type PlaceCat,
} from '@/lib/places'
import { phoneLabel, websiteHref } from '@/lib/firmWebsite'
import { usPhoneDigits } from '@/lib/usPhone'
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

/** Make the map hold what the view and the chosen categories need. */
export function syncPlaces(map: maplibregl.Map, files: string[], cats: PlaceCat[]): void {
  const filter: any = ['in', ['get', 'cat'], ['literal', cats.map((c) => c.cat)]]
  const kinds = new Set(cats.map((c) => c.kind))
  for (const id of placeLayerIds(map)) {
    if (kinds.has(placeFileKind(`${id}.pmtiles`))) map.setFilter(id, filter)
    else { map.removeLayer(id); map.removeSource(id) }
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
        // Best-known first when there is no room for all.
        'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'rank'], 0]],
        'text-field': ['step', ['zoom'], '', 12, ['coalesce', ['get', 'name'], '']],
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
export function placeAt(map: maplibregl.Map, p: { x: number; y: number }): maplibregl.MapGeoJSONFeature | null {
  const layers = placeLayerIds(map)
  if (!layers.length) return null
  const pad = 6
  try {
    return map.queryRenderedFeatures(p as maplibregl.Point, { layers })[0]
      ?? map.queryRenderedFeatures([[p.x - pad, p.y - pad], [p.x + pad, p.y + pad]], { layers })[0] ?? null
  } catch { return null /* layer torn down mid-click */ }
}

/** The pop-up: name, type, address, phone, website, Directions. */
export function placePopup(f: maplibregl.MapGeoJSONFeature): maplibregl.Popup {
  const p = f.properties || {}
  const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates as [number, number]
  const type = p.type || PLACE_CATS.find((c) => c.cat === p.cat)?.label || 'Place'
  const name = p.name || type

  const box = document.createElement('div')
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', name)
  box.style.cssText = 'font-size:12px;line-height:1.4;max-width:240px;color:#111;overflow-wrap:anywhere'
  const add = (text: string, css: string, href?: string, newTab = true) => {
    const row = document.createElement('div')
    const el = href ? document.createElement('a') : row
    if (el instanceof HTMLAnchorElement && href) {
      el.href = href
      if (newTab) { el.target = '_blank'; el.rel = 'noopener noreferrer' }
      row.appendChild(el)
    }
    el.textContent = text
    el.style.cssText = css
    box.appendChild(row)
    return el
  }
  const LINK = 'display:inline-block;padding:3px 0;color:#1d4ed8;text-decoration:underline'
  add(type, 'color:#6b7280;font-size:10px;text-transform:uppercase;letter-spacing:.5px;padding-right:16px')
  if (p.name) add(p.name, 'font-weight:700;font-size:13px')
  if (p.street) add(p.street, 'color:#374151')
  const town = [p.city, [p.state, p.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  if (town) add(town, 'color:#374151')
  const digits = usPhoneDigits(p.phone)
  if (digits) add(phoneLabel(digits), LINK, `tel:+1${digits}`, false).setAttribute('aria-label', `Call ${phoneLabel(digits)}`)
  else if (p.phone) add(p.phone, 'color:#374151')
  const site = websiteHref(p.website)
  if (site) add(new URL(site).hostname.replace(/^www\./, ''), LINK, site).setAttribute('aria-label', `Website of ${name}, opens in a new tab`)
  add('Directions', 'display:inline-block;margin-top:6px;padding:7px 14px;border-radius:8px;background:#F58CDE;color:#000;font-weight:700;text-decoration:none',
    directionsUrl(Number(p.lat) || lat, Number(p.lng) || lng)).setAttribute('aria-label', `Directions to ${name}, opens Google Maps in a new tab`)

  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '260px', className: 'gg-nl-popup' })
    .setLngLat([lng, lat]).setDOMContent(box)
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') popup.remove() })
  return popup
}

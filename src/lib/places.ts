/**
 * Places (owner 12/28): fuel, food, groceries, sale barns, boat ramps
 * and the rest, drawn on the Explore map from two archives per state on the
 * tile server (built by gg-places-build):
 *   <ST>_places.pmtiles      Overture Maps   (kind 'overture')
 *   <ST>_places_osm.pmtiles  OpenStreetMap   (kind 'osm', kept separate: ODbL)
 * This file holds the rules; components/map/placesLayer.ts draws.
 * Import-free (node runs the tests directly).
 */
export type PlaceKind = 'overture' | 'osm'

/** Every other Places label. Owner 12/28: both words of a two-word label are capitalised. */
export const PLACE_LABELS = {
  tool: 'Places', all: 'Show All', none: 'Hide Places',
  directions: 'Directions', call: 'Call', site: 'Site', streetView: 'Street View',
} as const

/** The files say "Truck stop", "Breakfast and brunch restaurant" (the same rule as the app). */
export const placeLabelCase = (s: unknown): string =>
  String(s || '').replace(/(^|[\s/(])(?!and\b)([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())

/** `zoom` = the first zoom each kind draws at; below
 *  it the map says to zoom in. From there every spot with places of the kind
 *  shows at least the best-known one, and the others as they separate. Food and
 *  Community are the crowded kinds, so they start later. The tile build keeps the
 *  same numbers (gg-places-build scripts/tile_places.py FLOOR).
 *  The kinds, in the order the Places panel shows them. Keys = PLACE_GROUP_KEYS in exploreMapSettings (a test holds them equal). */
export const PLACE_GROUPS = [
  { key: 'fuel', label: 'Fuel', zoom: 9 },
  { key: 'food', label: 'Food', zoom: 11 },
  { key: 'groceries', label: 'Groceries', zoom: 9 },
  { key: 'lodging', label: 'Lodging', zoom: 9 },
  { key: 'farm_supply', label: 'Farm Supply', zoom: 9 },
  { key: 'sale_barns', label: 'Sale Barns', zoom: 9 },
  { key: 'boat_ramps', label: 'Boat Ramps', zoom: 9, title: 'Boat Ramps and Water Access' },
  { key: 'hardware', label: 'Hardware', zoom: 9 },
  { key: 'banks', label: 'Banks', zoom: 9 },
  { key: 'vets', label: 'Vets', zoom: 9 },
  { key: 'medical', label: 'Medical', zoom: 9 },
  { key: 'community', label: 'Community', zoom: 11, title: 'Churches, Schools, Cemeteries, Fire Stations, Post Offices, Police' },
] as const
export type PlaceGroup = typeof PLACE_GROUPS[number]['key']

export type PlaceCat = { cat: string; label: string; color: string; group: PlaceGroup; kind: PlaceKind }
/** Every `cat` in the files. Icon: public/map-icons/gg-poi-<cat>.png. */
export const PLACE_CATS: PlaceCat[] = [
  { cat: 'fuel', label: 'Fuel', color: '#10b981', group: 'fuel', kind: 'overture' },
  { cat: 'food', label: 'Food', color: '#ea580c', group: 'food', kind: 'overture' },
  { cat: 'grocery', label: 'Groceries', color: '#15803d', group: 'groceries', kind: 'overture' },
  { cat: 'lodging', label: 'Lodging', color: '#7c3aed', group: 'lodging', kind: 'overture' },
  { cat: 'farm_supply', label: 'Farm Supply', color: '#65a30d', group: 'farm_supply', kind: 'overture' },
  { cat: 'sale_barn', label: 'Sale Barn', color: '#9f1239', group: 'sale_barns', kind: 'overture' },
  { cat: 'boat_ramp', label: 'Boat Ramp', color: '#0284c7', group: 'boat_ramps', kind: 'osm' },
  { cat: 'access_point', label: 'Access Point', color: '#0e7490', group: 'boat_ramps', kind: 'osm' },
  { cat: 'hardware', label: 'Hardware', color: '#d97706', group: 'hardware', kind: 'overture' },
  { cat: 'bank', label: 'Bank', color: '#475569', group: 'banks', kind: 'overture' },
  { cat: 'veterinary', label: 'Veterinarian', color: '#14b8a6', group: 'vets', kind: 'overture' },
  { cat: 'hospital', label: 'Hospital', color: '#ef4444', group: 'medical', kind: 'overture' },
  { cat: 'clinic', label: 'Clinic', color: '#f87171', group: 'medical', kind: 'overture' },
  { cat: 'school', label: 'School', color: '#f59e0b', group: 'community', kind: 'osm' },
  { cat: 'church', label: 'Church', color: '#a78bfa', group: 'community', kind: 'osm' },
  { cat: 'cemetery', label: 'Cemetery', color: '#6b7280', group: 'community', kind: 'osm' },
  { cat: 'fire', label: 'Fire Station', color: '#dc2626', group: 'community', kind: 'osm' },
  { cat: 'police', label: 'Police', color: '#3b82f6', group: 'community', kind: 'osm' },
  { cat: 'post_office', label: 'Post Office', color: '#1d4ed8', group: 'community', kind: 'osm' },
]

/** Nothing is drawn or requested below this zoom. */
export const PLACES_MINZOOM = 9
const groupZoom = (group: PlaceGroup): number => PLACE_GROUPS.find((g) => g.key === group)!.zoom
/** The zoom from which every kind of a choice is drawn (the same rule as the
 *  app). Show All: each kind starts at its own zoom, so this is the last one. */
export const placeChoiceMinZoom = (choice: PlacesChoice): number =>
  Math.max(PLACES_MINZOOM, ...placeCatsFor(choice).map((c) => groupZoom(c.group)))
/** "Zoom in to see …" while part of the choice is not drawn yet. */
export const placesHint = (choice: PlacesChoice): string => (choice === 'all' ? 'More Places' : PLACE_LABELS.tool)

export const PLACES_ATTRIBUTION: Record<PlaceKind, string> = {
  overture: '© Overture Maps Foundation',
  osm: '© OpenStreetMap contributors',
}
/** The full source notice the data licences ask for (gg-places-build out/manifest.json). */
export const PLACES_NOTICE = 'Places data from Overture Maps Foundation (overturemaps.org): Meta, Microsoft, BrightQuery, DAC, Uberall, PinMeTo, Birdeye, RenderSEO, OpenTravel Alliance (CDLA Permissive 2.0); AllThePlaces (CC0 1.0); Foursquare - Copyright 2024 Foursquare Labs, Inc. All rights reserved. (Apache 2.0; data transformed to the Overture schema, then filtered and cleaned by Ground Goat).'

// State boxes [west, south, east, north] from the Census 1:500k outlines,
// rounded outward. Alaska and Hawaii run west past the date line (< -180).
const STATE_BOXES: Record<string, [number, number, number, number]> = {
  AK: [-187.54, 51.21, -129.97, 71.39], AL: [-88.48, 30.22, -84.88, 35.01], AR: [-94.62, 33.0, -89.64, 36.5],
  AZ: [-114.82, 31.33, -109.04, 37.01], CA: [-124.41, 32.53, -114.13, 42.01], CO: [-109.07, 36.99, -102.04, 41.01],
  CT: [-73.73, 40.98, -71.78, 42.06], DC: [-77.12, 38.79, -76.9, 39.0], DE: [-75.79, 38.45, -75.04, 39.84],
  FL: [-87.64, 24.52, -80.03, 31.01], GA: [-85.61, 30.35, -80.84, 35.01], HI: [-178.34, 18.91, -154.8, 28.41],
  IA: [-96.64, 40.37, -90.14, 43.51], ID: [-117.25, 41.98, -111.04, 49.01], IL: [-91.52, 36.97, -87.49, 42.51],
  IN: [-88.1, 37.77, -84.78, 41.77], KS: [-102.06, 36.99, -94.58, 40.01], KY: [-89.58, 36.49, -81.96, 39.15],
  LA: [-94.05, 28.92, -88.81, 33.02], MA: [-73.51, 41.23, -69.92, 42.89], MD: [-79.49, 37.91, -75.04, 39.73],
  ME: [-71.09, 42.97, -66.94, 47.46], MI: [-90.42, 41.69, -82.41, 48.24], MN: [-97.24, 43.49, -89.49, 49.39],
  MO: [-95.78, 35.99, -89.09, 40.62], MS: [-91.66, 30.17, -88.09, 35.0], MT: [-116.05, 44.35, -104.03, 49.01],
  NC: [-84.33, 33.84, -75.46, 36.59], ND: [-104.05, 45.93, -96.55, 49.01], NE: [-104.06, 39.99, -95.3, 43.01],
  NH: [-72.56, 42.69, -70.61, 45.31], NJ: [-75.56, 38.92, -73.89, 41.36], NM: [-109.06, 31.33, -103.0, 37.01],
  NV: [-120.01, 35.0, -114.03, 42.01], NY: [-79.77, 40.49, -71.85, 45.02], OH: [-84.83, 38.4, -80.51, 41.98],
  OK: [-103.01, 33.61, -94.43, 37.01], OR: [-124.57, 41.99, -116.46, 46.3], PA: [-80.52, 39.71, -74.68, 42.27],
  RI: [-71.87, 41.14, -71.12, 42.02], SC: [-83.36, 32.03, -78.54, 35.22], SD: [-104.06, 42.47, -96.43, 45.95],
  TN: [-90.32, 34.98, -81.64, 36.68], TX: [-106.65, 25.83, -93.5, 36.51], UT: [-114.06, 36.99, -109.04, 42.01],
  VA: [-83.68, 36.54, -75.24, 39.47], VT: [-73.44, 42.72, -71.46, 45.02], WA: [-124.77, 45.54, -116.91, 49.01],
  WI: [-92.89, 42.49, -86.8, 47.09], WV: [-82.65, 37.2, -77.71, 40.64], WY: [-111.06, 40.99, -104.05, 45.01],
}
const FILE_RE = /^([A-Z]{2})_places(_osm)?\.pmtiles$/

export function placeFileKind(file: string): PlaceKind {
  return /_osm\.pmtiles$/.test(file) ? 'osm' : 'overture'
}

/** The places archives in the tile server's own file listing. */
export function placeFilesIn(listing: string[]): string[] {
  return listing.filter((f) => FILE_RE.test(f)).sort()
}

/** What the map shows: nothing, every kind, or one kind. */
export type PlacesChoice = 'none' | 'all' | PlaceGroup
export function placeCatsFor(choice: PlacesChoice): PlaceCat[] {
  return choice === 'all' ? PLACE_CATS : PLACE_CATS.filter((c) => c.group === choice)
}

/** The chosen kinds, and of those the places with room for their icon at this
 *  zoom: each place carries the first zoom it shows at with every kind on (`z`)
 *  and with only its own kind on (`k`), worked out by the tile build
 *  (gg-places-build scripts/tile_places.py). Only a better-known place ever
 *  holds one back, so the layer draws all of these, whatever label is there. */
export const placeCatFilter = (cats: PlaceCat[]) => ['all',
  ['in', ['get', 'cat'], ['literal', cats.map((c) => c.cat)]],
  ['<=', ['coalesce', ['get', new Set(cats.map((c) => c.group)).size > 1 ? 'z' : 'k'], 0], ['zoom']],
]

/** The archives to load for a view: only states it touches, only kinds a
 *  chosen category is in. OpenStreetMap first, so it is drawn underneath. */
export function placeFilesInView(
  files: string[], view: { west: number; south: number; east: number; north: number }, cats: PlaceCat[],
): string[] {
  const west = view.west > 0 ? view.west - 360 : view.west
  const east = view.east > 0 ? view.east - 360 : view.east
  return files.filter((f) => {
    const box = STATE_BOXES[f.slice(0, 2)]
    return !!box && cats.some((c) => c.kind === placeFileKind(f))
      && box[0] <= east && box[2] >= west && box[1] <= view.north && box[3] >= view.south
  }).sort((a, b) => Number(placeFileKind(b) === 'osm') - Number(placeFileKind(a) === 'osm'))
}

/** Straight-line miles between two points. */
export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2
  return 2 * 3958.8 * Math.asin(Math.sqrt(h))
}

// num-ok: map coordinates in a link, not a figure anyone reads
const coords = (lat: number, lng: number) => `${Number(lat.toFixed(6))},${Number(lng.toFixed(6))}`
/** Google Maps directions: a plain link, no Google API, no key. */
export function directionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${coords(lat, lng)}`
}
/** Google Maps Street View at the place: a plain link too. */
export function streetViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${coords(lat, lng)}`
}

// ── Address line ─────────────────────────────────────────────────────────
// The app copies this block word for word: keep the two the same.
const STATE_CODES = 'AK AL AR AZ CA CO DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY'
/** Always capitals. */
const KEEP = new Set('NE NW SE SW US PO II III IV MLK JFK'.split(' '))
/** Capitals only as a road name: right before a number or a single letter (FM 1460, IA-17, CR W). */
const ROADS = new Set(`${STATE_CODES} CR FM RM RR SR SH CSAH CTH STH`.split(' '))
/** Small words, unless they come first. */
const SMALL = new Set('OF THE AND AT DU'.split(' '))
const UNIT_BEFORE = /(^|[^A-ZÀ-ÖØ-Þ])(STE|SUITE|APT|UNIT|BLDG|LOT|RM|#)[.\s#-]*$/

/** "1114 SOUTH DAKOTA AVE" → "1114 South Dakota Ave". Text with any small letter is left alone. */
function normalCase(text: string): string {
  if (/[a-zß-öø-ÿ]/.test(text)) return text
  return text.replace(/[0-9A-ZÀ-ÖØ-Þ]+(?:['’][A-ZÀ-ÖØ-Þ]+)*/g, (w, at: number) => {
    const before = text.slice(0, at), after = text.slice(at + w.length)
    if (/^\d+(ST|ND|RD|TH)$/.test(w)) return w.toLowerCase()
    if (/\d/.test(w) || w.length === 1 || KEEP.has(w)) return w
    if (ROADS.has(w) && /^[\s-]*(\d|[A-ZÀ-ÖØ-Þ](?![A-ZÀ-ÖØ-Þ'’]))/.test(after)) return w
    if (w === 'CT' && /^-\d/.test(after)) return w // "CT 5" is a court, "CT-5" the highway
    if (w.length === 2 && UNIT_BEFORE.test(before)) return w
    if (SMALL.has(w) && /[A-ZÀ-ÖØ-Þ]/.test(before)) return w.toLowerCase()
    const cap = (x: string) => x.charAt(0) + x.slice(1).toLowerCase()
    if (/^[A-ZÀ-ÖØ-Þ]['’][A-ZÀ-ÖØ-Þ]{2,}/.test(w)) return w.slice(0, 2) + cap(w.slice(2))
    return /^MC[A-ZÀ-ÖØ-Þ]{3,}/.test(w) ? `Mc${cap(w.slice(2))}` : cap(w)
  })
}

/** A pop-up's name line and the grey line under it. No name (or a name that only
 *  repeats the kind): the kind is the name line and is not said again below. */
export function placeTitleLines(name: unknown, kind: string, where: string): { name: string; sub: string } {
  const own = String(name ?? '').trim()
  const named = own !== '' && own.toLowerCase() !== kind.toLowerCase()
  return { name: named ? own : kind, sub: [named ? kind : '', where].filter(Boolean).join(' · ') }
}

/** "street, town" as shown to a person. Street and town are judged separately. */
export function placeAddressLine(place: { street?: string | null; city?: string | null }): string {
  return [place.street, place.city].map((t) => normalCase((t ?? '').trim())).filter(Boolean).join(', ')
}

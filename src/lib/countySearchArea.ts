// Where a county search should look (owner 12/22: "I'm searching counties in
// california, and goat search can't find them, yet it fills the map with
// circles and numbers").
//
// The map's own county list (src/data/countyCentroids.ts) only holds Midwest
// counties, so a county anywhere else (Contra Costa, CA) never moved the
// camera, and a county with no auction tracts never asked for its parcel
// sales. This finds every county in the country from the county outlines the
// map already loads (/data/us-counties.json — same file as the county lines),
// whatever way the name is written ("St. Clair" / "St Clair" / "Saint
// Clair", "O'Brien" / "Obrien", "Doña Ana" / "Dona Ana", "Name (ST)").
// Import-free for node tests: run `node src/lib/countySearchArea.test.mts`.

export interface AreaBounds { south: number; north: number; west: number; east: number }

export interface CountyFeature {
  properties?: { STATE?: string; NAME?: string; LSAD?: string } | null
  geometry?: { type?: string; coordinates?: unknown } | null
}

/** One key for every way a county name is written. */
export function countyNameKey(name: string): string {
  let n = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  n = n.replace(/[’']/g, '').replace(/\./g, '')
  n = n.replace(/\s+(county|parish|borough)$/, '')
  n = n.replace(/^saint\s+/, 'st ').replace(/^sainte\s+/, 'ste ')
  return n.replace(/[^a-z0-9]/g, '')
}

const PAIR = /^\s*(.+?)\s*(?:\|\s*([A-Za-z]{2})|\(\s*([A-Za-z]{2})\s*\))\s*$/

/** [county, [states]] for each county filter: "Adams (IL)" carries its own
 *  state; a plain name takes the state filter's states. */
export function countyFilterTargets(countyFilters: string[], stateFilter: string): Array<{ county: string; states: string[] }> {
  const states = String(stateFilter || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
  const out: Array<{ county: string; states: string[] }> = []
  for (const raw of countyFilters || []) {
    if (!raw || !String(raw).trim()) continue
    const m = PAIR.exec(String(raw))
    const st = m ? (m[2] || m[3] || '').toUpperCase() : ''
    if (m && st) out.push({ county: m[1].trim(), states: [st] })
    else out.push({ county: String(raw).trim(), states })
  }
  return out
}

function extendWith(b: AreaBounds | null, coords: unknown): AreaBounds | null {
  if (!Array.isArray(coords)) return b
  if (coords.length >= 2 && typeof coords[0] === 'number' && typeof coords[1] === 'number') {
    const [lng, lat] = coords as number[]
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return b
    if (!b) return { south: lat, north: lat, west: lng, east: lng }
    return {
      south: Math.min(b.south, lat), north: Math.max(b.north, lat),
      west: Math.min(b.west, lng), east: Math.max(b.east, lng),
    }
  }
  for (const c of coords) b = extendWith(b, c)
  return b
}

// County-level places the bundled outlines (Census 2010-era) do not have:
// Connecticut's nine planning regions (2022), Alaska's Chugach / Copper River
// (2019) and Kusilvak (renamed 2015), South Dakota's Oglala Lakota (renamed
// 2015). Each is its box (west, south, east, north) from the Census TIGER
// outline, so a search frames the whole place (owner 12/22). Only used when
// the outlines have no place of that name.
const EXTRA_PLACE_BOXES: Array<[string, string, string, number, number, number, number]> = [
  ['02', 'Chugach', 'Census Area', -148.7459, 59.7639, -141.9627, 61.4263],
  ['02', 'Copper River', 'Census Area', -147.7443, 60.3917, -140.9978, 63.2178],
  ['02', 'Kusilvak', 'Census Area', -166.1827, 60.9225, -160.1867, 63.2723],
  ['09', 'Capitol Planning Region', 'Planning Region', -72.9539, 41.5464, -72.1563, 42.0377],
  ['09', 'Greater Bridgeport Planning Region', 'Planning Region', -73.3688, 41.1175, -73.0867, 41.3917],
  ['09', 'Lower Connecticut River Valley Planning Region', 'Planning Region', -72.7529, 41.2557, -72.2488, 41.647],
  ['09', 'Naugatuck Valley Planning Region', 'Planning Region', -73.327, 41.2546, -72.8463, 41.7232],
  ['09', 'Northeastern Connecticut Planning Region', 'Planning Region', -72.2349, 41.5057, -71.787, 42.0311],
  ['09', 'Northwest Hills Planning Region', 'Planning Region', -73.5182, 41.5044, -72.8636, 42.0496],
  ['09', 'South Central Connecticut Planning Region', 'Planning Region', -73.1214, 41.1687, -72.5378, 41.5789],
  ['09', 'Southeastern Connecticut Planning Region', 'Planning Region', -72.4667, 41.2914, -71.7936, 41.7552],
  ['09', 'Western Connecticut Planning Region', 'Planning Region', -73.7278, 40.9852, -73.1833, 41.6833],
  ['46', 'Oglala Lakota', 'County', -103.001, 42.9994, -102.0814, 43.7062]
]
export const EXTRA_COUNTY_OUTLINES: CountyFeature[] = EXTRA_PLACE_BOXES.map(([st, name, lsad, w, s, e, n]) => ({
  properties: { STATE: st, NAME: name, LSAD: lsad },
  geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
}))

/** The box around every searched county's outline; null when none is found
 *  (no state known, or no such county). `fipsToAbbr` maps the outline's
 *  STATE code ('06') to 'CA'. */
export function countySearchBounds(
  countyFilters: string[], stateFilter: string, features: CountyFeature[] | null | undefined,
  fipsToAbbr: Record<string, string>,
): AreaBounds | null {
  const targets = countyFilterTargets(countyFilters, stateFilter)
  if (!targets.length || !features || !features.length) return null
  // An independent city's outline carries the bare name ("Richmond", LSAD
  // "city") next to a county of the same name, so it is keyed with "city"
  // added: "Richmond City, VA" finds the city, "Richmond, VA" the county, and
  // names that really end in City ("Charles City", "Carson City") are
  // unchanged. A plain name with no county of that name in the state
  // ("Alexandria, VA") still finds the city.
  const featureKey = (f: CountyFeature): string | null => {
    const st = fipsToAbbr[String(f?.properties?.STATE || '')]
    const name = f?.properties?.NAME
    if (!st || !name) return null
    const isCity = String(f?.properties?.LSAD || '').toLowerCase() === 'city'
    return `${st}|${countyNameKey(name)}${isCity ? 'city' : ''}`
  }
  const have = new Set<string>()
  for (const f of features) { const k = featureKey(f); if (k) have.add(k) }
  const all = features.concat(EXTRA_COUNTY_OUTLINES.filter(f => { const k = featureKey(f); return !!k && !have.has(k) }))
  for (const f of all) { const k = featureKey(f); if (k) have.add(k) }
  const want = new Set<string>()
  for (const t of targets) for (const st of t.states) {
    const k = `${st}|${countyNameKey(t.county)}`
    want.add(have.has(k) || !have.has(`${k}city`) ? k : `${k}city`)
  }
  if (!want.size) return null
  let b: AreaBounds | null = null
  for (const f of all) {
    const k = featureKey(f)
    if (!k || !want.has(k)) continue
    b = extendWith(b, f?.geometry?.coordinates)
  }
  return b
}

/** A little room around the counties, so the edge parcels are on screen. */
export function padArea(b: AreaBounds, frac = 0.05): AreaBounds {
  const dLat = Math.max((b.north - b.south) * frac, 0.01)
  const dLng = Math.max((b.east - b.west) * frac, 0.01)
  return { south: b.south - dLat, north: b.north + dLat, west: b.west - dLng, east: b.east + dLng }
}

/** One box around both. */
export function unionArea(a: AreaBounds, b: AreaBounds): AreaBounds {
  return { south: Math.min(a.south, b.south), north: Math.max(a.north, b.north), west: Math.min(a.west, b.west), east: Math.max(a.east, b.east) }
}

// The server's distance rule is in miles; a degree of latitude is ~69 of them.
const MILES_PER_DEGREE = 69

export interface AnswerPlace {
  nearLat?: string
  nearLng?: string
  radiusMiles?: string
  countyFilters?: string[]
  stateFilter?: string
}

/** The box around a "within N miles of a point" answer; null when the answer
 *  has no such circle. */
function nearBounds({ nearLat, nearLng, radiusMiles }: AnswerPlace): AreaBounds | null {
  if (!nearLat || !nearLng || !radiusMiles) return null
  const lat = Number(nearLat)
  const lng = Number(nearLng)
  const miles = Number(radiusMiles)
  if (![lat, lng, miles].every(Number.isFinite) || miles <= 0) return null
  const dLat = miles / MILES_PER_DEGREE
  // Measured at the circle's edge nearest the pole, so the circle always fits.
  const edge = Math.min(Math.abs(lat) + dLat, 85)
  const dLng = dLat / Math.cos((edge * Math.PI) / 180)
  return { south: lat - dLat, north: lat + dLat, west: lng - dLng, east: lng + dLng }
}

/** THE rule for where a Goat Search answer is (owner 12/30: "Land sold in or
 *  near Nashville TN" never left Hancock County, IL — only counties and states
 *  were looked at). The map goes there before results load, and results are
 *  loaded for it, never for whatever the screen happened to show. The answer's
 *  near-point circle, else its counties, else its states; null when it names
 *  no place. `features` are the county outlines (only needed with counties);
 *  `stateBounds` is abbr → [[west, south], [east, north]]. App twin:
 *  src/utils/countySearchArea.js answerArea. */
export function answerArea(
  filters: AnswerPlace,
  features: CountyFeature[] | null | undefined,
  fipsToAbbr: Record<string, string>,
  stateBounds: Record<string, [[number, number], [number, number]]>,
): AreaBounds | null {
  const near = nearBounds(filters)
  if (near) return near
  const states = String(filters.stateFilter || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
  // A county named with no state is every county of that name, as the server
  // matches it.
  const county = countySearchBounds(filters.countyFilters || [],
    states.length ? states.join(',') : Object.values(fipsToAbbr).join(','), features, fipsToAbbr)
  if (county) return county
  let b: AreaBounds | null = null
  for (const st of states) {
    const bb = stateBounds?.[st]
    if (!bb) continue
    const a = { west: bb[0][0], south: bb[0][1], east: bb[1][0], north: bb[1][1] }
    b = b ? unionArea(b, a) : a
  }
  return b
}

/** The one rule for the empty-search message (owner 12/23: a message that
 *  says we found nothing when we did is forbidden): never while the map is
 *  still loading results, never when results are on the map. */
export function mayShowNoMatch({ stillLoading, resultsShown }: { stillLoading: boolean; resultsShown: boolean }): boolean {
  return !stillLoading && !resultsShown
}

/** What to tell the user when a search matched no auction tracts (owner
 *  12/23: "we're not just an auction website, all land sales are good").
 *  When the county's parcel sales are on the map that is a complete answer, so
 *  no message at all (null): never wording that says auctions are missing.
 *  Only when nothing at all matched is there something to say. Owner 12/26:
 *  never a sentence about what we don't have (the old seller/buyer "only on
 *  file for a portion" note is gone) — the same line for every search. */
export function noMatchMessage(_askedSellerOrBuyer: boolean, salesShown: boolean): string | null {
  if (salesShown) return null
  return 'Nothing matched that search.'
}

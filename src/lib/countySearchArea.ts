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
  properties?: { STATE?: string; NAME?: string } | null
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

/** The box around every searched county's outline; null when none is found
 *  (no state known, or no such county). `fipsToAbbr` maps the outline's
 *  STATE code ('06') to 'CA'. */
export function countySearchBounds(
  countyFilters: string[], stateFilter: string, features: CountyFeature[] | null | undefined,
  fipsToAbbr: Record<string, string>,
): AreaBounds | null {
  const targets = countyFilterTargets(countyFilters, stateFilter)
  if (!targets.length || !features || !features.length) return null
  const want = new Set<string>()
  for (const t of targets) for (const st of t.states) want.add(`${st}|${countyNameKey(t.county)}`)
  if (!want.size) return null
  let b: AreaBounds | null = null
  for (const f of features) {
    const st = fipsToAbbr[String(f?.properties?.STATE || '')]
    const name = f?.properties?.NAME
    if (!st || !name) continue
    if (!want.has(`${st}|${countyNameKey(name)}`)) continue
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

/**
 * Saved Projects panel card text (owner 12/1): a PROJECT card no longer
 * shows a county/state (a project can span several), and each TRACT card
 * shows its own "County, ST" first on its stats line:
 *   "Hancock, IL · 52.3 ac · 47.1 tillable · soil 124"
 * The place comes from the tract's own saved county/state (the API falls
 * back to its saved stats for older tracts); a tract with neither shows
 * no place at all — never a blank or a borrowed one.
 *
 * Search still finds projects by county/state: through each project's
 * `places` (every place its tracts are in, from GET /projects) and each
 * loaded tract's own place.
 *
 * Pure, so it runs under `node src/lib/savedProjectCards.test.ts`.
 */

// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { fmtAcres, fmtRating } from './numberFormat.ts'

export interface TractLike {
  name?: string | null
  county?: string | null
  state?: string | null
  stats?: Record<string, any> | null
}

export interface ProjectLike {
  name?: string | null
  places?: string[] | null
}

const fmt = (n: unknown) => fmtAcres(typeof n === 'number' && isFinite(n) ? n : 0)

/** "Hancock, IL" — the tract's own county (without "County") and state. */
export function tractPlace(t: TractLike): string | null {
  const county = String(t.county ?? '').trim().replace(/\s+(county|parish|borough)$/i, '')
  const state = String(t.state ?? '').trim().toUpperCase()
  return [county, state].filter(Boolean).join(', ') || null
}

/** The tract card's line: place first, then the saved figures exactly as before. */
export function tractLine(t: TractLike): string {
  const st: any = t.stats || {}
  const bits: string[] = []
  const place = tractPlace(t)
  if (place) bits.push(place)
  bits.push(`${fmt(st.acres)} ac`)
  if (st.tillable_acres) bits.push(`${fmt(st.tillable_acres)} tillable`)
  if (st.soil?.rating) bits.push(`soil ${fmtRating(st.soil.rating)}`)
  return bits.join(' · ')
}

/** Does the project itself (its name or any of its places) match `q`? */
export function projectHit(p: ProjectLike, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  return [p.name || '', ...(p.places || [])].join(' ').toLowerCase().includes(needle)
}

/** Does a tract (its name or its own place) match `q`? */
export function tractHit(t: TractLike, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  return `${t.name || ''} ${tractPlace(t) || ''}`.toLowerCase().includes(needle)
}

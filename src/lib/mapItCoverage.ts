// Map It's Land Types step: what the classify answer means for the screen
// (owner 12/20: "we need to come up with a better way to handle unmapped
// states besides an error message").
//
// 1. A tract with SAVED land types opens with them (server answer
//    source === 'saved'), and while the shapes are untouched the totals and
//    soil line show the tract's own saved figures, so Map It and the tract
//    panel never disagree.
// 2. Ground with no land-type map is never a red error: a calm note says so
//    in plain words and the person goes straight into drawing.
// 3. "Part of this boundary..." is said only when the outline truly
//    straddles the edge of a mapped area.
//
// Server contract: scratchpad mapit/CONTRACT.md (backend fix/mapit-unmapped).
// Older servers send no `coverage` / `state_name` / `state_mapped`; see
// coverageOf for how that answer is read.
//
// Zero local imports on purpose, so `node src/lib/mapItCoverage.test.mts`
// runs bare (same reason as tillable.ts; see its header).

// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { fmtAcres } from './numberFormat.ts'

export type Coverage = 'full' | 'part' | 'none'
export const LAND_CLASS_KEYS = ['tillable', 'pasture', 'timber', 'water', 'other'] as const

export interface SavedFigures {
  /** acres per land type, the tract's own saved numbers (2 decimals) */
  acres: Record<string, number>
  soil: { rating: number | null; rating_type: string | null } | null
}

/** The parts of a classify answer this file reads. Every field optional:
 *  an older server, or a staff adapter, sends fewer. */
export interface ClassifyAnswerLike {
  polygons?: unknown[] | null
  source?: string | null
  engine_covered?: boolean | null
  coverage?: string | null
  state?: string | null
  state_name?: string | null
  state_mapped?: boolean | null
  /** The parcel's own figures (the tract panel's numbers), sent when the
   *  outline is still exactly that parcel's (server `parcel_id`). While the
   *  shapes on screen are the ones the map loaded, the totals show these. */
  parcel?: {
    acres?: Record<string, unknown> | null
    soil_rating?: unknown
    soil_rating_type?: string | null
  } | null
  saved?: {
    /** false = acres on file for the tract but no land-type shapes saved */
    shapes?: boolean | null
    acres?: Record<string, unknown> | null
    soil_rating?: unknown
    soil_rating_type?: string | null
  } | null
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

/** True when the answer is the tract's saved land types. */
export function isSavedAnswer(r: ClassifyAnswerLike | null | undefined): boolean {
  return !!r && r.source === 'saved'
}

/** How much of the outline sits on mapped ground.
 *  The server's own `coverage` wins. Without it (today's server): covered
 *  means full; not covered with some land types back means part of it is
 *  mapped; not covered with nothing back means none of it is (that is the
 *  unmapped-state answer, which used to read as "part"). */
export function coverageOf(r: ClassifyAnswerLike | null | undefined): Coverage {
  if (!r) return 'full'
  if (r.coverage === 'full' || r.coverage === 'part' || r.coverage === 'none') return r.coverage
  if (isSavedAnswer(r)) return 'full'
  if (r.engine_covered !== false) return 'full'
  return (r.polygons?.length ?? 0) > 0 ? 'part' : 'none'
}

/** The plain-words note for the Land Types step, or null for none.
 *  `fallbackStateName` is the name of the state Map It was opened in, used
 *  only when the server sends no state_name. */
export function coverageNote(
  r: ClassifyAnswerLike | null | undefined,
  fallbackStateName?: string | null,
): string | null {
  if (!r || isSavedAnswer(r)) return null
  const onFile = acresOnFileOf(r)
  if (onFile) return acresOnFileNote(onFile)
  const cov = coverageOf(r)
  if (cov === 'full') return null
  if (cov === 'part') {
    return 'Part of this boundary is outside the mapped area, so the land types there '
         + "aren't filled in yet. Draw them in and we'll total the acres."
  }
  // none: only name the state when the server says that state has no map.
  const name = (r.state_name || '').trim() || (fallbackStateName || '').trim()
  if (r.state_mapped === false && name) {
    return `Land types aren't mapped in ${name} yet. Draw them here and we'll total the acres.`
  }
  return "Land types aren't filled in for this ground yet. Draw them here and we'll total the acres."
}

/** Open straight into drawing: nothing came back because none of the
 *  ground is mapped (never for a saved answer, even an empty one). */
export function shouldStartDrawing(r: ClassifyAnswerLike | null | undefined): boolean {
  if (!r || isSavedAnswer(r)) return false
  if (acresOnFileOf(r)) return true
  return coverageOf(r) === 'none' && (r.polygons?.length ?? 0) === 0
}

/** The tract's saved figures from a saved answer, or null. All five land
 *  types are always present (missing = 0). No tillable acres = no soil
 *  rating (owner 12/10: a dash, never a whole-tract number). */
export function savedFiguresOf(r: ClassifyAnswerLike | null | undefined): SavedFigures | null {
  if (!isSavedAnswer(r) || !r!.saved || !r!.saved.acres) return null
  return figuresOf(r!)
}

function figuresOf(r: ClassifyAnswerLike): SavedFigures {
  return blockFigures(r.saved!)
}

function blockFigures(b: { acres?: Record<string, unknown> | null; soil_rating?: unknown; soil_rating_type?: string | null }): SavedFigures {
  const acres: Record<string, number> = {}
  for (const c of LAND_CLASS_KEYS) acres[c] = num(b.acres?.[c]) ?? 0
  const rating = num(b.soil_rating)
  const soil = rating != null && acres.tillable > 0
    ? { rating, rating_type: b.soil_rating_type || null }
    : null
  return { acres, soil }
}

/** The parcel's own figures from an engine answer for that parcel's
 *  untouched outline, or null. Map It's bar then reads the tract panel's
 *  numbers while the loaded shapes are unchanged (owner rule: no screen
 *  differs; AR 97b5ddf2 showed 89.91 ac tillable in the bar against 89.49
 *  on the panel, the bar adding up the tidied shapes itself). */
export function parcelFiguresOf(r: ClassifyAnswerLike | null | undefined): SavedFigures | null {
  if (!r || isSavedAnswer(r) || !r.parcel || !r.parcel.acres) return null
  return blockFigures(r.parcel)
}

/** Acres on file but no land-type shapes saved, and the map had nothing
 *  either (server: `saved.shapes === false`, `polygons` empty). The totals
 *  then show the tract's own acres, the panel's numbers, until the person
 *  draws a first shape (sandbox 2180af47: "16.86 ac tillable" on the panel,
 *  0.00 ac in Map It). Null otherwise. */
export function acresOnFileOf(r: ClassifyAnswerLike | null | undefined): SavedFigures | null {
  if (!r || isSavedAnswer(r) || !r.saved || r.saved.shapes !== false || !r.saved.acres) return null
  if ((r.polygons?.length ?? 0) > 0) return null
  const f = figuresOf(r)
  return LAND_CLASS_KEYS.some((c) => f.acres[c] > 0) ? f : null
}

/** "This tract has 16.86 tillable acres on file, but no land-type shapes
 *  drawn yet. Draw them here and we'll total the acres." */
export function acresOnFileNote(f: SavedFigures): string {
  const parts = LAND_CLASS_KEYS.filter((c) => f.acres[c] > 0).map((c) => `${fmtAcres(f.acres[c])} ${c}`)
  const list = parts.length <= 1 ? parts.join('')
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
  return `This tract has ${list} acres on file, but no land-type shapes drawn yet. `
       + "Draw them here and we'll total the acres."
}

/** Totals for the Land Types row: the saved figures while the shapes are
 *  exactly what was loaded, else the acres measured from the shapes. */
export function pickTotals(
  measured: Record<string, number>,
  saved: SavedFigures | null,
  unchanged: boolean,
): Record<string, number> {
  if (!saved || !unchanged) return measured
  const t: Record<string, number> = { ...measured }
  for (const c of LAND_CLASS_KEYS) t[c] = saved.acres[c] ?? 0
  return t
}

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
  saved?: {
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
  return coverageOf(r) === 'none' && (r.polygons?.length ?? 0) === 0
}

/** The tract's saved figures from a saved answer, or null. All five land
 *  types are always present (missing = 0). No tillable acres = no soil
 *  rating (owner 12/10: a dash, never a whole-tract number). */
export function savedFiguresOf(r: ClassifyAnswerLike | null | undefined): SavedFigures | null {
  if (!isSavedAnswer(r) || !r!.saved || !r!.saved.acres) return null
  const acres: Record<string, number> = {}
  for (const c of LAND_CLASS_KEYS) acres[c] = num(r!.saved.acres[c]) ?? 0
  const rating = num(r!.saved.soil_rating)
  const soil = rating != null && acres.tillable > 0
    ? { rating, rating_type: r!.saved.soil_rating_type || null }
    : null
  return { acres, soil }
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

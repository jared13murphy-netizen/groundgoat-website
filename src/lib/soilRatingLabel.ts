/**
 * Single source of truth for "what do we call this record's soil rating".
 *
 * Owner rule (2026-09-13): whenever we show a soil rating anywhere on the
 * website or app, we must say what TYPE of rating it is (NCCPI, WAPI, PI,
 * CSR2, CPI, ...) — and that type must come from the record's own
 * `soil_rating_type` field, NEVER guessed from state. A state-based guess
 * can be wrong (some Indiana tracts are NCCPI not WAPI, some ND tracts are
 * PI not NCCPI), so this file replaces the five separate STATE_SOIL_LABELS
 * lookup tables that used to live in PortalListPanel, PortalComparablesPanel,
 * PortalComparablesReportPanel, PortalReportPanel, and subjectStats — the
 * owner's other hard rule is "never duplicate the same lookup in multiple
 * places."
 */

// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { fmtRating, isNoRating } from './numberFormat.ts'

interface SoilTypeRecord {
  soil_rating_type?: string | null
  soilRatingType?: string | null
  /** The record's rating. When the record carries one and it is no rating
   *  (null / 0, owner 12/24) its type is not shown: a no-rating tract gets
   *  the same label whether its rating is null or a stored 0. */
  soil_rating?: unknown
  soilRating?: unknown
  csr2?: unknown
}

/** The record's own type, or null when it carries a rating field and that
 *  rating is no rating (null / 0) — owner 12/24: 0 reads exactly like null,
 *  label included. */
function typeOf(r: SoilTypeRecord | null | undefined): string | null {
  if (!r) return null
  const type = r.soil_rating_type ?? r.soilRatingType
  if (!type) return null
  const carries = 'soil_rating' in r || 'soilRating' in r || 'csr2' in r
  if (carries && isNoRating(r.soil_rating) && isNoRating(r.soilRating) && isNoRating(r.csr2)) return null
  return type
}

/**
 * Resolve the display label for a soil rating: the record's own type wins,
 * else the first non-empty type found among `tracts` (e.g. a listing's
 * tracts when the listing itself carries no type), else the generic
 * fallback 'Soil Rating'.
 */
export function soilRatingLabel(
  rec?: SoilTypeRecord | null,
  tracts?: Array<SoilTypeRecord | null> | null,
): string {
  const own = typeOf(rec)
  if (own) return own
  if (tracts) {
    for (const t of tracts) {
      const type = typeOf(t)
      if (type) return type
    }
  }
  return 'Soil Rating'
}

/** "$/<type>" (or "$/Soil Rating" when no type is known). */
export function perSoilRatingLabel(
  rec?: SoilTypeRecord | null,
  tracts?: Array<SoilTypeRecord | null> | null,
): string {
  return '$/' + soilRatingLabel(rec, tracts)
}

/** "Avg <type>" (or "Avg Soil Rating" when no type is known). */
export function avgSoilRatingLabel(
  rec?: SoilTypeRecord | null,
  tracts?: Array<SoilTypeRecord | null> | null,
): string {
  return 'Avg ' + soilRatingLabel(rec, tracts)
}

/** Save-status suffix for a Workshop / land-cover save of a PUBLISHED tract
 *  whose soil rating staff typed (from the auction company). The server
 *  keeps the typed number and returns the calculated one beside it
 *  (soil_rating_kept / calculated_soil_rating), so staff see both. With no
 *  tillable ground the rating is a dash and the typed number is parked
 *  (held_soil_rating). Empty when nothing was kept. */
export function keptTypedRatingNote(data: {
  soil_rating_kept?: boolean | null
  soil_rating?: number | null
  calculated_soil_rating?: number | null
  calculated_soil_rating_type?: string | null
  held_soil_rating?: number | null
  soil_rating_source?: string | null
} | null | undefined): string {
  // Whose number was kept: staff typed it, or it is the auction company's
  // (soil_rating_source 'scraped' — stated in the listing; owner 12/20).
  const who = data?.soil_rating_source === 'scraped' ? "the auction company's" : 'typed'
  // Owner 12/20: no tillable ground = no soil rating (a dash), typed too.
  // The typed number stays on file and returns when tillable ground is drawn.
  if (isNoRating(data?.soil_rating) && data?.held_soil_rating != null && !isNoRating(data.held_soil_rating)) {
    return ` · no tillable ground, so no soil rating (${who} ${fmtRating(data.held_soil_rating)} kept on file)`
  }
  if (!data?.soil_rating_kept || data.soil_rating == null || isNoRating(data.soil_rating)) return ''
  const typed = fmtRating(data.soil_rating)
  if (isNoRating(data.calculated_soil_rating)) return ` · kept ${who} soil rating ${typed}`
  const calc = fmtRating(data.calculated_soil_rating)
  const type = data.calculated_soil_rating_type ? ` ${data.calculated_soil_rating_type}` : ''
  return ` · kept ${who} soil rating ${typed} (calculated ${calc}${type})`
}

/** The staged soil rating Verify publishes (backend
 *  soil_rating_source.pick_staged_soil), so the staging screen highlights
 *  what will actually go live. Default (owner 12/20): the auction company's
 *  number when we have it, else our calculation. Staff's pick wins (owner
 *  12/21): a hand-typed number, an explicit "computed" pick (our
 *  calculation over the company's), an explicit "scraped" pick even when
 *  empty. */
export function stagedSoilPick(
  scrapedRating: number | null | undefined,
  computedRating: number | null | undefined,
  chosen: 'scraped' | 'computed' | null | undefined,
  manualRating?: number | null,
): 'manual' | 'scraped' | 'computed' | null {
  if (manualRating != null) return 'manual'
  if (chosen === 'scraped') return 'scraped'
  // owner 12/21: staff may pick our calculation over the company's number
  if (chosen === 'computed' && computedRating != null) return 'computed'
  if (scrapedRating != null) return 'scraped'
  if (computedRating != null) return 'computed'
  return null
}

/** One soil map unit's rating line in the tract panels' "Soil & Land Data"
 *  table: the per-soil state rating the server weighted the tract's rating
 *  from (unit.state_rating), under the label the server names for it
 *  (soil-data `rating_label`, e.g. "South Dakota PI", the same words the
 *  reports print). Never a hard-coded "NCCPI". An unrated soil is a dash. */
export function soilUnitRatingText(
  unit: { state_rating?: number | null; state_rating_type?: string | null } | null | undefined,
  ratingLabel?: string | null,
): string {
  const label = ratingLabel || unit?.state_rating_type || 'Soil rating'
  const v = unit?.state_rating
  return `${label}: ${fmtRating(v, '–')}`
}

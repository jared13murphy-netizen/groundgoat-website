/**
 * The four Subject Tract tiles ([label, value]) for SubjectStrip. Pure, so
 * src/lib/subjectStripTiles.test.ts can run it with plain node.
 *
 * A PARCEL subject (server `display` strings, or `serverOnly`) prints the
 * server's strings verbatim and nothing else — no client math. Tract subjects
 * keep the numeric path.
 */
// @ts-ignore TS5097: node runs the test on this file directly, so imports carry .ts (same as format.ts)
import { toNum } from './format.ts'
// @ts-ignore TS5097: node runs the test on this file directly, so imports carry .ts (same as format.ts)
import { subjectTillableAcres } from './subjectStats.ts'
// @ts-ignore TS5097: node runs the test on this file directly, so imports carry .ts (same as format.ts)
import { soilRatingLabel } from './soilRatingLabel.ts'
// @ts-ignore TS5097: node runs the test on this file directly, so imports carry .ts (same as format.ts)
import { UPDATING, figDisplay, figShown, DASH, GENERIC_RATING_LABEL, type ServerDisplay } from './parcelFigures.ts'
// @ts-ignore TS5097: node runs the test on this file directly, so imports carry .ts (same as format.ts)
import { fmtAcres, fmtPct, fmtRating } from './numberFormat.ts'
// @ts-ignore TS5097: node runs the test on this file directly, so imports carry .ts (same as format.ts)
import { isMissingValue } from './missingValue.ts'

export interface SubjectTileInput {
  totalAcres?: number | string | null
  tillableAcres?: number | string | null
  pctTillable?: number | string | null
  soilRating?: number | string | null
  soilRatingType?: string | null
  remeasuring?: boolean | null
  display?: ServerDisplay | null
  serverOnly?: boolean
}

export function subjectStripTiles(p: SubjectTileInput): [string, string][] {
  const { totalAcres, tillableAcres, pctTillable, soilRating, soilRatingType, remeasuring, display, serverOnly } = p
  const totalNum = toNum(totalAcres)
  const tillable = subjectTillableAcres(totalAcres, tillableAcres, pctTillable)

  const explicitPct = toNum(pctTillable)
  const derivedPct = tillable != null && totalNum != null && totalNum !== 0
    ? (tillable / totalNum) * 100
    : null
  // A parcel subject always carries the server's pct (parcelFigures), so the
  // derived fallback only runs for tract subjects / old API payloads.
  const pct = explicitPct != null ? explicitPct : derivedPct  // 0-100, rounded once at print (fmtPct)

  const soil = toNum(soilRating)
  const soilLabel = soilRatingLabel({ soil_rating_type: soilRatingType, soil_rating: soil })

  const fromServer = !!display || !!serverOnly
  const d = { display: display ?? null }
  const serverLabel = figDisplay(d, 'rating_label')
  return fromServer
    ? [
        ['Total Acres', figDisplay(d, 'acres')],
        ['Tillable Acres', figDisplay(d, 'tillable_acres')],
        ['% Tillable', figDisplay(d, 'pct_tillable')],
        // owner 12/24: no rating (a dashed rating) gets the generic label, never the server's type
        [!figShown(figDisplay(d, 'rating')) ? GENERIC_RATING_LABEL : figShown(serverLabel) ? serverLabel : soilLabel, figDisplay(d, 'rating')],
      ]
    : [
        ['Total Acres', fmtAcres(totalAcres)],  // owner 12/21: 2 decimals, same as the PDF and the app
        ['Tillable Acres', remeasuring ? UPDATING : fmtAcres(tillable)],
        ['% Tillable', remeasuring ? UPDATING : pct != null ? fmtPct(pct) : DASH],
        [soilLabel, remeasuring ? UPDATING : fmtRating(soil)],
      ]
}

/** The tiles the strip draws (owner 12/26): a figure we don't have is not
 *  shown — no "Total Acres —" tile. The soil rating tile (the last one) always
 *  stays, a dash included, by owner rule (12/24: "Soil Rating —"). */
export function visibleSubjectTiles(tiles: [string, string][]): [string, string][] {
  return tiles.filter(([, value], i) => i === tiles.length - 1 || !isMissingValue(value))
}

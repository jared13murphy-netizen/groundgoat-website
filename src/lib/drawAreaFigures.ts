// The figures of a drawn area (Quick Draw). One list, so the panel and
// "Copy stats" always say the same. A figure that does not exist has no line
// (missingValue.ts); where the ground is not mapped only the acres are real.
// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.mts` load this (no allowImportingTsExtensions)
import { fmtAcres, fmtRating, isNoRating } from './numberFormat.ts'
// @ts-ignore TS5097
import { isMissingValue, soilRatingShown } from './missingValue.ts'

export interface DrawAreaStats {
  covered: boolean
  tillable_acres: number | null; timber_acres: number | null; water_acres: number | null
  rating: number | null; rating_type: string | null
}
export interface DrawAreaFigure { key: 'tillable' | 'timber' | 'water' | 'soil'; label: string; value: string }

export function drawAreaFigures(s: DrawAreaStats | null, loading = false): DrawAreaFigure[] {
  if (loading) {
    return [
      { key: 'tillable', label: 'Tillable', value: '…' }, { key: 'timber', label: 'Timber', value: '…' },
      { key: 'water', label: 'Water', value: '…' }, { key: 'soil', label: 'Soil rating', value: '…' },
    ]
  }
  if (!s?.covered) return []
  const acres = ([['tillable', 'Tillable', s.tillable_acres], ['timber', 'Timber', s.timber_acres], ['water', 'Water', s.water_acres]] as const)
    .filter(([, , v]) => !isMissingValue(v))
    .map(([key, label, v]): DrawAreaFigure => ({ key, label, value: `${fmtAcres(v)} ac` }))
  if (!soilRatingShown(s.rating, s.tillable_acres)) return acres
  const typed = s.rating_type && !isNoRating(s.rating) ? ` (${s.rating_type})` : ''
  return [...acres, { key: 'soil', label: `Soil rating${typed}`, value: fmtRating(s.rating) }]
}

// Owner 12/24: a soil rating of 0 is no rating — a dash on every screen,
// exactly like a missing one (backend number_format.fmt_rating / is_no_rating).
//   node src/lib/soilRatingZeroDash.test.mts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fmtRating, isNoRating, NULL_TEXT } from './numberFormat.ts'
import { fmtFigRating } from './parcelFigures.ts'
import { soilText } from './staffLandCover.ts'
import { keptTypedRatingNote, soilUnitRatingText } from './soilRatingLabel.ts'
import { tractRates } from './priceRules.ts'
import { summarizeComps } from './compAverages.ts'
import { soilRatingLabel, perSoilRatingLabel, avgSoilRatingLabel } from './soilRatingLabel.ts'
import { subjectStripTiles } from './subjectStripTiles.ts'
import { fromServerFigures, savedTractFigures, parcelRowFields } from './parcelFigures.ts'

// the shared rule
for (const v of [0, 0.0, -0, '0', '0.0', 0.04, -0.04, null, undefined, NaN, '', 'abc', Infinity]) {
  assert.equal(fmtRating(v), NULL_TEXT, `fmtRating(${String(v)})`)
  assert.equal(fmtRating(v, null), null, `fmtRating(${String(v)}, null)`)
  assert.equal(isNoRating(v), true, `isNoRating(${String(v)})`)
}
assert.equal(fmtRating(0.05), '0.1')
assert.equal(fmtRating(84), '84.0')
assert.equal(isNoRating(0.05), false)
assert.equal(isNoRating(72.3), false)

// screens built on the shared rule
assert.equal(fmtFigRating(0), null)
assert.equal(fmtFigRating(131.24), '131.2')
assert.equal(soilText(0, 'CSR2'), 'no rating')
assert.equal(soilText(0, 'CSR2', NULL_TEXT), NULL_TEXT)
assert.equal(soilText(72.3, 'CSR2'), '72.3 (CSR2)')
assert.equal(soilUnitRatingText({ state_rating: 0, state_rating_type: 'PI' }), 'PI: –')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: 0 }), '')
assert.equal(keptTypedRatingNote({ soil_rating_kept: true, soil_rating: 80, calculated_soil_rating: 0 }), ' · kept typed soil rating 80.0')

// $/soil rating is a dash (null) when the rating is 0 — never Infinity / NaN / $0
const r0 = tractRates({ sale_price: 800000, total_acres: 80, tillable_acres: 78, soil_rating: 0 })
assert.equal(r0.pricePerSoilRating, null)
assert.equal(r0.pricePerAcre, 10000)
const s = summarizeComps([
  { sale_price: 800000, total_acres: 80, tillable_acres: 78, soil_rating: 0 },
  { sale_price: 900000, total_acres: 90, tillable_acres: 88, soil_rating: 80 },
] as any)
assert.equal(s.ratedCount, 1)
assert.equal(s.soilRating, 80)
assert.ok(s.avgPricePerSoil !== null && Number.isFinite(s.avgPricePerSoil))

// no screen guards a rating with "!= null" and then prints it with a type
// suffix (a stored 0 would read "— CSR2" while a missing one reads "—").
const bad: string[] = []
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f)
    if (statSync(p).isDirectory()) { walk(p); continue }
    if (!/\.(ts|tsx)$/.test(f) || /\.test\./.test(f)) continue
    const src = readFileSync(p, 'utf8')
    const re = /(soil_rating|\.rating)\s*!=\s*null\s*\?\s*`[^`]*\$\{\s*fmtRating/g
    if (re.test(src)) bad.push(p)
  }
}
walk(new URL('..', import.meta.url).pathname)
assert.deepEqual(bad, [], 'rating printed with a type after a != null guard (use isNoRating)')

// 0 is indistinguishable from null — label AND value, for each helper (owner 12/24)
const same = (name: string, f: (r: number | null) => unknown) =>
  assert.deepEqual(f(0), f(null), `${name}: rating 0 must read exactly like null`)
for (const [k, kt] of [['soil_rating', 'soil_rating_type'], ['soilRating', 'soilRatingType']] as const) {
  const rec = (r: number | null) => ({ [k]: r, [kt]: 'CSR2' })
  same(`soilRatingLabel ${k}`, r => [soilRatingLabel(rec(r)), fmtRating(r)])
  same(`perSoilRatingLabel ${k}`, r => perSoilRatingLabel(rec(r)))
  same(`avgSoilRatingLabel ${k}`, r => avgSoilRatingLabel(rec(r)))
  same(`soilRatingLabel tracts ${k}`, r => soilRatingLabel(null, [rec(r), { [k]: 80, [kt]: 'PI' }]))
  same(`avgSoilRatingLabel subject+tracts ${k}`, r => avgSoilRatingLabel(rec(r), [{ [k]: null, [kt]: null }]))
}
assert.equal(soilRatingLabel({ soil_rating: 0, soil_rating_type: 'CSR2' }), 'Soil Rating')
assert.equal(soilRatingLabel({ soil_rating: 72.3, soil_rating_type: 'CSR2' }), 'CSR2')
assert.equal(soilRatingLabel({ soil_rating_type: 'CSR2' }), 'CSR2') // no rating field: type only
same('subjectStripTiles', r => subjectStripTiles({ totalAcres: 80, tillableAcres: 70, soilRating: r, soilRatingType: 'CSR2' }))
same('fromServerFigures', r => { const f = fromServerFigures({ rating: r, rating_label: 'CSR2', acres: 80 } as any); return [f.rating === 0 ? null : f.rating, f.ratingLabel, fmtFigRating(f.rating)] })
same('savedTractFigures', r => { const f = savedTractFigures({ acres: 80, tillable_acres: 70, soil: { rating: r, rating_type: 'CSR2' } }); return [f.ratingLabel, fmtFigRating(f.rating)] })
same('parcelRowFields', r => { const row: any = parcelRowFields(fromServerFigures({ rating: r, rating_label: 'CSR2', acres: 80 } as any), 'per_acre'); return [row.soilRatingType, soilRatingLabel(row), fmtRating(row.soilRating)] })

console.log('soil rating 0 = dash ok')

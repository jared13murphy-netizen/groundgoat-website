// ONE comp-report summary for every surface on the site (owner 2026-10-27):
// the Comparable Sales slide-out on /access (both portal report panels), the
// two /listings report pages, and — through the same formulas — the PDF and
// spreadsheet the backend builds (ground-goat-backend/comps_summary.py) and
// the app (ground-goat-mobile/src/utils/compAverages.js). All three pin the
// same fixture in their tests so they cannot drift.
//
// OWNER RULES
// - The three PRICE averages are ACRE-WEIGHTED — SUM(sale) / SUM(denominator)
//   — never a mean of each comp's own ratio (a 2-acre comp must not count the
//   same as a 500-acre comp).
// - The SOIL RATING is weighted by each comp's TILLABLE ACRES — "calculated
//   based on the tillable polygons of each parcel or tract" — never a plain
//   mean. A comp with no tillable acres or no rating does not rate; the
//   surface says how many did ("7 of 9 rated").
// - TOTALS sit beside the averages: total acres, total tillable acres (+ %),
//   total sale dollars.
//
// PARCEL ROWS (owner 11/19): the inputs are the server's per-parcel figures
// (price, Regrid acres, tillable acres, rating — src/lib/parcelFigures.ts);
// this module only AGGREGATES them, with the same weighting as before:
// $/acre = SUM(price)/SUM(acres), $/till = SUM(price)/SUM(tillable) over rows
// passing the 1 ac / 25% rule, $/rating = SUM(price)/SUM(rating × acres),
// rating = SUM(rating × tillable)/SUM(tillable). No per-parcel figure is
// computed here except saleOf's $/acre × acres for rows with no price.
//
// Field names: call sites send snake_case (API payloads) or camelCase
// (TractSaleData), so every accessor reads both. Every accessor coerces
// through toNum — DECIMAL columns arrive as JSON strings and `+=` on a
// string concatenates.

// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { roundHalfUp } from './numberFormat.ts'

export interface CompAverageInput {
  sale_price?: number | string | null
  salePrice?: number | string | null
  price_per_acre?: number | string | null
  pricePerAcre?: number | string | null
  total_acres?: number | string | null
  totalAcres?: number | string | null
  tillable_acres?: number | string | null
  tillableAcres?: number | string | null
  soil_rating?: number | string | null
  soilRating?: number | string | null
  /** Parcel rows (owner 11/19): every figure above is the server's per-parcel
   *  value (src/lib/parcelFigures.ts). A parcel being re-measured shows
   *  "Updating…", so its tillable acres and rating stay out of the totals and
   *  averages until the server has the new numbers. */
  remeasuring?: boolean | null
  /** The server's price style; 'total' sales stay out of the per-acre averages. */
  price_mode?: string | null
  priceMode?: string | null
  /** 'asking' is not a sale: out of the totals and averages. */
  price_basis?: string | null
  priceBasis?: string | null
  price?: { basis?: string | null } | null
  sale_status?: string | null
  saleStatus?: string | null
}

export interface CompSummary {
  count: number
  /** the rows the figures are made of: unsold ground is left out */
  soldCount: number
  totalAcres: number | null
  totalTillable: number | null
  /** totalTillable / totalAcres × 100 */
  pctTillable: number | null
  totalSale: number | null
  /** comps that contributed to soilRating (rating AND tillable acres > 0) */
  ratedCount: number
  /** comps counted in totalSale / avgPricePerAcre / avgPricePerTillable /
   *  avgPricePerSoil (owner 12/4: each price figure says how many it covers) */
  pricedCount: number
  ppaCount: number
  pptaCount: number
  ppsrCount: number
  avgPricePerAcre: number | null
  avgPricePerTillable: number | null
  avgPricePerSoil: number | null
  avgAcres: number | null
  avgTillable: number | null
  /** tillable-acre-weighted soil rating */
  soilRating: number | null
}

/** Kept for existing call sites; identical numbers to summarizeComps. */
export interface CompAverages {
  avgPricePerAcre: number | null
  avgPricePerTillable: number | null
  avgPricePerSoil: number | null
  avgAcres: number | null
  avgTillable: number | null
  /** tillable-weighted (owner 2026-10-27) — was a plain mean before */
  avgSoilRating: number | null
}

// Local copy of lib/format's toNum so this module has no imports and the
// node-runnable test (compAverages.test.ts) can load it directly.
function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : null
}

function nonneg(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}
function pos(v: number | string | null | undefined): number | null {
  const n = toNum(v)
  return n !== null && n !== undefined && Number.isFinite(n) && n > 0 ? n : null
}

/** Ground that did not sell: only an asking price, or a sale status other than
 *  sold with no sale price. No status (a parcel) is not unsold.
 *  (= comps_summary.is_unsold) */
function isUnsold(c: CompAverageInput): boolean {
  if ((c.price?.basis ?? c.price_basis ?? c.priceBasis) === 'asking') return true
  const status = c.sale_status ?? c.saleStatus
  return !!status && status !== 'sold' && !pos(c.sale_price ?? c.salePrice)
}

/** The rows every total and average is made of (owner 12/31): unsold ground is
 *  listed, never added in. A list of nothing but unsold ground is 0 sales. */
export function soldOnly<T extends CompAverageInput>(comps: T[]): T[] {
  return comps.filter(c => !isUnsold(c))
}

/** The heading over a report's rows: nothing sold, so never called sales. */
export function listHeading(items: CompAverageInput[], sales: string): string {
  return items.length && !soldOnly(items).length ? 'Comparables' : sales
}

/** How many sales a saved report holds, counted as the opened report counts
 *  them (soldOnly). The stored summary can predate that rule, so not from it. */
export function savedSaleCount(r: { items?: CompAverageInput[] | null; item_count: number }): number {
  return r.items?.length ? soldOnly(r.items).length : r.item_count
}

function saleOf(c: CompAverageInput): number | null {
  if (isUnsold(c)) return null // an asking price is not a sale
  const sale = pos(c.sale_price ?? c.salePrice)
  if (sale) return sale
  const ppa = pos(c.price_per_acre ?? c.pricePerAcre)
  const acres = pos(c.total_acres ?? c.totalAcres)
  return ppa && acres ? ppa * acres : null
}

function ratio(num: number, den: number): number | null {
  return den > 0 ? num / den : null
}

export function summarizeComps(comps: CompAverageInput[]): CompSummary {
  let count = 0
  let totAcres = 0, totTill = 0, saleSum = 0
  let anySale = false, anyAcres = false, anyTill = false
  let ppaNum = 0, ppaDen = 0, pptaNum = 0, pptaDen = 0, ppsrNum = 0, ppsrDen = 0
  let acresCount = 0, tillCount = 0
  let soilNum = 0, soilDen = 0, rated = 0
  let priced = 0, ppaN = 0, pptaN = 0, ppsrN = 0

  const used = soldOnly(comps || [])
  count = (comps || []).length
  for (const c of used) {
    const acres = pos(c.total_acres ?? c.totalAcres)
    const till = c.remeasuring ? null : pos(c.tillable_acres ?? c.tillableAcres)
    const soil = c.remeasuring ? null : pos(c.soil_rating ?? c.soilRating)
    const sale = saleOf(c)
    if (acres) { totAcres += acres; acresCount++; anyAcres = true }
    // a MEASURED 0 counts in Avg Tillable (ties out to total ÷ comps; server comps_summary 11/20)
    const till0 = c.remeasuring ? null : nonneg(c.tillable_acres ?? c.tillableAcres)
    if (till0 != null) { totTill += till0; tillCount++; if (till0 > 0) anyTill = true }
    if (sale) {
      anySale = true
      saleSum += sale
      priced++
    }
    // A total-price sale (server price_mode) stays in the totals and is left out
    // of every per-acre average (= comps_summary.summarize).
    if (sale && (c.price_mode ?? c.priceMode) !== 'total') {
      if (acres) { ppaNum += sale; ppaDen += acres; ppaN++ }
      // ONE rule (owner 11/17, = priceRules.ts pptaOk/ppratingOk and backend
      // comps_summary): $/till only when tillable >= 1 ac AND >= 25% of the
      // acres; $/rating only when tillable >= 25%. Copied, not imported (this
      // module stays import-free for its node-runnable test).
      // The 25% is judged on the whole % shown, half up (owner 11/21, 4a).
      const share = (till && acres) ? till / acres : 0
      const shareOk = (roundHalfUp(share * 100) ?? 0) >= 25
      if (till && till >= 1 && shareOk) { pptaNum += sale; pptaDen += till; pptaN++ }
      if (soil && acres && shareOk) { ppsrNum += sale; ppsrDen += soil * acres; ppsrN++ }
    }
    if (soil && till) { soilNum += soil * till; soilDen += till; rated++ }
  }

  return {
    count,
    soldCount: used.length,
    totalAcres: anyAcres ? totAcres : null,
    totalTillable: anyTill ? totTill : null,
    pctTillable: totAcres > 0 ? (totTill / totAcres) * 100 : null,
    totalSale: anySale ? saleSum : null,
    ratedCount: rated,
    pricedCount: priced,
    ppaCount: ppaN,
    pptaCount: pptaN,
    ppsrCount: ppsrN,
    avgPricePerAcre: ratio(ppaNum, ppaDen),
    avgPricePerTillable: ratio(pptaNum, pptaDen),
    avgPricePerSoil: ratio(ppsrNum, ppsrDen),
    avgAcres: acresCount ? totAcres / acresCount : null,
    avgTillable: tillCount ? totTill / tillCount : null,
    soilRating: ratio(soilNum, soilDen),
  }
}

export function computeCompAverages(comps: CompAverageInput[]): CompAverages {
  const s = summarizeComps(comps)
  return {
    avgPricePerAcre: s.avgPricePerAcre,
    avgPricePerTillable: s.avgPricePerTillable,
    avgPricePerSoil: s.avgPricePerSoil,
    avgAcres: s.avgAcres,
    avgTillable: s.avgTillable,
    avgSoilRating: s.soilRating,
  }
}

/** "9 of 28 priced" for each price figure that leaves comps out, "" when it
 *  covers them all (owner 12/4). Same wording as the server's
 *  comps_summary.coverage_notes, which the panel prints when it has it. */
export function coverageNotes(s: CompSummary): Record<'total_sale' | 'avg_ppa' | 'avg_ppta' | 'avg_ppsr', string> {
  const note = (k: number, word: string) => (s.soldCount > 0 && k < s.soldCount ? `${k} of ${s.soldCount} ${word}` : '')
  // "counted" is always against the priced sales, the same M for every measure
  // (owner 12/31); a figure that covers every priced sale says how many are priced.
  const measure = (k: number) => (k < s.pricedCount ? `${k} of ${s.pricedCount} counted` : note(k, 'priced'))
  return {
    total_sale: note(s.pricedCount, 'priced'),
    avg_ppa: measure(s.ppaCount),
    avg_ppta: measure(s.pptaCount),
    avg_ppsr: measure(s.ppsrCount),
  }
}

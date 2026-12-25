/**
 * Auction company analysis — all the arithmetic, in one place.
 *
 * The backend sends one row per auction tract (sold or no-sale). Every table,
 * chart and map on the page is counted from those rows by the functions here,
 * so a filter change recounts everything from the same source.
 *
 * Definitions (also printed on the page's "How to read this" tab):
 *   auction        one listing with at least one sold tract
 *   acres / $      sum over sold tracts
 *   $/acre         total $ ÷ total acres (acre-weighted)
 *   cropland tract sold tract of 20+ acres that is at least 75% tillable
 */

import { fixed, fmtAcres, fmtCount, fmtMoney, fmtPctFraction, fmtRate, fmtRating, isNoRating, roundHalfUp } from '@/lib/numberFormat'

export interface Row {
  l: string; c: number; s: 0 | 1; d: string; st: string; co: string
  a: number | null; t: number | null; sp: number | null; p: number | null
  r: number | null; rt: string; n: number | null
  y: number | null; x: number | null; g: 0 | 1; v: 0 | 1
  lt: string; ti: string; tn: string
}
export interface Company { i: number; id: string; name: string; city: string; state: string; website: string; key: string | null }
export interface Featured { key: string; label: string; group: 'subject' | 'asked' | 'added' }
export interface ResearchFact { label: string; value: string; source?: string; source_label?: string }
export interface Research {
  summary?: string
  employees?: string
  agents?: string
  offices?: string
  ownership?: string
  founded?: string
  facts?: ResearchFact[]
}
export interface Feed {
  generated_at: string
  subject_key: string
  featured: Featured[]
  companies: Company[]
  rows: Row[]
  research: Record<string, Research>
  research_checked: string
}

export interface Entity { id: string; label: string; featured: boolean; group?: string; companyIdx: number[]; website: string; hq: string }
export interface XRow extends Row { e: string; m: string; crop: boolean; tillPct: number | null }

export const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const monthLabel = (m: string) => `${MON3[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`

/** Group companies into entities: a featured key (which may cover several
 *  company records, e.g. United Country offices) or a single company. */
export function prepare(feed: Feed): { entities: Entity[]; rows: XRow[]; byId: Record<string, Entity> } {
  const byId: Record<string, Entity> = {}
  const entOfCompany: string[] = []
  for (const f of feed.featured) byId[f.key] = { id: f.key, label: f.label, featured: true, group: f.group, companyIdx: [], website: '', hq: '' }
  for (const c of feed.companies) {
    const id = c.key && byId[c.key] ? c.key : `c${c.i}`
    if (!byId[id]) byId[id] = { id, label: c.name, featured: false, companyIdx: [], website: '', hq: '' }
    const e = byId[id]
    e.companyIdx.push(c.i)
    if (!e.website) e.website = c.website
    if (!e.hq) e.hq = [c.city, c.state].filter(Boolean).join(', ')
    entOfCompany[c.i] = id
  }
  const rows: XRow[] = feed.rows.map(r => {
    const tillPct = r.a && r.t != null ? Math.min(1, r.t / r.a) : null
    return { ...r, e: entOfCompany[r.c], m: r.d.slice(0, 7), tillPct, crop: r.s === 1 && (r.a || 0) >= 20 && tillPct != null && tillPct >= 0.75 }
  })
  const count: Record<string, number> = {}
  for (const r of rows) if (r.s) count[r.e] = (count[r.e] || 0) + 1
  const feat = feed.featured.map(f => byId[f.key])
  const rest = Object.values(byId).filter(e => !e.featured).sort((a, b) => (count[b.id] || 0) - (count[a.id] || 0))
  return { entities: [...feat, ...rest], rows, byId }
}

export const median = (v: number[]): number | null => {
  if (!v.length) return null
  const s = [...v].sort((a, b) => a - b)
  const k = s.length >> 1
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2
}
export const countyKey = (r: { st: string; co: string }) => `${r.st}|${normCounty(r.co)}`
export function normCounty(n: string): string {
  return (n || '').toLowerCase().replace(/\bcounty\b/g, '').replace(/\bsaint\b/g, 'st').replace(/\bste\b/g, 'ste').replace(/[^a-z]/g, '')
}

export const SIZE_BANDS: { key: string; label: string; lo: number; hi: number }[] = [
  { key: 'u40', label: 'Under 40 ac', lo: 0, hi: 40 },
  { key: '40', label: '40–79 ac', lo: 40, hi: 80 },
  { key: '80', label: '80–159 ac', lo: 80, hi: 160 },
  { key: '160', label: '160–319 ac', lo: 160, hi: 320 },
  { key: '320', label: '320+ ac', lo: 320, hi: Infinity },
]

export function landClass(r: Row): 'Farm' | 'Pasture' | 'Recreational' | 'Other' {
  const lt = r.lt || ''
  if (lt.includes('Farm')) return 'Farm'
  if (lt.includes('Pasture')) return 'Pasture'
  if (lt.includes('Recreational')) return 'Recreational'
  return 'Other'
}

export interface Stats {
  auctions: number; tracts: number; acres: number; dollars: number
  ppa: number | null; medianPpa: number | null
  cropTracts: number; cropMedianPpa: number | null; cropAcres: number
  cropPerNccpi: number | null; cropNccpiN: number
  acresPerAuction: number | null; tractsPerAuction: number | null; medianAuctionAcres: number | null
  noSaleAuctions: number; noSaleTracts: number; noSaleAcres: number
  states: { st: string; auctions: number; tracts: number; acres: number; dollars: number }[]
  counties: { key: string; st: string; co: string; auctions: number; tracts: number; acres: number; dollars: number }[]
  tillShare: number | null
  land: Record<string, number>
  sizes: number[]
  months: Record<string, { auctions: number; tracts: number; acres: number; dollars: number }>
  unverifiedTracts: number
  biggest: { l: string; title: string; d: string; st: string; co: string; acres: number; dollars: number; tracts: number }[]
}

/** Every figure for one set of rows (already filtered to an entity + period). */
export function stats(rows: XRow[]): Stats {
  const sold = rows.filter(r => r.s === 1)
  const acres = sold.reduce((s, r) => s + (r.a || 0), 0)
  const dollars = sold.reduce((s, r) => s + (r.sp || 0), 0)
  const perAuction: Record<string, { acres: number; dollars: number; tracts: number; r: XRow }> = {}
  for (const r of sold) {
    const a = (perAuction[r.l] ||= { acres: 0, dollars: 0, tracts: 0, r })
    a.acres += r.a || 0; a.dollars += r.sp || 0; a.tracts += 1
  }
  const auctionIds = Object.keys(perAuction)
  const noSale = rows.filter(r => r.s === 0)
  const noSaleAuctionIds = new Set(noSale.map(r => r.l).filter(l => !perAuction[l]))
  const crop = sold.filter(r => r.crop)
  const cropN = crop.filter(r => r.n && r.n > 0 && r.p)
  const group = <K extends string>(keyOf: (r: XRow) => K) => {
    const g: Record<string, { ls: Set<string>; tracts: number; acres: number; dollars: number; r: XRow }> = {}
    for (const r of sold) {
      const k = keyOf(r)
      const x = (g[k] ||= { ls: new Set(), tracts: 0, acres: 0, dollars: 0, r })
      x.ls.add(r.l); x.tracts += 1; x.acres += r.a || 0; x.dollars += r.sp || 0
    }
    return g
  }
  const gs = group(r => r.st || '??')
  const gc = group(r => countyKey(r))
  const gm = group(r => r.m)
  const tillRows = sold.filter(r => r.t != null && r.a)
  const land: Record<string, number> = { Farm: 0, Pasture: 0, Recreational: 0, Other: 0 }
  for (const r of sold) land[landClass(r)] += r.a || 0
  const sizes = SIZE_BANDS.map(b => sold.filter(r => (r.a || 0) >= b.lo && (r.a || 0) < b.hi).length)
  return {
    auctions: auctionIds.length, tracts: sold.length, acres, dollars,
    ppa: acres > 0 ? dollars / acres : null,
    medianPpa: median(sold.map(r => r.p as number)),
    cropTracts: crop.length, cropAcres: crop.reduce((s, r) => s + (r.a || 0), 0),
    cropMedianPpa: median(crop.map(r => r.p as number)),
    cropPerNccpi: median(cropN.map(r => (r.p as number) / (r.n as number))), cropNccpiN: cropN.length,
    acresPerAuction: auctionIds.length ? acres / auctionIds.length : null,
    tractsPerAuction: auctionIds.length ? sold.length / auctionIds.length : null,
    medianAuctionAcres: median(auctionIds.map(l => perAuction[l].acres)),
    noSaleAuctions: noSaleAuctionIds.size, noSaleTracts: noSale.length, noSaleAcres: noSale.reduce((s, r) => s + (r.a || 0), 0),
    states: Object.entries(gs).map(([st, x]) => ({ st, auctions: x.ls.size, tracts: x.tracts, acres: x.acres, dollars: x.dollars })).sort((a, b) => b.acres - a.acres),
    counties: Object.entries(gc).map(([key, x]) => ({ key, st: x.r.st, co: x.r.co, auctions: x.ls.size, tracts: x.tracts, acres: x.acres, dollars: x.dollars })).sort((a, b) => b.acres - a.acres),
    tillShare: tillRows.length ? tillRows.reduce((s, r) => s + Math.min(r.t as number, r.a as number), 0) / tillRows.reduce((s, r) => s + (r.a as number), 0) : null,
    land, sizes,
    months: Object.fromEntries(Object.entries(gm).map(([m, x]) => [m, { auctions: x.ls.size, tracts: x.tracts, acres: x.acres, dollars: x.dollars }])),
    unverifiedTracts: sold.filter(r => !r.v).length,
    biggest: auctionIds.map(l => ({ l, title: perAuction[l].r.ti, d: perAuction[l].r.d, st: perAuction[l].r.st, co: perAuction[l].r.co, acres: perAuction[l].acres, dollars: perAuction[l].dollars, tracts: perAuction[l].tracts }))
      .sort((a, b) => b.dollars - a.dollars).slice(0, 10),
  }
}

export interface Overlap { sharedCounties: number; counties: number; acresInShared: number; acresShare: number | null; newStates: string[]; sharedStates: string[] }
/** Where a company's sold ground sits relative to the counties and states
 *  the subject (Sullivan) sold in during the same period. */
export function overlap(company: Stats, subject: Stats): Overlap {
  const sc = new Set(subject.counties.map(c => c.key))
  const ss = new Set(subject.states.map(s => s.st))
  const shared = company.counties.filter(c => sc.has(c.key))
  const acresInShared = shared.reduce((s, c) => s + c.acres, 0)
  return {
    sharedCounties: shared.length, counties: company.counties.length, acresInShared,
    acresShare: company.acres > 0 ? acresInShared / company.acres : null,
    newStates: company.states.filter(s => !ss.has(s.st)).map(s => s.st),
    sharedStates: company.states.filter(s => ss.has(s.st)).map(s => s.st),
  }
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  let y = +from.slice(0, 4), m = +from.slice(5, 7)
  const ey = +to.slice(0, 4), em = +to.slice(5, 7)
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1; if (m > 12) { m = 1; y += 1 }
  }
  return out
}

/** The soil rating most tracts in a state carry (CSR2 in Iowa, PI in Illinois …). */
export function stateRatingType(rows: XRow[], st: string): string {
  const c: Record<string, number> = {}
  for (const r of rows) if (r.st === st && r.rt && r.r) c[r.rt] = (c[r.rt] || 0) + 1
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || 'NCCPI'
}

export interface CohortFilter { st: string; acLo: number; acHi: number; rLo: number; rHi: number; rt: string; minTill: number }
export function cohortRows(rows: XRow[], f: CohortFilter): XRow[] {
  return rows.filter(r => r.s === 1 && r.st === f.st && (r.a || 0) >= f.acLo && (r.a || 0) < f.acHi
    && r.rt === f.rt && r.r != null && !isNoRating(r.r) && r.r >= f.rLo && r.r < f.rHi
    && r.tillPct != null && r.tillPct >= f.minTill)
}
export interface CohortLine { e: string; n: number; medianPpa: number | null; lo: number; hi: number; avgRating: number; avgAcres: number; perRating: number | null }
export function cohortByEntity(rows: XRow[]): CohortLine[] {
  const g: Record<string, XRow[]> = {}
  for (const r of rows) (g[r.e] ||= []).push(r)
  return Object.entries(g).map(([e, v]) => {
    const p = v.map(r => r.p as number)
    return {
      e, n: v.length, medianPpa: median(p), lo: Math.min(...p), hi: Math.max(...p),
      avgRating: v.reduce((s, r) => s + (r.r as number), 0) / v.length,
      avgAcres: v.reduce((s, r) => s + (r.a as number), 0) / v.length,
      perRating: median(v.map(r => (r.p as number) / (r.r as number))),
    }
  }).sort((a, b) => b.n - a.n)
}

const R = 3958.8
export function miles(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = (bLat - aLat) * Math.PI / 180, dLng = (bLng - aLng) * Math.PI / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}
const dayNum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000

export interface NeighborParams { miles: number; days: number; ratingPct: number; tillPts: number }
export const NEIGHBOR_DEFAULT: NeighborParams = { miles: 25, days: 180, ratingPct: 0.08, tillPts: 0.15 }
export interface NeighborMatch { row: XRow; subject: XRow[]; subjectPpa: number; diff: number }
/**
 * "Same neighbourhood, same kind of ground": each cropland tract a company
 * sold is paired with the subject's cropland tracts that sold close by, close
 * in time, with a similar soil rating (same rating scale) and tillable share.
 * diff = the company's $/acre vs the average of the matched subject tracts.
 */
export function neighborMatches(rows: XRow[], subjectId: string, p: NeighborParams = NEIGHBOR_DEFAULT): Record<string, NeighborMatch[]> {
  const ok = (r: XRow) => r.crop && r.y != null && r.x != null && r.r != null && r.r > 0 && !!r.rt && !!r.p
  const subj = rows.filter(r => r.e === subjectId && ok(r))
  const out: Record<string, NeighborMatch[]> = {}
  for (const r of rows) {
    if (r.e === subjectId || !ok(r)) continue
    const day = dayNum(r.d)
    const m = subj.filter(s => s.rt === r.rt
      && Math.abs(dayNum(s.d) - day) <= p.days
      && Math.abs((s.r as number) - (r.r as number)) <= (r.r as number) * p.ratingPct
      && Math.abs((s.tillPct as number) - (r.tillPct as number)) <= p.tillPts
      && Math.abs((s.y as number) - (r.y as number)) < 0.6
      && miles(r.y as number, r.x as number, s.y as number, s.x as number) <= p.miles)
    if (!m.length) continue
    const subjectPpa = m.reduce((a, s) => a + (s.p as number), 0) / m.length
    ;(out[r.e] ||= []).push({ row: r, subject: m, subjectPpa, diff: (r.p as number) / subjectPpa - 1 })
  }
  return out
}

/* ── formatting ─────────────────────────────────────────────── */
export const DASH = '—'
const isNum = (v: any): v is number => typeof v === 'number' && isFinite(v)
// One rounding for every number here (numberFormat: same as the user pages and PDFs).
/** Counts: "1,234" */
export const n0 = (v: any) => (isNum(v) ? fmtCount(v) : DASH)
/** Ratios that are not land figures (tracts per auction): "2.5" */
export const n1 = (v: any) => (isNum(v) ? (fixed(v, 1) ?? DASH) : DASH)
/** Acres: always 2 decimals, "1,234.57" */
export const ac2 = (v: any) => (isNum(v) ? fmtAcres(v) : DASH)
/** Soil rating: "84.0" */
export const rating1 = (v: any) => (isNum(v) ? fmtRating(v) : DASH)
/** $/acre: whole dollars, "$8,125" */
export const usd0 = (v: any) => (isNum(v) ? fmtRate(v) : DASH)
/** A sale price / sale total: whole dollars, never $K/$M, "$1,234,567" */
export const usdM = (v: any) => (isNum(v) ? fmtMoney(v) : DASH)
/** Share from a 0-1 fraction: "52%" */
export const pct0 = (v: any) => (isNum(v) ? fmtPctFraction(v) : DASH)
/** The number a spreadsheet cell gets for a value shown with formatter `f`:
 *  the SAME rounding the screen prints (owner 12/21: the CSV said 8910.52 and
 *  0.53 where the page said $8,911 and 53%), as a plain number. */
export function csvValue(f: (v: any) => string, v: any): number | null {
  if (!isNum(v)) return null
  if (f === pct0) return roundHalfUp(Number(v) * 100, 0)
  if (f === ac2) return roundHalfUp(v, 2)
  if (f === rating1 && isNoRating(v)) return null   // 0 is no rating (owner 12/24)
  if (f === rating1 || f === n1) return roundHalfUp(v, 1)
  return roundHalfUp(v, 0)   // n0, usd0, usdM: whole numbers / whole dollars
}

/** Signed price difference from a 0-1 fraction: "+4.5%" */
export const signedPct = (v: any) => (isNum(v) ? `${v >= 0 ? '+' : '−'}${fixed(Math.abs(v) * 100, 1)}%` : DASH)
export const fmtDate = (d: string) => (d ? `${MON3[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}` : DASH)

export function toCsv(head: string[], lines: (string | number | null | undefined)[][]): string {
  const esc = (v: any) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [head, ...lines].map(l => l.map(esc).join(',')).join('\n')
}

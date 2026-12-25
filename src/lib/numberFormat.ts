/**
 * THE number formatter (owner 12/21: "No data can differ between page, modal,
 * panel, report, etc.").
 *
 * One rule for every printed number, shared word-for-word with the backend
 * (number_format.py: PDFs, emails, exports, Goat Search) and the phone app
 * (src/utils/numberFormat.js):
 *
 *   take the value to 15 significant digits, then round ONCE, half away from
 *   zero, to the kind's decimals. 3.05 -> 3.1 (1 decimal), 413.45 -> 413.5,
 *   1.005 -> 1.01, -2.5 -> -3 (whole), no "-0".
 *
 * toFixed / toLocaleString / Intl round the binary double (3.05 is
 * 3.0499999…, so (3.05).toFixed(1) is "3.0") and browsers/phones disagree on
 * ties — that is how one farm showed 413.4 ac on an iPhone and 413.5 ac on
 * Android. No Intl here: plain string arithmetic, the same answer
 * on every engine. src/lib/numberFormatSites.test.mts fails when a screen
 * formats a land number any other way.
 *
 * The kinds below must equal number_format_spec.json (the same file, byte for
 * byte, in all three repos); numberFormat.test.mts checks that and runs the
 * spec's golden vectors.
 */

export const NULL_TEXT = '—'

export type Kind = 'acres' | 'money' | 'rate' | 'tax' | 'pct' | 'pct_fraction' | 'rating' | 'count' | 'miles'
export const KINDS: Record<Kind, { decimals: number; group: boolean; prefix: string; suffix: string; scale: number; zero_is_null?: boolean }> = {
  acres: { decimals: 2, group: true, prefix: '', suffix: '', scale: 1 },
  money: { decimals: 0, group: true, prefix: '$', suffix: '', scale: 1 },
  rate: { decimals: 0, group: true, prefix: '$', suffix: '', scale: 1 },
  tax: { decimals: 2, group: true, prefix: '$', suffix: '', scale: 1 },
  pct: { decimals: 0, group: true, prefix: '', suffix: '%', scale: 1 },
  pct_fraction: { decimals: 0, group: true, prefix: '', suffix: '%', scale: 100 },
  rating: { decimals: 1, group: false, prefix: '', suffix: '', scale: 1, zero_is_null: true },
  count: { decimals: 0, group: true, prefix: '', suffix: '', scale: 1 },
  miles: { decimals: 1, group: true, prefix: '', suffix: '', scale: 1 },
}

/** A finite number, or null for null / '' / non-numeric / NaN / Infinity. */
export function toNumber(v: unknown): number | null {
  if (v == null || v === '' || typeof v === 'boolean') return null
  const n = typeof v === 'number' ? v : Number(typeof v === 'string' ? v.trim() : (v as number))
  return Number.isFinite(n) && !(typeof v === 'string' && v.trim() === '') ? n : null
}

function incDigits(s: string): string {
  const a = s.split('')
  let i = a.length - 1
  while (i >= 0) {
    if (a[i] === '9') { a[i] = '0'; i -= 1; } else { a[i] = String(Number(a[i]) + 1); return a.join(''); }
  }
  return '1' + a.join('')
}

/** |n| rounded to `places` decimals as an unsigned digit string with a point. */
function absFixed(n: number, places: number): string {
  const s = Math.abs(n).toExponential(14); // 15 significant digits: "d.dddddddddddddde+x"
  const m = /^(\d)\.(\d+)e([+-]\d+)$/.exec(s) as RegExpExecArray
  const digits = m[1] + m[2]
  const exp = Number(m[3])
  const shift = exp - 14 + places; // value = digits * 10^(exp-14)
  let r: string
  if (shift >= 0) {
    r = digits + '0'.repeat(shift)
  } else {
    const keep = digits.length + shift
    if (keep < 0) r = '0'
    else {
      r = keep === 0 ? '0' : digits.slice(0, keep)
      if (digits[keep] >= '5') r = incDigits(r)
    }
  }
  r = r.replace(/^0+(?=\d)/, '')
  if (places > 0) {
    r = r.padStart(places + 1, '0')
    return r.slice(0, r.length - places) + '.' + r.slice(r.length - places)
  }
  return r
}

function group3(s: string): string {
  const [i, f] = s.split('.')
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return f === undefined ? g : `${g}.${f}`
}

function isZero(s: string): boolean { return !/[1-9]/.test(s); }

/** The value the formatters print, as a number (null when not a number). */
export function roundHalfUp(v: unknown, places = 0): number | null {
  const n = toNumber(v)
  if (n === null) return null
  const s = absFixed(n, places)
  return isZero(s) ? 0 : (n < 0 ? -1 : 1) * Number(s)
}

/** v to exactly `places` decimals, thousands commas when group; null when not a number. */
export function fixed(v: unknown, places = 0, group = true): string | null {
  const n = toNumber(v)
  if (n === null) return null
  const s = absFixed(n, places)
  const body = group ? group3(s) : s
  return n < 0 && !isZero(s) ? `-${body}` : body
}

/** v printed as `kind`; `nullText` (an em dash by default) when v is not a number,
 * or when the kind is zero_is_null (the soil rating, owner 12/24: "a rating of 0
 * is no rating") and v prints as zero. */
export function fmt<N extends string | null = string>(v: unknown, kind: Kind, nullText: N = NULL_TEXT as N): string | N {
  const k = KINDS[kind]
  if (!k) throw new Error(`numberFormat: unknown kind ${kind}`)
  const n = toNumber(v)
  if (n === null) return nullText
  const s = absFixed(n * k.scale, k.decimals)
  if (k.zero_is_null && isZero(s)) return nullText
  const body = k.group ? group3(s) : s
  const neg = n < 0 && !isZero(s)
  return `${neg ? '-' : ''}${k.prefix}${body}${k.suffix}`
}

/** Acres: "1,234.57" */
export const fmtAcres = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'acres', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** A price (sale, split share, list, auction, asking): "$1,234,567" */
export const fmtMoney = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'money', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** $/acre, $/tillable acre, $/soil rating: "$8,125" */
export const fmtRate = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'rate', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** Property tax: "$1,234.56" */
export const fmtTax = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'tax', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** Percent from a 0-100 value: "88%" */
export const fmtPct = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'pct', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** Percent from a 0-1 fraction: 0.875 -> "88%" */
export const fmtPctFraction = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'pct_fraction', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** Soil rating (any state's index): "84.0" — prints the saved rating unchanged.
 * 0 / 0.0 is no rating: a dash, exactly like null (owner 12/24). */
export const fmtRating = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'rating', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** True when a soil rating is no rating: null / not a number, or a value that
 * prints as 0.0 (owner 12/24: a stored 0 is no rating, every surface). */
export const isNoRating = (v: unknown): boolean => {
  const n = toNumber(v)
  return n === null || isZero(absFixed(n, KINDS.rating.decimals))
}
/** Counts (parcels, addresses, tracts): "1,234" */
export const fmtCount = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'count', (nullText === undefined ? NULL_TEXT : nullText) as N)
/** Distances / radius in miles: "12.5" */
export const fmtMiles = <N extends string | null = string>(v: unknown, nullText?: N) => fmt<N>(v, 'miles', (nullText === undefined ? NULL_TEXT : nullText) as N)

/** Acres rounded once the way they print (for sums: add the raw values, then this). */
export const acresValue = (v: unknown): number | null => roundHalfUp(v, KINDS.acres.decimals)

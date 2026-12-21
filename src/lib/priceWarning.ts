/**
 * Warn staff before saving a wildly wrong $/acre (owner to-do 12/9: the
 * Wiens tract went live at $99,500 per acre — an extra digit). A warning,
 * never a block: staff see the message and pick "Fix the price" or
 * "Yes, save it".
 *
 * Mirror of backend price_warning.py — same numbers, same messages; the
 * backend test's CASES table is repeated in priceWarning.test.ts.
 *   10+ acres (or acres unknown): warn above $40,000 or below $500 per acre
 *     (the backend's deed sanity band, measured on prod 11/17).
 *   Under 10 acres (may be a house or lot): warn only above $1,000,000.
 *   Digit slip: 8x or more above, or 1/8 or less of, the tract's previous
 *     saved $/acre (only if that was plausible) or the median $/acre of the
 *     listing's other tracts (10+ acre tracts only).
 *
 * Zero local imports on purpose: runnable with
 * `node --experimental-strip-types src/lib/priceWarning.test.ts`.
 */

// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { fmtRate, fmtCount } from './numberFormat.ts'

export const PRICE_NEEDS_CONFIRM = 'price_needs_confirm'
export const PPA_MIN = 500
export const PPA_MAX = 40000
export const SMALL_TRACT_ACRES = 10
export const SMALL_TRACT_PPA_MAX = 1_000_000
export const SLIP_RATIO = 8

type Num = number | string | null | undefined

function num(v: Num): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

const money = (x: number) => fmtRate(x)

function median(values: number[]): number | null {
  const v = [...values].sort((a, b) => a - b)
  if (!v.length) return null
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}

function slip(ppa: number, ref: number | null, what: string): string | null {
  if (ref === null || ref <= 0) return null
  if (ppa >= ref * SLIP_RATIO) {
    return `That works out to ${money(ppa)} per acre, about ${fmtCount(ppa / ref)} times ${what} (${money(ref)} per acre). Is the price right?`
  }
  if (ppa * SLIP_RATIO <= ref) {
    return `That works out to ${money(ppa)} per acre, less than one-eighth of ${what} (${money(ref)} per acre). Is the price right?`
  }
  return null
}

/** The plain warning for an implausible $/acre, or null.
 *  $/acre = salePrice ÷ acres when both > 0, else the typed pricePerAcre. */
export function priceWarning(p: {
  salePrice?: Num
  acres?: Num
  pricePerAcre?: Num
  previousPpa?: Num
  otherPpas?: Num[]
}): string | null {
  const sale = num(p.salePrice), ac = num(p.acres), typed = num(p.pricePerAcre)
  const ppa = sale !== null && sale > 0 && ac !== null && ac > 0 ? sale / ac : typed
  if (ppa === null || ppa <= 0) return null

  const small = ac !== null && ac > 0 && ac < SMALL_TRACT_ACRES
  if (small) {
    if (ppa > SMALL_TRACT_PPA_MAX) {
      return `That works out to ${money(ppa)} per acre. Even a house or lot rarely sells above ${money(SMALL_TRACT_PPA_MAX)} per acre. Is the price right?`
    }
  } else {
    if (ppa > PPA_MAX) {
      return `That works out to ${money(ppa)} per acre. Farm ground rarely sells above ${money(PPA_MAX)} per acre. Is the price right?`
    }
    if (ppa < PPA_MIN) {
      return `That works out to ${money(ppa)} per acre. Farm ground rarely sells below ${money(PPA_MIN)} per acre. Is the price right?`
    }
  }

  // Fixing the typo itself (99,500 -> 9,950) must not warn: only a previous
  // price that was plausible is a yardstick.
  let prev = num(p.previousPpa)
  if (prev !== null && priceWarning({ acres: ac, pricePerAcre: prev }) !== null) prev = null
  const m = slip(ppa, prev, 'the price saved before')
  if (m) return m
  // A small tract in a combo sale may be the house — never compare it to the
  // farm tracts.
  if (small) return null
  const others = (p.otherPpas || []).map(num).filter((n): n is number => n !== null && n > 0)
  return slip(ppa, median(others), 'the other tracts in this listing')
}

type ListingPrices = { askingPrice?: Num; salePrice?: Num; pricePerAcre?: Num; acres?: Num }

/** Listing-level price fields (Add / Edit Listing screens): the first warning,
 *  prefixed with the field's name, or null. Only a price (or the acres) that
 *  changed from `saved` is checked, so an odd price already on the listing
 *  doesn't nag on every save. A total price needs the listing's acres —
 *  unknown acres means no warning, never a guess. Pass `saved` = {} for a new
 *  listing. */
export function listingPriceWarning(typed: ListingPrices, saved: ListingPrices): string | null {
  const ac = num(typed.acres)
  const savedAc = num(saved.acres)
  const acresChanged = ac !== savedAc
  const changed = (a: Num, b: Num) => acresChanged || num(a) !== num(b)
  const savedPpa = (total: Num) => {
    const t = num(total)
    return t !== null && savedAc !== null && savedAc > 0 ? t / savedAc : null
  }
  if (ac !== null && ac > 0) {
    if (changed(typed.salePrice, saved.salePrice)) {
      const msg = priceWarning({ salePrice: typed.salePrice, acres: ac, previousPpa: savedPpa(saved.salePrice) })
      if (msg) return `Sale price: ${msg}`
    }
    if (changed(typed.askingPrice, saved.askingPrice)) {
      const msg = priceWarning({ salePrice: typed.askingPrice, acres: ac, previousPpa: savedPpa(saved.askingPrice) })
      if (msg) return `Asking price: ${msg}`
    }
  }
  if (changed(typed.pricePerAcre, saved.pricePerAcre)) {
    const msg = priceWarning({ acres: ac, pricePerAcre: typed.pricePerAcre, previousPpa: saved.pricePerAcre })
    if (msg) return `Price per acre: ${msg}`
  }
  return null
}

/** The backend's 422 body when it wants the staff to confirm, else null. */
export function priceConfirmMessage(body: unknown): string | null {
  const d = (body as { detail?: { code?: string; message?: string } } | null)?.detail
  return d && typeof d === 'object' && d.code === PRICE_NEEDS_CONFIRM && d.message ? d.message : null
}

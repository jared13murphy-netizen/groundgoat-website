// The label over an auction tract's dot on the Explore map (owner 12/11),
// worded exactly like the app's (ground-goat-mobile src/utils/auctionDotLabel.js):
//
//   Sullivan Auctioneers
//   Tract 2 · 88.52 ac
//   $14,105/ac · Sold Dec 11, 2026
//
// Nothing is computed here. The caller passes the figures already formatted
// by the same helpers the tract popup and Tract Detail use (formatAcres, the
// tract's one price from resolveTractPrice, the viewer-zone auction date), so
// the dot can never show a number those screens do not. Only local imports
// (with the .ts extension), so it runs under plain node for its test.

// @ts-ignore TS5097: node runs the test on this file directly, so imports carry .ts (same as format.ts)
import { isMissingValue } from './missingValue.ts'

/** Full label from the zoom the parcel owner labels start on the web
 *  (REGRID_OWNER_LABEL_MIN_ZOOM in ExploreMap). Below it (comp report /
 *  Goat Search pins) the short price/acres label stays. */
export const AUCTION_LABEL_FULL_ZOOM = 12

/** Where the label may sit, in order: above the dot, below it, then beside
 *  it. MapLibre takes the first spot that is free. */
export const AUCTION_LABEL_ANCHORS = ['bottom', 'top', 'left', 'right'] as const

export function isAuctionTract(listingType: string | null | undefined): boolean {
  return String(listingType || '').toLowerCase() === 'auction'
}

export interface AuctionDotLabelInput {
  listingType: string | null | undefined
  saleStatus: string | null | undefined
  companyName: string | null | undefined
  tractNumber: number | string | null | undefined
  /** How many tracts the listing has; "Tract n" shows only when > 1. */
  tractCount: number | null | undefined
  /** Already formatted, e.g. "40.4" (formatAcres). */
  acresText: string | null | undefined
  /** The tract's sold price as Tract Detail shows it ("$15,100/ac" or a
   *  lump sum "$95,000"); null when it shows none. */
  soldPriceText: string | null | undefined
  /** Viewer-zone date, e.g. "Dec 11, 2026"; null/'' when unknown. */
  dateText: string | null | undefined
}

/** Multi-line label for an auction tract's dot; '' when it is not one. */
export function auctionDotLabel(i: AuctionDotLabelInput): string {
  if (!isAuctionTract(i.listingType)) return ''
  const lines: string[] = []

  // Owner 12/26: a placeholder company ("Unknown Company", "TBD") is no line.
  const company = String(i.companyName || '').trim()
  if (!isMissingValue(company)) lines.push(company)

  const mid: string[] = []
  const tn = i.tractNumber
  const count = Number(i.tractCount)
  if (tn != null && tn !== '' && Number.isFinite(count) && count > 1) mid.push(`Tract ${tn}`)
  if (i.acresText && i.acresText !== '—') mid.push(`${i.acresText} ac`)
  if (mid.length) lines.push(mid.join(' · '))

  const date = i.dateText && i.dateText !== '—' ? i.dateText : ''
  const status = String(i.saleStatus || '').toLowerCase()
  let last: string
  if (status === 'sold') {
    const sold = date ? `Sold ${date}` : 'Sold'
    last = i.soldPriceText ? `${i.soldPriceText} · ${sold}` : sold
  } else if (status === 'no_sale') {
    last = date ? `No sale · ${date}` : 'No sale'
  } else if (status === 'pending') {
    last = date ? `Pending · ${date}` : 'Pending'
  } else {
    last = date ? `Auction ${date}` : 'Auction'
  }
  lines.push(last)
  return lines.join('\n')
}

/**
 * auctionDotLabel — the auction dot label on the Explore map (owner 12/11),
 * worded like the app's. The figures come from the real formatters the tract
 * popup and Tract Detail use, so this pins the whole text. Run with
 *   node src/lib/auctionDotLabel.test.ts
 */
import assert from 'node:assert/strict'
import { auctionDotLabel, isAuctionTract, AUCTION_LABEL_FULL_ZOOM } from './auctionDotLabel.ts'
import { formatAcres } from './format.ts'
import { formatAuctionDateForViewer } from './auctionTime.ts'
import { resolveTractPrice } from './priceRules.ts'
import { tractPriceMode } from './priceDisplay.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log(`ok - ${name}`) }

const CT = 'America/Chicago'
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US')

// Same path as exploreMapTransform.tractAuctionLabel, with the viewer zone pinned.
function label(t: any, zone = CT): string {
  const price = resolveTractPrice(t, tractPriceMode(t))
  const priceLabel = price.mode === 'total'
    ? (price.totalPrice ? money(price.totalPrice) : null)
    : (price.pricePerAcre ? `${money(price.pricePerAcre)}/ac` : null)
  return auctionDotLabel({
    listingType: t.listing_type,
    saleStatus: t.sale_status,
    companyName: t.company_name,
    tractNumber: t.tract_number,
    tractCount: t.tract_count,
    acresText: t.total_acres ? formatAcres(t.total_acres) : null,
    soldPriceText: price.basis === 'sold' ? priceLabel : null,
    dateText: t.auction_date ? formatAuctionDateForViewer(t.auction_date, t.state, undefined, zone) : null,
  })
}

const sold = {
  listing_type: 'auction', sale_status: 'sold', company_name: 'Sullivan Auctioneers', state: 'IL',
  tract_number: 1, tract_count: 2, total_acres: 40.4, land_type: 'Farm',
  auction_date: '2026-12-11T19:00:00Z', sale_price: 610040,
  price_basis: 'sold', price_scope: 'tract', price_mode: 'per_acre', display_price_per_acre: 15100, display_total_price: 610040,
}

test('sold, multi-tract: company / Tract n · acres / $/ac · Sold date', () => {
  assert.equal(label(sold), 'Sullivan Auctioneers\nTract 1 · 40.40 ac\n$15,100/ac · Sold Dec 11, 2026')
})

test('single-tract listing: no "Tract n"', () => {
  assert.equal(label({ ...sold, tract_count: 1 }), 'Sullivan Auctioneers\n40.40 ac\n$15,100/ac · Sold Dec 11, 2026')
})

test('older payload without tract_count: no "Tract n"', () => {
  const { tract_count, ...t } = sold
  assert.equal(label(t), 'Sullivan Auctioneers\n40.40 ac\n$15,100/ac · Sold Dec 11, 2026')
})

test('upcoming: Auction + date', () => {
  assert.equal(
    label({ listing_type: 'auction', sale_status: 'auction', company_name: 'Kiko Auctioneers', state: 'OH',
      tract_number: 2, tract_count: 2, total_acres: 29.7, land_type: 'Recreational', auction_date: '2026-12-12T16:30:00Z' }),
    'Kiko Auctioneers\nTract 2 · 29.70 ac\nAuction Dec 12, 2026',
  )
})

test('live today: Auction + date', () => {
  assert.equal(
    label({ listing_type: 'auction', sale_status: 'live', company_name: 'Kiko Auctioneers', state: 'OH', total_acres: 28.4, auction_date: '2026-12-12T16:30:00Z' }),
    'Kiko Auctioneers\n28.40 ac\nAuction Dec 12, 2026',
  )
})

test('no sale / pending', () => {
  const base = { listing_type: 'auction', company_name: 'X', state: 'IA', total_acres: 80, auction_date: '2026-12-01T18:00:00Z' }
  assert.equal(label({ ...base, sale_status: 'no_sale' }), 'X\n80.00 ac\nNo sale · Dec 1, 2026')
  assert.equal(label({ ...base, sale_status: 'pending' }), 'X\n80.00 ac\nPending · Dec 1, 2026')
})

test('sold with no sale price on record: "Sold date", no asking price', () => {
  const t = { ...sold, sale_price: null, price_basis: 'asking', display_price_per_acre: 9000, display_total_price: 363600 }
  assert.equal(label(t), 'Sullivan Auctioneers\nTract 1 · 40.40 ac\nSold Dec 11, 2026')
})

test('small / non-ag ground: the lump sum, like Tract Detail', () => {
  const t = { ...sold, total_acres: 4.5, land_type: 'Residential', price_mode: 'total', display_price_per_acre: null, display_total_price: 95000, sale_price: 95000, tract_count: 1 }
  assert.equal(label(t), 'Sullivan Auctioneers\n4.50 ac\n$95,000 · Sold Dec 11, 2026')
})

test('viewer time zone: a late-evening CT auction is the next day in Tokyo', () => {
  const t = { ...sold, auction_date: '2026-12-11T23:30:00-06:00' }
  assert.match(label(t, CT), /Sold Dec 11, 2026$/)
  assert.match(label(t, 'Asia/Tokyo'), /Sold Dec 12, 2026$/)
})

test('a bare date stays that calendar day for every viewer', () => {
  const t = { ...sold, auction_date: '2026-12-11' }
  assert.match(label(t, 'Pacific/Honolulu'), /Sold Dec 11, 2026$/)
})

test('acres keep their stored precision ("80.4900" -> "80.49")', () => {
  assert.match(label({ ...sold, total_acres: '80.4900' }), /\nTract 1 · 80\.49 ac\n/)
})

test('missing company / acres / date: only what is known', () => {
  assert.equal(label({ listing_type: 'auction', sale_status: 'auction' }), 'Auction')
  assert.equal(label({ listing_type: 'auction', sale_status: 'sold' }), 'Sold')
})

test('not an auction: no label (plain pin label stays)', () => {
  assert.equal(label({ ...sold, listing_type: 'listing' }), '')
  assert.equal(isAuctionTract('Auction'), true)
  assert.equal(isAuctionTract(null), false)
})

test('full label from the parcel owner label zoom (web: 12)', () => {
  assert.equal(AUCTION_LABEL_FULL_ZOOM, 12)
})

console.log(`\nauctionDotLabel: ${passed} passed`)

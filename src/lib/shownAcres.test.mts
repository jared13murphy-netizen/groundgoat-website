import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { shownAcres } from './shownAcres.ts'

const is = (listing: Parameters<typeof shownAcres>[0], acres: number, label: string) => {
  const got = shownAcres(listing, 75.25)
  assert.deepEqual([got.acres, got.label], [acres, label], JSON.stringify(listing))
}
for (const status of ['sold', 'no_sale', 'pending', 'SOLD']) {
  is({ status, sold_acres: 4.6 }, 4.6, 'Sold Acres')
  is({ status, sold_acres: '4.6' }, 4.6, 'Sold Acres')
  // Empty, zero, or an older server that does not send it: the total, called what it is.
  is({ status }, 75.25, 'Acres')
  is({ status, sold_acres: null }, 75.25, 'Acres')
  is({ status, sold_acres: 0 }, 75.25, 'Acres')
}
is({ status: 'listed', sold_acres: 4.6 }, 75.25, 'Total Acres')
is({ status: 'live' }, 75.25, 'Total Acres')
// The card, the watchlist card and the page use it, with no rule of their own.
for (const f of ['PortalListPanel', 'PortalWatchlistPanel', 'PortalListingDetail']) {
  const src = readFileSync(new URL(`../components/portal/${f}.tsx`, import.meta.url), 'utf8')
  assert.ok(src.includes('shownAcres('), `${f} uses shownAcres`)
  assert.ok(!/sold_acres \?\?|'Sold Acres'/.test(src), `${f} has no acreage rule of its own`)
}
console.log('ok - shown acres')

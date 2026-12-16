// One more user in an old-plan firm's price-change window (round 8, 12/16):
// "$9.99/mo until <date>, then $30.00/mo" from the server's figures.
// Run: node src/lib/addUserOffer.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFirmBill, readAddUserOffer, addUserOfferText } from './firmTeamBill.ts'
import { readAddUserQuote } from './addUserQuote.ts'
import { billDate } from './billDate.ts'

const fmt = (d: unknown) => billDate(d, 'long')
// backend firm_pricing.next_user_prices for an old-plan firm with `users` users
const OFFERS: Record<string, Record<number, [number, string, number, string]>> = {
  monthly: { 1: [0, '$0.00/mo', 0, '$0.00/mo'], 2: [0, '$0.00/mo', 40, '$40.00/mo'], 3: [9.99, '$9.99/mo', 30, '$30.00/mo'], 7: [9.99, '$9.99/mo', 30, '$30.00/mo'] },
  annual: { 1: [0, '$0.00/yr', 0, '$0.00/yr'], 2: [0, '$0.00/yr', 480, '$480.00/yr'], 3: [119.88, '$119.88/yr', 360, '$360.00/yr'], 7: [119.88, '$119.88/yr', 360, '$360.00/yr'] },
}
const pc = (cycle: string, users: number) => {
  const [now, nowL, after, afterL] = OFFERS[cycle][users]
  return { on: '2027-01-10', add_user_price_now: now, add_user_price_now_label: nowL, add_user_price_after: after, add_user_price_after_label: afterL }
}
const WANT: Record<string, Record<number, string>> = {
  monthly: { 1: 'No extra charge', 2: 'No extra charge until January 10, 2027, then $40.00/mo', 3: '$9.99/mo until January 10, 2027, then $30.00/mo', 7: '$9.99/mo until January 10, 2027, then $30.00/mo' },
  annual: { 1: 'No extra charge', 2: 'No extra charge until January 10, 2027, then $480.00/yr', 3: '$119.88/yr until January 10, 2027, then $360.00/yr', 7: '$119.88/yr until January 10, 2027, then $360.00/yr' },
}
for (const cycle of ['monthly', 'annual']) {
  for (const users of [1, 2, 3, 7]) {
    // Team API pricing.price_change
    const bill = readFirmBill({ per_user: false, cycle, users, paid_seats: 3, legacy_pricing: true, lines: [], total: 2400,
      price_change: { ...pc(cycle, users), today_total: 2400, new_total: 1440, new_lines: [] } })!
    assert.equal(addUserOfferText(bill.addUserOffer, fmt), WANT[cycle][users], `${cycle} ${users} users (Team)`)
    // GET /api/firms/add-user-quote price_change: the same sentence
    const q = readAddUserQuote({ free_seat: users < 3, charge_now: 0, cycle, price_change: pc(cycle, users) })!
    assert.equal(addUserOfferText(readAddUserOffer(q.priceChange), fmt), WANT[cycle][users], `${cycle} ${users} users (quote)`)
  }
}
// same price now and after: one price, no "until"
assert.equal(addUserOfferText(readAddUserOffer({ on: '2027-01-10', add_user_price_now: 30, add_user_price_now_label: '$30.00/mo', add_user_price_after: 30, add_user_price_after_label: '$30.00/mo' }), fmt), '$30.00/mo')
// paid now, free after
assert.equal(addUserOfferText(readAddUserOffer({ on: '2027-01-10', add_user_price_now: 9.99, add_user_price_now_label: '$9.99/mo', add_user_price_after: 0, add_user_price_after_label: '$0.00/mo' }), fmt), '$9.99/mo until January 10, 2027, then no extra charge')
// outside the window / older server: nothing
assert.equal(readFirmBill({ per_user: false, cycle: 'annual', users: 3, paid_seats: 3, lines: [], total: 2400, price_change: null })!.addUserOffer, null)
assert.equal(readAddUserQuote({ charge_now: 0, cycle: 'monthly', price_change: null })!.priceChange, null)
assert.equal(addUserOfferText(null, fmt), null)

const page = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('+ Add users ({addOfferText || `${seatPriceLabel} each`})'))
assert.ok(page.includes('Each additional user is {addOfferText || seatPriceLabel}'))
assert.ok(page.includes('One more user: <span className="text-white font-semibold">{quoteOfferText}</span>'))
assert.ok(page.includes('const quoteWanted = showInviteModal && (usesInviteAndPay(bill) || !!bill?.addUserOffer)'))
console.log('PASS add-user offer in the price-change window')

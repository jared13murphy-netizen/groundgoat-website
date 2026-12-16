// Sixth-review backend fields (be-nw-all b225066), against the real shapes.
// Run: node src/lib/quoteChanged.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readQuoteChanged, quoteIsStale, quoteTsField, QUOTE_REFRESH_MS } from './quoteChanged.ts'
import { readAddUserQuote, quoteText } from './addUserQuote.ts'
import { readFirmBill, nextBillText, readSeatNotices, removedMessage } from './firmTeamBill.ts'
import { rowPrice } from './billedPrice.ts'
import { billDate } from './billDate.ts'

// (2) POST /api/firms/invite 409 (firm_routes._quote_changed_response).
const MSG = 'The price for adding a user has changed since it was shown (the quote expired or your plan changed). Nothing was charged. Please check the new price and confirm again.'
const fresh = { quote_ts: 1797401800, free_seat: false, charge_now: 290.12, per_user_price: 360,
  per_user_price_after_discount: 288, discount: '20% off', cycle: 'annual' }
const c = readQuoteChanged(409, { code: 'quote_changed', detail: MSG, quote: fresh })!
assert.equal(c.detail, MSG)
const fq = readAddUserQuote(c.fresh)!
assert.equal(quoteText(fq, {}).headline, 'Charged today: $290.12', 'the fresh figure from the body')
assert.equal(readQuoteChanged(409, { code: 'quote_changed', detail: MSG, quote: null })!.fresh, null, 'no fresh quote: page asks again')
assert.equal(readQuoteChanged(409, { detail: 'Users could not be added here' }), null, 'other 409s are errors')
assert.equal(readQuoteChanged(409, { detail: 'split' }), null, 'upgrade mixed_plan 409 is an error')
assert.equal(readQuoteChanged(400, { code: 'quote_changed' }), null)
assert.equal(readQuoteChanged(409, null), null)
assert.ok(readQuoteChanged(409, { code: 'quote_changed' })!.detail.includes('Nothing was charged'))

// (1) GET /api/subscriptions/upgrade-preview -> quote_ts sent with upgrade-plan.
const preview = { target_type: 'premium_state', states: 1, charged_today: 31.42, premium_until_renewal: 40.0,
  credit_for_unused: 8.58, renews_on: 'March 1, 2027', renews_on_iso: '2027-03-01', annual_total: 384,
  billing_cycle: 'annual', renewal_total: 384, list_renewal_total: 480, quote_ts: 1797400000 }
assert.deepEqual(quoteTsField(preview), { quote_ts: 1797400000 })
assert.deepEqual(quoteTsField({ ...preview, quote_ts: null }), {})
assert.deepEqual(quoteTsField(null), {})
assert.equal(quoteIsStale(0, QUOTE_REFRESH_MS - 1), false)
assert.equal(quoteIsStale(0, QUOTE_REFRESH_MS + 1), true)
const subPage = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
assert.ok(subPage.includes("JSON.stringify({ target_type: 'premium_state', ...quoteTsField(upgradePreview) })"))
assert.ok(subPage.includes('readQuoteChanged(response.status, data)'))
assert.ok(subPage.includes('quoteIsStale(upgradePreviewAt, Date.now())'), 'old preview re-asked before confirm')
assert.ok(subPage.includes('previewNum(upgradePreview?.list_renewal_total)'), 'list price labelled beside the renewal total')

// (3) GET /api/firms/team seat_payment_notices + pricing reduced_bill_*.
const notices = readSeatNotices([
  { id: 'in_123', removed: ['Pat Lee'], amount: '$30.00', at: '2026-12-16T15:00:00+00:00',
    message: 'The $30.00 payment for adding Pat Lee did not go through, so Pat Lee was taken off your team. Nothing else changed.' },
  { id: null, message: 'x' }, 'junk',
])
assert.equal(notices.length, 1)
assert.equal(notices[0].id, 'in_123')
assert.deepEqual(readSeatNotices(undefined), [], 'older server: no notices')
const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(team.includes('/api/firms/seat-payment-notices/${encodeURIComponent(id)}/dismiss') && team.includes("{ method: 'POST' }"))
assert.ok(team.includes('setSeatNotices(readSeatNotices(data?.seat_payment_notices))'))
assert.ok(/bg-gg-gray-700[^"]*text-white font-semibold[^"]*"\s*>\s*Dismiss/.test(team), 'solid Dismiss button')

const base = { per_user: true, cycle: 'monthly', users: 4, paid_seats: 4, lines: [], total: 150,
  next_bill_date: '2027-01-10', next_bill_amount: 150, legacy_pricing: false }
assert.equal(nextBillText(readFirmBill({ ...base, reduced_bill_date: '2027-02-10', reduced_bill_amount: 120 }), billDate),
  'Next bill $150.00 on January 10, 2027; $120.00 from February 10, 2027')
assert.equal(nextBillText(readFirmBill({ ...base, reduced_bill_date: null, reduced_bill_amount: null }), billDate),
  'Next bill $150.00 on January 10, 2027')
assert.equal(nextBillText(readFirmBill({ ...base, next_bill_amount: null }), billDate), 'Next bill on January 10, 2027')
assert.equal(nextBillText(readFirmBill({ ...base, next_bill_date: null }), billDate), null)
assert.ok(team.includes('nextBillText(billView, billDate)'))
// DELETE next_bill {amount, date, lower_amount, lower_from}
assert.equal(removedMessage(null, billDate, { amount: 150, date: '2027-01-10', lower_amount: 120, lower_from: '2027-02-10' }),
  'Team member removed successfully. Your next bill: $150.00 on January 10, 2027; $120.00 from February 10, 2027.')
assert.equal(removedMessage(null, billDate, { amount: 120, date: '2027-01-10', lower_amount: null, lower_from: null }),
  'Team member removed successfully. Your next bill: $120.00 on January 10, 2027.')

// (4) GET /api/admin/users subscriptions: monthly_price (list) + billed_price.
assert.deepEqual(rowPrice({ monthly_price: 480, billed_price: 384, billing_cycle: 'annual' }), { pays: 384, list: 480 })
assert.deepEqual(rowPrice({ monthly_price: 480, billed_price: null }), { pays: 480, list: null })
const users = readFileSync(new URL('../app/admin/users/page.tsx', import.meta.url), 'utf8')
assert.ok(users.includes('rowPrice(sub).pays') && users.includes('list ${formatCurrency(rowPrice(sub).list as number)}'))
console.log('PASS quote changed + seat notices + reduced bill + admin billed price')

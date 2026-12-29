// Round two 12/16 backend fields (be-nw-all bbf6344), against the real shapes.
// Run: node src/lib/addUserQuote.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  readAddUserQuote, quoteText, quoteUserPrice, quoteIsStale, quoteInviteField, quoteFromRejection, QUOTE_REFRESH_MS,
} from './addUserQuote.ts'
import { rowPrice, rowsTotals } from './billedPrice.ts'
import { firmPaymentProblem, firmPaymentProblemFromMe } from './firmPayment.ts'

// 1. GET /api/firms/add-user-quote (firm_pricing.add_user_quote_blocking).
const paid = readAddUserQuote({ quote_ts: 1797400000, free_seat: false, charge_now: 287.98, per_user_price: 360,
  per_user_price_after_discount: 288, discount: '20% off', cycle: 'annual' })!
assert.equal(paid.quoteTs, 1797400000)
const t = quoteText(paid, { nextBillDate: 'March 1, 2027' })
assert.equal(t.headline, 'Charged today: $287.98', "the quote's own charge, not a page figure")
assert.equal(t.pays, true)
assert.ok(t.detail.includes('$288.00/yr after your 20% off discount ($360.00/yr list price)'))
assert.ok(t.detail.includes('until March 1, 2027'))
// no discount
const plain = readAddUserQuote({ quote_ts: 1797400000, free_seat: false, charge_now: 12.5, per_user_price: 30,
  per_user_price_after_discount: 30, discount: null, cycle: 'monthly' })!
assert.equal(quoteUserPrice(plain), '$30.00/mo')
// free seat
const free = readAddUserQuote({ quote_ts: 1797400000, free_seat: true, charge_now: 0, per_user_price: 30,
  per_user_price_after_discount: 30, discount: null, cycle: 'monthly' })!
assert.equal(quoteText(free, {}).headline, '$0.00 more')
// trial: nothing today
const trial = readAddUserQuote({ ...{ quote_ts: 1, free_seat: false, charge_now: 0, per_user_price: 40,
  per_user_price_after_discount: 40, discount: null, cycle: 'monthly' } })!
const ct = quoteText(trial, { trialRunning: true, trialCancelled: true, cancelledTrialEnd: 'January 5, 2027' })
assert.equal(ct.detail, 'Your plan is cancelled and ends on January 5, 2027. New users have access until then and nothing is charged.')
assert.ok(ct.canAdd && !ct.pays)
const tt = quoteText(trial, { nextBillDate: 'January 5, 2027', trialRunning: true })
assert.equal(tt.headline, 'Nothing is charged today')
assert.ok(tt.detail.includes('Your 30 days free run until January 5, 2027.'))
// no Stripe subscription (comped firm): quote_ts null, nothing sent back
const comped = readAddUserQuote({ quote_ts: null, free_seat: false, charge_now: 0.0, per_user_price: null,
  per_user_price_after_discount: null, discount: null, cycle: 'annual' })!
assert.deepEqual(quoteInviteField(comped), {})
assert.equal(quoteText(comped, {}).detail, 'This adds one user.', 'no price made up')
// subscription not live: charge_now null -> cannot add
assert.equal(quoteText(readAddUserQuote({ quote_ts: 5, free_seat: false, charge_now: null, per_user_price: 40,
  per_user_price_after_discount: 40, discount: null, cycle: 'monthly' })!, {}).canAdd, false)
// discount but no net figure: no list price passed off as the price
assert.equal(quoteUserPrice({ ...paid, perUserPriceAfterDiscount: null }), null)
// junk
for (const bad of [null, 'x', [], {}, { detail: 'The price could not be read just now. Please try again.' }])
  assert.equal(readAddUserQuote(bad), null)

// The invite sends quote_ts exactly as FirmInvite reads it.
assert.deepEqual(quoteInviteField(paid), { quote_ts: 1797400000 })
// Re-quote before the server's 30-minute window ends; a backwards clock re-quotes too.
assert.equal(quoteIsStale(0, QUOTE_REFRESH_MS - 1), false)
assert.equal(quoteIsStale(0, QUOTE_REFRESH_MS), true)
assert.equal(quoteIsStale(1000, 0), true)
assert.equal(quoteFromRejection({ code: 'quote_changed', detail: 'x', quote: null }), null)
assert.equal(quoteFromRejection({ code: 'quote_changed', detail: 'x', quote: { quote_ts: 9, free_seat: false, charge_now: 1.5, cycle: 'monthly' } })!.chargeNow, 1.5)

const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(team.includes('`${API_URL}/api/firms/add-user-quote`'))
assert.ok(team.includes('...(inviteAndPay ? quoteInviteField(q) : {}),'))
assert.ok(team.includes('quoteIsStale(quote.at, Date.now())') && team.includes('readQuoteChanged(response.status, data)'))
assert.ok(!/add_user_charge_now|add_user_free_seat|addUserChargeNow|addUserFreeSeat|inviteChargeText/.test(team), 'page-load preview fields unused')
assert.ok(team.includes('const quoteWanted = showInviteModal && (usesInviteAndPay(bill) || !!bill?.addUserOffer)'), 'quoted when the dialog opens')
// hooks stay above the page's early returns
assert.ok(team.indexOf('const quoteWanted') < team.indexOf("if (user?.account_type !== 'firm_admin') {"))

// 2. billed_price (SubscriptionResponse / SubscribedAreaResponse / admin user details).
assert.deepEqual(rowPrice({ monthly_price: 480, list_price: 480, billed_price: 384 }), { pays: 384, list: 480 })
assert.deepEqual(rowPrice({ monthly_price: 480, list_price: 480, billed_price: 480 }), { pays: 480, list: null })
assert.deepEqual(rowPrice({ monthly_price: 480 }), { pays: 480, list: null }, 'older server: today\'s field')
assert.deepEqual(rowPrice({ monthly_price: '480.00', billed_price: '384.00' }), { pays: 384, list: 480 }, 'DecimalOut strings')
assert.deepEqual(rowPrice({ price: 384, list_price: 480 }, 'price'), { pays: 384, list: 480 }, 'admin details: price is billed')
assert.deepEqual(rowPrice(null), { pays: null, list: null })
assert.deepEqual(rowsTotals([{ monthly_price: 480, billed_price: 384 }, { monthly_price: 120 }]), { pays: 504, list: 600 })
const sub = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
assert.ok(sub.includes('rowPrice(sub)') && sub.includes('list price ${p.list.toFixed(2)}'))
assert.ok(!sub.includes('total + (sub.monthly_price || 0)'))
const det = readFileSync(new URL('../components/admin/UserDetailInfo.tsx', import.meta.url), 'utf8')
assert.ok(det.includes("rowPrice(s, 'price')"))

// 3. Payment banner fields: /me firm_billing_status + firm_payment_failed; Team subscription_status + payment_failed.
assert.equal(firmPaymentProblemFromMe({ firm_billing_status: 'unpaid', firm_payment_failed: true }), true)
assert.equal(firmPaymentProblemFromMe({ firm_billing_status: 'active', firm_payment_failed: false }), false)
assert.equal(firmPaymentProblem('trialing', false), false)
console.log('PASS add-user quote + billed price + removal next bill')

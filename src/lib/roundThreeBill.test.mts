// Round three display (backend be-nw-all 5cf640f), against the real shapes.
// Run: node src/lib/roundThreeBill.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFirmBill, billAddsUp, billSummaryRows, nextBillText, readBillBlock } from './firmTeamBill.ts'
import { readAddUserQuote, quoteText, quoteUserPrice } from './addUserQuote.ts'
import { billDate } from './billDate.ts'

// (1) add-user quote: firm_pricing.add_user_quote_blocking
const percent = readAddUserQuote({ quote_ts: 1797400000, free_seat: false, charge_now: 12.5, per_user_price: 30,
  per_user_price_after_discount: 24, discount: '20% off', discount_kind: 'percent', bill_discount: null, cycle: 'monthly' })!
assert.equal(quoteUserPrice(percent), '$24.00/mo after your 20% off discount ($30.00/mo list price)')
const amount = readAddUserQuote({ quote_ts: 1797400000, free_seat: false, charge_now: 15, per_user_price: 30,
  per_user_price_after_discount: 30, discount: '$50.00 off', discount_kind: 'amount', bill_discount: '$50.00 off each bill', cycle: 'monthly' })!
assert.equal(quoteUserPrice(amount), '$30.00/mo ($50.00 off each bill)', 'amount-off: list price + the per-bill coupon')
assert.ok(!quoteText(amount, {}).detail.includes('$-') && !quoteText(amount, {}).detail.includes('$-20'))
assert.equal(quoteText(amount, {}).headline, 'Charged today: $15.00', "the server's charge only")
// older server: no discount_kind -> as before
const older = readAddUserQuote({ quote_ts: 1, free_seat: false, charge_now: 1, per_user_price: 30,
  per_user_price_after_discount: 24, discount: '20% off', cycle: 'monthly' })!
assert.equal(older.discountKind, null)
assert.equal(quoteUserPrice(older), '$24.00/mo after your 20% off discount ($30.00/mo list price)')

// (2) Team pricing block: firm_pricing.bill_figures
const pricing = {
  per_user: true, cycle: 'annual', users: 4, paid_seats: 5,
  lines: [
    { label: 'Users 1–3', quantity: 3, unit_price: 480, amount: 1440 },
    { label: 'Additional users', quantity: 1, unit_price: 360, amount: 360 },
  ],
  subtotal: 1800, discount: { label: '10% off', amount: 180 }, total: 1620,
  next_bill_date: '2027-03-01', next_bill_amount: 1595.5, balance_adjustment: -24.5,
  legacy_pricing: false, new_price_from: null, new_price_total: null, billed: true,
  reduced_bill_date: '2028-03-01', reduced_bill_amount: 1296,
  reduced_bill: { date: '2028-03-01', lines: [{ label: 'Users 1–3', quantity: 3, unit_price: 480, amount: 1440 }],
    subtotal: 1440, discount: { label: '10% off', amount: 144 }, total: 1296 },
  add_user_free_seat: null, add_user_charge_now: null,
}
const bill = readFirmBill(pricing)!
assert.equal(billAddsUp(bill), true)
const rows = billSummaryRows(bill)
assert.deepEqual(rows.map(r => [r.kind, r.amount]), [
  ['subtotal', '$1,800.00'], ['discount', '−$180.00'], ['total', '$1,620.00'], ['adjustment', '−$24.50'], ['next', '$1,595.50'],
], 'total + adjustment = the next bill shown')
assert.equal(Math.round((bill.total! + bill.balanceAdjustment!) * 100), Math.round(bill.nextBillAmount! * 100))
assert.equal(bill.reducedBill!.total, 1296)
assert.equal(billAddsUp(bill.reducedBill!), true)
assert.deepEqual(billSummaryRows(bill.reducedBill!).map(r => r.amount), ['$1,440.00', '−$144.00', '$1,296.00'])
assert.equal(nextBillText(bill, billDate), 'Next bill $1,595.50 on March 1, 2027', 'later bill shown as its own block')
// no adjustment: no extra rows
assert.deepEqual(billSummaryRows(readFirmBill({ ...pricing, balance_adjustment: null })!).map(r => r.kind), ['subtotal', 'discount', 'total'])
assert.deepEqual(billSummaryRows(readFirmBill({ ...pricing, balance_adjustment: 0 })!).map(r => r.kind), ['subtotal', 'discount', 'total'])
// lines that do not add up are never shown
assert.equal(billAddsUp(readFirmBill({ ...pricing, total: 1700 })!), false)
assert.equal(billAddsUp(readFirmBill({ ...pricing, subtotal: 2160 })!), false, 'stale lines under a lower total')
assert.equal(billAddsUp(readFirmBill({ ...pricing, lines: [{ label: 'x', quantity: 5, unit_price: 480, amount: 1800 }], subtotal: 1800 })!), false)
assert.equal(billAddsUp(readFirmBill({ ...pricing, lines: [] })!), false)
// older server: no reduced_bill / balance_adjustment
const old = { ...pricing } as Record<string, unknown>
delete old.reduced_bill; delete old.balance_adjustment
const oldBill = readFirmBill(old)!
assert.equal(oldBill.reducedBill, null)
assert.equal(oldBill.balanceAdjustment, null)
assert.equal(nextBillText(oldBill, billDate), 'Next bill $1,595.50 on March 1, 2027; $1,296.00 from March 1, 2028')
assert.equal(readBillBlock({ date: '2028-03-01', lines: [], total: null }), null)

const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(team.includes('{billAddsUp(billView) && billView.lines.map((line) => ('))
assert.ok(team.includes('{billAddsUp(billView.reducedBill) && billView.reducedBill.lines.map((line) => ('))
assert.ok(team.includes("From {billDate(billView.reducedBill.date) || 'a later renewal'}:"))

// (3) Upgrade: the renewal shown is the server's billed figure, never a list-price fallback.
const sub = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
assert.ok(sub.includes('const premiumAfterTotal = previewNum(upgradePreview?.renewal_total) ?? previewNum(upgradePreview?.annual_total)\n'))
assert.ok(!/premiumAfterTotal = [^\n]*planTotal/.test(sub), 'no list-price fallback for the renewal amount')
assert.ok(sub.includes('(list price ${formatPrice(upgradeListTotal, { cents: true })}/{unit})'), 'list price only beside it, labelled')
assert.ok(sub.includes("setSuccessMessage(data.message || 'Successfully upgraded to Premium.')"), "success: the server's billed message")
console.log('PASS round three bill display')

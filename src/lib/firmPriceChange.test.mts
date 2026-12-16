// Team page: an old-plan firm's coming price change (round 7, 12/16). Today's
// bill stays the server's lines/total; price_change is its own dated block.
// Run: node src/lib/firmPriceChange.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFirmBill, billAddsUp, billLineText, billSummaryRows, nextBillText } from './firmTeamBill.ts'
import { billDate } from './billDate.ts'
import { money } from './planSwitch.ts'

const oldPlan = {
  per_user: false, cycle: 'annual', users: 3, paid_seats: 3, legacy_pricing: true,
  lines: [{ label: 'Base plan (up to 3 users)', quantity: 1, unit_price: 2400, amount: 2400 }],
  subtotal: 2400, discount: null, total: 2400,
  next_bill_date: '2027-01-10', new_price_from: '2027-01-10',
}

// 1. null: nothing extra
const none = readFirmBill({ ...oldPlan, price_change: null, next_bill_amount: 2400 })!
assert.equal(none.priceChange, null)
assert.equal(nextBillText(none, billDate), 'Next bill $2,400.00 on January 10, 2027')

// 2. 3 users moving to per-user annual: today $2,400.00, from Jan 10 $1,440.00
const three = readFirmBill({
  ...oldPlan, next_bill_amount: 1440, new_price_total: 1440,
  price_change: { on: '2027-01-10', today_total: 2400, new_total: 1440,
    new_lines: [{ label: 'Users 1–3', quantity: 3, unit_price: 480, amount: 1440 }], new_subtotal: 1440, new_discount: null },
})!
assert.deepEqual(billSummaryRows(three).map((r) => r.amount), ['$2,400.00'], 'today stays the old plan')
const pc = three.priceChange!
assert.equal(`From ${billDate(pc.date)}: ${money(pc.total, { cents: true })}/yr`, 'From January 10, 2027: $1,440.00/yr')
assert.ok(billAddsUp(pc))
assert.deepEqual(pc.lines.map((l) => billLineText(l, 'yr')), ['Users 1–3: 3 × $480.00/yr'])
assert.equal(pc.todayTotal, 2400)
assert.equal(nextBillText(three, billDate), 'Next bill $1,440.00 on January 10, 2027')

// 3. 1 user, 2-user minimum, monthly, with a coupon on the new bill
const one = readFirmBill({
  ...oldPlan, cycle: 'monthly', users: 1, next_bill_amount: 72,
  lines: [{ label: 'Base plan (up to 3 users)', quantity: 1, unit_price: 200, amount: 200 }], subtotal: 200, total: 200,
  price_change: { on: '2027-01-10', today_total: 200, new_total: 72,
    new_lines: [{ label: '2-user minimum', quantity: 2, unit_price: 40, amount: 80 }], new_subtotal: 80,
    new_discount: { label: '10% off', amount: 8 } },
})!
const pc1 = one.priceChange!
assert.ok(billAddsUp(pc1))
assert.deepEqual(pc1.lines.map((l) => billLineText(l, 'mo')), ['2-user minimum: 2 × $40.00/mo'])
assert.deepEqual(billSummaryRows(pc1).map((r) => `${r.label} ${r.amount}`), ['Subtotal $80.00', '10% off −$8.00', 'Total $72.00'])
assert.equal(`From ${billDate(pc1.date)}: ${money(pc1.total, { cents: true })}/mo`, 'From January 10, 2027: $72.00/mo')
assert.equal(nextBillText(one, billDate), 'Next bill $72.00 on January 10, 2027')
// an older server without new_subtotal still shows lines that add up
assert.ok(readFirmBill({ ...oldPlan, price_change: { on: '2027-01-10', new_total: 1440, new_lines: [{ label: 'Users 1–3', quantity: 3, unit_price: 480, amount: 1440 }] } })!.priceChange)

const page = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes("From {billDate(billView.priceChange.date) || 'your next renewal'}: {money(billView.priceChange.total, { cents: true })}/{cycleShort(billView.cycle)}"))
assert.ok(page.indexOf('data-testid="price-change"') < page.indexOf('{nextBillText(billView, billDate) && ('), 'new price block, then the next bill')
assert.ok(page.includes('{!billView.priceChange && billView.legacyPricing'), 'old one-line notice only without price_change')
console.log('PASS firm price change')

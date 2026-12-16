// Owner 12/16: firms are billed per user with a 2-user minimum. 1-5 users
// -> $80, $80, $120, $150, $180 a month. Team page reads the API as is;
// sign-up prices the users entered with the same rule.
// Run: node src/lib/firmMinimum.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFirmBill, billAddsUp, billLineText, billSummaryRows, teamCountText } from './firmTeamBill.ts'
import { readAddUserQuote, quoteText } from './addUserQuote.ts'
import { parsePricing, firmLines, firmTotal, firmPriceDisplay, firmRates, type FirmPerUser } from './planSwitch.ts'

// The Team API payload for a firm with n users (server-built lines).
function teamPayload(n: number) {
  const billed = Math.max(n, 2)
  const first = Math.min(billed, 3), rest = Math.max(0, billed - 3)
  const lines = [{ label: n < 2 ? '2-user minimum' : `Users 1–${first}`, quantity: first, unit_price: 40, amount: first * 40 }]
  if (rest) lines.push({ label: 'Additional users', quantity: rest, unit_price: 30, amount: rest * 30 })
  const total = lines.reduce((s, l) => s + l.amount, 0)
  return { per_user: true, cycle: 'monthly', users: n, paid_seats: billed, billed_users: billed, minimum_applied: n < 2, lines, subtotal: total, total, next_bill_date: '2027-01-16', next_bill_amount: total }
}
const want: Record<number, string> = { 1: '$80.00', 2: '$80.00', 3: '$120.00', 4: '$150.00', 5: '$180.00' }
for (const n of [1, 2, 3, 4, 5]) {
  const bill = readFirmBill(teamPayload(n))!
  assert.ok(billAddsUp(bill), `${n} users: lines shown`)
  assert.deepEqual(billSummaryRows(bill).map((r) => r.amount), [want[n]], `${n} users: total ${want[n]}/mo`)
}
const one = readFirmBill(teamPayload(1))!
assert.equal(teamCountText(one), '1 user · 2-user minimum')
assert.deepEqual(one.lines.map((l) => billLineText(l, 'mo')), ['2-user minimum: 2 × $40.00/mo'])
assert.equal(teamCountText(readFirmBill(teamPayload(3))!), '3 users')
// A firm made before the change: server still sends paid_seats 5 for 2 users.
assert.equal(teamCountText(readFirmBill({ ...teamPayload(2), paid_seats: 5 })!), '2 users')
assert.equal(teamCountText(readFirmBill({ ...teamPayload(1), paid_seats: 5 })!), '1 user · 2-user minimum')
// The old plan keeps its paid count.
assert.equal(teamCountText(readFirmBill({ per_user: false, cycle: 'annual', users: 2, paid_seats: 5, lines: [], total: 2400 })!), '2 users · 5 paid')

// Adding the 2nd user to a 1-user firm: $0.00 more (server free_seat or minimum_applied).
for (const q of [{ free_seat: true, charge_now: 0, cycle: 'monthly' }, { minimum_applied: true, charge_now: 0, per_user_price: 40, cycle: 'monthly' }]) {
  const t = quoteText(readAddUserQuote(q)!, {})
  assert.equal(t.headline, '$0.00 more')
  assert.ok(t.canAdd && !t.pays && t.detail.includes('bill stays the same'))
}

// Sign-up: same rule from GET /api/pricing (min_users; 2 when not sent).
const priced = parsePricing({ firm: { per_user_pricing: true, first_users: 3, min_users: 2, monthly: { first_user_price: 40, additional_user_price: 30 }, annual: { first_user_price: 480, additional_user_price: 360 } } })!
const firm = priced.firm as FirmPerUser
assert.deepEqual([1, 2, 3, 4, 5].map((n) => firmTotal(n, 'monthly', firm)), [80, 80, 120, 150, 180])
assert.deepEqual([1, 2, 3, 4, 5].map((n) => firmTotal(n, 'annual', firm)), [960, 960, 1440, 1800, 2160])
assert.deepEqual(firmLines(1, 'monthly', firm), [{ label: '2-user minimum', quantity: 2, unitPrice: 40, amount: 80 }])
const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(signup.includes('Firm plans are billed for at least {firmPricing.minUsers} users: {l.quantity} × {money(l.unitPrice, { cents: true })}/{cycleUnit(billingCycle)} = {money(l.amount, { cents: true })}/{cycleUnit(billingCycle)}.'))
assert.ok(!signup.includes("Users you&apos;ll add later"), 'no extra-users stepper')

// Marketing copy, whole dollars: "$40/month per user · 2-user minimum · $30/mo for each user after the first 3 · no limit"
assert.equal(firmRates(firm, 'monthly'), '$40/month per user · 2-user minimum · $30/mo for each user after the first 3 · no limit')
const card = firmPriceDisplay(firm, 'monthly')
assert.equal(`${card.amount}/${card.unit.replace(' per user', '')} per user · ${card.note}`, '$40/month per user · 2-user minimum · $30/mo for each user after the first 3 · no limit')
assert.ok(signup.includes('{firmPricing.minUsers}-user minimum &middot; {money(firmPricing[billingCycle].additional)}/{cycleUnit(billingCycle)} for each user after the first {firmPricing.firstUsers} &middot; no limit'))
assert.ok(readFileSync(new URL('../app/terms/page.tsx', import.meta.url), 'utf8').includes('(billed for at least {firm.minUsers} users)'))
console.log('PASS firm 2-user minimum')

// Team page reading of GET /api/firms/team `pricing` (backend
// firm_pricing.pricing_shell / team_pricing_blocking; always sent, switch
// OFF too). Run: node src/lib/firmTeamBill.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  readFirmBill, showsBill, billSummaryRows, usesInviteAndPay, inviteChargeText, removalLowersBill, removalNote, removedMessage, moneyOrDash,
} from './firmTeamBill.ts'
import { money } from './planSwitch.ts'
import { billDate } from './billDate.ts'

// Exactly what pricing_shell sends (no Stripe sub, or Stripe unreachable).
const shell = (o: Record<string, unknown> = {}) => ({
  per_user: false, cycle: 'annual', users: 3, paid_seats: 3, lines: [], total: null,
  next_bill_date: null, next_bill_amount: null, legacy_pricing: true, new_price_from: null,
  new_price_total: null, billed: true, add_user_free_seat: false, add_user_charge_now: null, ...o,
})
const seat = { seatPrice: 360, seatPriceLabel: '$360/yr', trialEnd: null, formatDate: billDate }

// 1. Null pricing block: never throws, no bill view, today's card.
for (const raw of [null, undefined, 'x', [], shell(), shell({ lines: null, users: null, cycle: null })]) {
  const bill = readFirmBill(raw)
  assert.equal(showsBill(bill), false, `no bill view for ${JSON.stringify(raw)}`)
  assert.doesNotThrow(() => inviteChargeText(bill, seat))
  assert.doesNotThrow(() => removalNote(bill, billDate))
}
assert.equal(money(null), '—', 'money() is null-safe')
assert.equal(money(undefined), '—')
assert.equal(money(NaN), '—')
assert.equal(moneyOrDash(null), '—')
const partial = readFirmBill(shell({ total: 2400, lines: [{ label: 'Base', quantity: null, unit_price: null, amount: 2400 }, { label: 'x', amount: null }] }))!
assert.equal(showsBill(partial), true)
assert.deepEqual(partial.lines, [{ label: 'Base', quantity: 1, unitPrice: 2400, amount: 2400 }], 'bad lines dropped, nulls filled')
assert.equal(partial.nextBillAmount, null)

// 2. Legacy firm full (3 of 3, switch OFF): today's seats flow, no promise.
const legacyFull = readFirmBill(shell({ total: 2400, lines: [{ label: 'Base', quantity: 1, unit_price: 2400, amount: 2400 }], next_bill_date: '2027-03-01' }))
assert.equal(usesInviteAndPay(legacyFull), false)
assert.equal(inviteChargeText(legacyFull, seat), null, 'invite box promises nothing')
// legacy with an open paid seat: the server fills it for $0
const legacyOpen = readFirmBill(shell({ paid_seats: 4, add_user_free_seat: true, add_user_charge_now: 0 }))
assert.equal(usesInviteAndPay(legacyOpen), true)
assert.equal(inviteChargeText(legacyOpen, seat)!.headline, 'No charge')
assert.equal(inviteChargeText(legacyOpen, seat)!.pays, false)

// 3. Exact charge (switch ON): "Charged today: $X", never "up to".
const perUser = readFirmBill(shell({
  per_user: true, legacy_pricing: false, cycle: 'monthly', users: 4, paid_seats: 4, total: 150,
  lines: [{ label: 'Users 1–3', quantity: 3, unit_price: 40, amount: 120 }, { label: 'Additional users', quantity: 1, unit_price: 30, amount: 30 }],
  next_bill_date: '2027-01-10', next_bill_amount: 150, add_user_charge_now: 17.42,
}))
assert.equal(usesInviteAndPay(perUser), true)
const charge = inviteChargeText(perUser, { seatPrice: 30, seatPriceLabel: '$30/mo', trialEnd: null, formatDate: billDate })!
assert.equal(charge.headline, 'Charged today: $17.42')
assert.equal(charge.pays, true)
assert.ok(!/up to/i.test(charge.headline + charge.detail))
assert.ok(!charge.detail.includes('$180'), 'no made-up new total (server total may be net of a discount)')
const trial = readFirmBill({ ...shell(), per_user: true, total: 150, add_user_charge_now: 0 })
const trialText = inviteChargeText(trial, { ...seat, trialEnd: '2099-01-01T00:00:00Z' })!
assert.equal(trialText.headline, 'Nothing is charged today')
assert.equal(trialText.pays, false)

// 4. Removal note follows the server rule (per_user || moving now || users > 3).
assert.equal(removalLowersBill(legacyFull), false, 'legacy firm with 3 users: base covers them')
assert.ok(!/goes down/.test(removalNote(legacyFull, billDate)!))
assert.equal(removalLowersBill(readFirmBill(shell({ users: 5 }))), true, 'legacy with 5 users')
assert.equal(removalLowersBill(perUser), true)
assert.ok(removalNote(perUser, billDate)!.includes('January 10, 2027'))
const moving = readFirmBill(shell({ users: 2, next_bill_date: '2027-03-01', new_price_from: '2027-03-01', new_price_total: 80 }))
assert.equal(removalLowersBill(moving), true, 'moves to per-user at this renewal')
const movingLater = readFirmBill(shell({ users: 2, next_bill_date: '2027-03-01', new_price_from: '2028-03-01' }))
assert.equal(removalLowersBill(movingLater), false)
assert.equal(removalNote(null, billDate), null)
assert.equal(removedMessage(null, billDate), 'Team member removed successfully', 'server null = no promise')
assert.equal(removedMessage('2027-01-10', billDate), 'Team member removed. Your bill goes down on January 10, 2027, at your next renewal.')
assert.equal(removedMessage(42, billDate), 'Team member removed successfully')

// Discount (server: subtotal, discount {label, amount}, total NET).
const lines4 = [{ label: 'Users 1–3', quantity: 3, unit_price: 40, amount: 120 }, { label: 'Additional users', quantity: 1, unit_price: 30, amount: 30 }]
const discounted = readFirmBill(shell({ per_user: true, cycle: 'monthly', total: 120, subtotal: 150, discount: { label: 'Founding firm 20% off', amount: 30 }, lines: lines4 }))!
assert.deepEqual(billSummaryRows(discounted), [
  { label: 'Subtotal', amount: '$150', kind: 'subtotal' },
  { label: 'Founding firm 20% off', amount: '−$30', kind: 'discount' },
  { label: 'Total', amount: '$120', kind: 'total' },
])
const noDiscount = readFirmBill(shell({ per_user: true, total: 150, subtotal: 150, discount: null, lines: lines4 }))!
assert.deepEqual(billSummaryRows(noDiscount), [{ label: 'Total', amount: '$150', kind: 'total' }])
// older server: no subtotal / discount fields -> exactly as before (Total only)
const older = { ...shell({ total: 2400, lines: [{ label: 'Base', quantity: 1, unit_price: 2400, amount: 2400 }] }) } as Record<string, unknown>
delete older.subtotal; delete older.discount
const olderBill = readFirmBill(older)!
assert.equal(olderBill.subtotal, null)
assert.equal(olderBill.discount, null)
assert.deepEqual(billSummaryRows(olderBill), [{ label: 'Total', amount: '$2,400', kind: 'total' }])
// partial / bad discount fields never throw
assert.equal(readFirmBill(shell({ total: 100, discount: { label: null, amount: null } }))!.discount, null)
assert.equal(readFirmBill(shell({ total: 100, discount: { amount: 0 } }))!.discount, null)
assert.equal(readFirmBill(shell({ total: 100, discount: 'x' }))!.discount, null)
const noLabel = readFirmBill(shell({ total: 90, subtotal: null, discount: { amount: -10 } }))!
assert.deepEqual(billSummaryRows(noLabel).map(r => r.amount), ['$100', '−$10', '$90'], 'subtotal from net total + discount when missing')
assert.deepEqual(billSummaryRows(readFirmBill(shell({ total: null, discount: { label: 'X', amount: 5 } }))!).map(r => r.amount), ['—', '−$5', '—'])
// invite confirmation with a discount: only the exact charge, no list-price total
const discCharge = inviteChargeText(readFirmBill(shell({ per_user: true, cycle: 'monthly', total: 120, subtotal: 150, discount: { label: 'D', amount: 30 }, add_user_charge_now: 9.99, lines: lines4 })), { seatPrice: 30, seatPriceLabel: '$30/mo', trialEnd: null, formatDate: billDate })!
assert.equal(discCharge.headline, 'Charged today: $9.99')
assert.ok(!/\$150|\$180|plan is/.test(discCharge.detail))

// Wiring on the page.
const page = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('readFirmBill(data.pricing)'))
assert.ok(page.includes('billSummaryRows(billView)'), 'Subtotal / Discount / Total from the helper')
assert.ok(page.includes('{billView ? ('), 'bill view only with a real total')
assert.ok(page.includes('if (!inviteAndPay && teamMembers.length + 1 >= maxSeats)'), 'legacy seats flow kept')
assert.ok(page.includes('const legacyAddUsers = inviteAndPay ? null'), '+ Add users kept whenever the invite cannot buy')
assert.ok(page.includes('removedMessage(removed?.bill_drops_on, billDate)'))
assert.ok(!/\bbill\.(total|lines|next_bill|paid_seats)/.test(page), 'no raw server fields on the page')
console.log('PASS firm team bill')

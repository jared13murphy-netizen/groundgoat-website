// Team page with paid-but-unfilled users (round 3, 12/16): a new firm with 1
// active user + 4 reserved. The page shows exactly the server's lines, total,
// next bill and "1 user · 5 paid", never a figure of its own.
// Run: node src/lib/teamUnfilledUsers.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFirmBill, teamCountText, showsBill, billAddsUp, billLineText, billSummaryRows, nextBillText } from './firmTeamBill.ts'
import { billDate } from './billDate.ts'

const payload = {
  per_user: true, cycle: 'monthly', users: 1, paid_seats: 5,
  lines: [
    { label: 'Users 1–3', quantity: 3, unit_price: 40, amount: 120 },
    { label: 'Additional users', quantity: 2, unit_price: 30, amount: 60 },
  ],
  subtotal: 180, discount: null, total: 180,
  next_bill_date: '2027-01-16', next_bill_amount: 180,
}
const bill = readFirmBill(payload)
assert.ok(bill && showsBill(bill) && billAddsUp(bill), 'lines shown: they add up to the server total')
assert.equal(bill.users, 1)
assert.equal(bill.paidSeats, 5)
assert.deepEqual(bill.lines.map((l) => billLineText(l, 'mo')), ['Users 1–3: 3 × $40.00/mo', 'Additional users: 2 × $30.00/mo'])
assert.deepEqual(billSummaryRows(bill).map((r) => `${r.label} ${r.amount}`), ['Total $180.00'])
assert.equal(nextBillText(bill, billDate), 'Next bill $180.00 on January 16, 2027')

// The page prints those fields as they are (no sums, no counts of its own).
const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.equal(teamCountText(bill), '1 user', 'per-user firm: never "· N paid"')
assert.ok(team.includes('{teamCountText(billView)} · billed'))
assert.ok(team.includes('{money(line.amount, { cents: true })}/{cycleShort(billView.cycle)}'))
assert.ok(team.includes('billSummaryRows(billView).map') && team.includes('nextBillText(billView, billDate)'))
assert.ok(!/firmTotal\(|firmLines\(|firmRateHint\(/.test(team), 'Team page never prices users itself')
console.log('PASS team page: paid-but-unfilled users')

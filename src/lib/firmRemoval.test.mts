// Removing team members under the 2-user minimum, in a trial and on a paid
// period (round 5, 12/16): 4->3, 3->2, 2->1 with Team / DELETE API payloads.
// Run: node src/lib/firmRemoval.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFirmBill, removalNote, removedMessage, removalKeepsMinimum } from './firmTeamBill.ts'
import { billDate } from './billDate.ts'

const TOTAL: Record<number, number> = { 1: 80, 2: 80, 3: 120, 4: 150 }
const team = (users: number) => readFirmBill({
  per_user: true, cycle: 'monthly', users, paid_seats: Math.max(users, 2), billed_users: Math.max(users, 2),
  minimum_applied: users < 2, minimum_users: 2, lines: [], total: TOTAL[users],
  next_bill_date: '2027-01-16', next_bill_amount: TOTAL[users],
})!
// DELETE /api/firms/team/{id} answer: the bill after the removal, from the server.
const deleted = (after: number) => ({ bill_drops_on: '2027-01-16', next_bill: { amount: TOTAL[after], date: '2027-01-16' } })
const msg = (from: number, trialing: boolean) => {
  const b = team(from)
  const d = deleted(from - 1)
  return removedMessage(d.bill_drops_on, billDate, d.next_bill, { trialing, keptMinimum: removalKeepsMinimum(b) ? b.minUsers : null })
}

// Paid period
assert.equal(removalNote(team(4), billDate), 'Your bill goes down at your next renewal on January 16, 2027. Nothing is refunded for the time already paid.')
assert.equal(msg(4, false), 'Team member removed. Your bill goes down on January 16, 2027, at your next renewal. Your next bill: $120.00 on January 16, 2027.')
assert.equal(removalNote(team(3), billDate), 'Your bill goes down at your next renewal on January 16, 2027. Nothing is refunded for the time already paid.')
assert.equal(msg(3, false), 'Team member removed. Your bill goes down on January 16, 2027, at your next renewal. Your next bill: $80.00 on January 16, 2027.')
assert.equal(removalNote(team(2), billDate), 'Your bill stays at the 2-user minimum: $80.00/mo.')
assert.equal(msg(2, false), 'Team member removed. Your bill stays at the 2-user minimum. Your next bill: $80.00 on January 16, 2027.')

// Free trial: never "refunded" / "already paid"
for (const n of [4, 3, 2]) {
  const note = removalNote(team(n), billDate, { trialing: true })!
  assert.ok(!/refund|already paid/i.test(note), note)
  assert.ok(note.includes('Nothing has been charged yet') && note.includes('January 16, 2027'), note)
  assert.ok(!/refund|already paid|goes down/i.test(msg(n, true)), msg(n, true))
}
assert.equal(removalNote(team(4), billDate, { trialing: true }), 'Nothing has been charged yet: you are in your 30 days free. Your first bill is on January 16, 2027, and it will only include the users left.')
assert.equal(msg(4, true), 'Team member removed. Nothing has been charged yet. Your first bill: $120.00 on January 16, 2027.')
assert.equal(msg(3, true), 'Team member removed. Nothing has been charged yet. Your first bill: $80.00 on January 16, 2027.')
assert.equal(removalNote(team(2), billDate, { trialing: true }), 'Your bill stays at the 2-user minimum: $80.00/mo. Nothing has been charged yet: you are in your 30 days free. Your first bill is on January 16, 2027.')
assert.equal(msg(2, true), 'Team member removed. Your bill stays at the 2-user minimum. Nothing has been charged yet. Your first bill: $80.00 on January 16, 2027.')

// Page wiring: trial from the Team API, named remove buttons, solid Cancel
const page = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes("setTrialing(data?.subscription_status === 'trialing')"))
assert.ok(page.includes('removalNote(bill, billDate, { trialing, trialCancelled })'))
for (const n of [2, 4]) {
  // cancelled free trial: never a first bill, never a bill figure
  for (const s of [removalNote(team(n), billDate, { trialing: true, trialCancelled: true })!, removedMessage('2027-01-16', billDate, { amount: 80, date: '2027-01-16' }, { trialing: true, trialCancelled: true, keptMinimum: n === 2 ? 2 : null })]) {
    assert.ok(s.endsWith('Your plan is cancelled, so nothing will be charged.') && !/first bill|\$/i.test(s), s)
  }
}
assert.ok(page.includes('aria-label={`Remove ${member.first_name} ${member.last_name}`}'))
assert.ok(page.includes('aria-label={`Change the email address for ${member.first_name} ${member.last_name}`}'))
const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(signup.includes('You pay for each user (at least ${firmPricing.minUsers})'))
console.log('PASS firm removal wording')

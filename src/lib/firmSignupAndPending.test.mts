// paid_users at firm sign-up + the pending-payment member row.
// Run: node src/lib/firmSignupAndPending.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { firmPaidUsers, firmTotal, firmLines, type FirmPerUser } from './planSwitch.ts'
import { inviteStatus, memberStatusChip, inviteResultMessage } from './firmTeamBill.ts'

// ── paid_users = admin + team members + extra seats ──────────────────────
assert.equal(firmPaidUsers(0, 0), 1, 'the admin alone')
assert.equal(firmPaidUsers(2, 0), 3)
assert.equal(firmPaidUsers(2, 3), 6)
assert.equal(firmPaidUsers(24, 0), 25, 'no cap')
assert.equal(firmPaidUsers(-1, NaN), 1, 'never below the admin')
assert.equal(firmPaidUsers(1.7, 0), 2)
const firm: FirmPerUser = { perUser: true, firstUsers: 3, trialDays: 30, monthly: { first: 40, additional: 30 }, annual: { first: 480, additional: 360 } }
for (const [team, extra] of [[0, 0], [2, 0], [2, 2], [5, 4]]) {
  const n = firmPaidUsers(team, extra)
  for (const cycle of ['monthly', 'annual'] as const) {
    const lines = firmLines(n, cycle, firm)
    assert.equal(lines.reduce((s, l) => s + l.quantity, 0), n, 'summary lists exactly paid_users')
    assert.equal(lines.reduce((s, l) => s + l.amount, 0), firmTotal(n, cycle, firm), 'summary total = price for paid_users')
  }
}
assert.equal(firmTotal(firmPaidUsers(2, 2), 'annual', firm), 3 * 480 + 2 * 360)

const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(signup.includes('const firmUsers = firmPaidUsers(teamMembers.length, additionalSeats)'))
assert.ok(signup.includes('...(firmPerUser ? { paid_users: firmUsers } : {})'), 'paid_users only with per-user pricing')
assert.ok(signup.includes('additional_seats: additionalSeats,'), 'legacy field still sent')
assert.ok(signup.includes('firmLines(firmUsers, billingCycle, firmPricing)'), 'summary prices paid_users')
assert.ok(signup.includes('if (firmPerUser) return formatPrice(firmTotal(firmUsers, billingCycle, firmPricing))'))

// ── invite_status ────────────────────────────────────────────────────────
assert.equal(inviteStatus(undefined), 'added', 'older server')
assert.equal(inviteStatus('added'), 'added')
assert.equal(inviteStatus('pending_payment'), 'pending_payment')
assert.equal(inviteStatus('weird'), 'added')
const now = new Date('2026-12-15T12:00:00Z')
assert.equal(memberStatusChip({ invite_status: 'pending_payment', has_signed_in: false }, now), 'Waiting for payment to clear')
assert.equal(memberStatusChip({ has_signed_in: false, invite_expires_at: '2026-12-20T00:00:00Z' }, now), 'Has not signed up yet')
assert.equal(memberStatusChip({ has_signed_in: false, invite_expires_at: '2026-12-01T00:00:00Z' }, now), 'Invitation expired')
assert.equal(memberStatusChip({ has_signed_in: true }, now), null)
assert.equal(memberStatusChip({}, now), null)

const pending = inviteResultMessage('Ann', { invite_status: 'pending_payment', charged_now: 0 })
assert.ok(pending.startsWith('Ann will be added when your bank payment clears'))
assert.ok(!/nothing was charged/i.test(pending), 'never "nothing was charged" while a debit is pending')
assert.ok(inviteResultMessage('Ann', { invite_status: 'pending_payment', charged_now: 17.5 }).includes('$17.50'))
assert.equal(inviteResultMessage('Ann', { charged_now: 0 }), 'Added Ann. Nothing was charged today.')
assert.equal(inviteResultMessage('Ann', { charged_now: 12 }), 'Added Ann. $12 was charged to your card today.')
assert.equal(inviteResultMessage('Ann', {}), 'Successfully added Ann to your team!')
assert.equal(inviteResultMessage('Ann', null), 'Successfully added Ann to your team!')

const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(team.includes('inviteResultMessage(inviteForm.firstName, added)'))
assert.ok(team.includes('memberStatusChip(member)'))
assert.ok(team.includes("inviteStatus(member.invite_status) !== 'pending_payment'"), 'no resend while pending')
console.log('PASS firm sign-up paid_users + pending row')

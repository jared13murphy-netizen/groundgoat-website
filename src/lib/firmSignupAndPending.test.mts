// paid_users at firm sign-up + what the Team page says after an invite.
// Run: node src/lib/firmSignupAndPending.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { firmPaidUsers, firmTotal, firmLines, type FirmPerUser } from './planSwitch.ts'
import { memberStatusChip, inviteResultMessage } from './firmTeamBill.ts'

// ── paid_users = admin + team members + extra seats ──────────────────────
assert.equal(firmPaidUsers(0, 0), 1, 'the admin alone')
assert.equal(firmPaidUsers(2, 0), 3)
assert.equal(firmPaidUsers(2, 3), 6)
assert.equal(firmPaidUsers(24, 0), 25, 'no cap')
assert.equal(firmPaidUsers(-1, NaN), 1, 'never below the admin')
assert.equal(firmPaidUsers(1.7, 0), 2)
const firm: FirmPerUser = { perUser: true, firstUsers: 3, minUsers: 2, trialDays: 30, monthly: { first: 40, additional: 30 }, annual: { first: 480, additional: 360 } }
for (const [team, extra] of [[0, 0], [2, 0], [2, 2], [5, 4]]) {
  const n = firmPaidUsers(team, extra)
  for (const cycle of ['monthly', 'annual'] as const) {
    const lines = firmLines(n, cycle, firm)
    assert.equal(lines.reduce((s, l) => s + l.quantity, 0), Math.max(n, 2), 'summary lists paid_users (2-user minimum)')
    assert.equal(lines.reduce((s, l) => s + l.amount, 0), firmTotal(n, cycle, firm), 'summary total = price for paid_users')
  }
}
assert.equal(firmTotal(firmPaidUsers(2, 2), 'annual', firm), 3 * 480 + 2 * 360)

const signup = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(signup.includes('const firmUsers = firmPaidUsers(teamMembers.length, firmPerUser ? 0 : additionalSeats)'))
assert.ok(signup.includes('...(firmPerUser ? { paid_users: firmUsers } : {})'), 'paid_users only with per-user pricing')
assert.ok(signup.includes('additional_seats: firmPerUser ? 0 : additionalSeats,'), 'legacy field still sent (0 per user)')
assert.ok(signup.includes('firmLines(firmUsers, billingCycle, firmPricing)'), 'summary prices paid_users')
assert.ok(signup.includes('if (firmPerUser) return formatPrice(firmTotal(firmUsers, billingCycle, firmPricing), { cents: true })'))

// ── After an invite: shapes exactly as backend firm_routes returns them ──
const now = new Date('2026-12-15T12:00:00Z')
assert.equal(memberStatusChip({ has_signed_in: false, invite_expires_at: '2026-12-20T00:00:00Z' }, now), 'Has not signed up yet')
assert.equal(memberStatusChip({ has_signed_in: false, invite_expires_at: '2026-12-01T00:00:00Z' }, now), 'Invitation expired')
assert.equal(memberStatusChip({ has_signed_in: true }, now), null)
assert.equal(memberStatusChip({}, now), null)

// Bank debit still processing: added at once, invite_status "added".
const processing = inviteResultMessage('Ann', { id: 'u1', invite_status: 'added', charged_now: 120.0, payment_processing: true, paid_seats: 5 })
assert.equal(processing, 'Added Ann. Your bank payment of $120.00 is processing.')
assert.ok(!/was charged/i.test(processing), 'never "was charged" while a debit is processing')
assert.equal(inviteResultMessage('Ann', { invite_status: 'added', charged_now: 0, payment_processing: true }), 'Added Ann. Your bank payment is processing.')
// Card / trial / open seat: as before.
assert.equal(inviteResultMessage('Ann', { invite_status: 'added', charged_now: 12, payment_processing: false }), 'Added Ann. $12.00 was charged to your card today.')
assert.equal(inviteResultMessage('Ann', { invite_status: 'added', charged_now: 0.0, payment_processing: false }), 'Added Ann. Nothing was charged today.')
assert.equal(inviteResultMessage('Ann', { charged_now: 17.5 }), 'Added Ann. $17.50 was charged to your card today.', 'older server: no payment_processing')
assert.equal(inviteResultMessage('Ann', {}), 'Successfully added Ann to your team!')
assert.equal(inviteResultMessage('Ann', null), 'Successfully added Ann to your team!')

const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(team.includes('inviteResultMessage(inviteForm.firstName, added)'))
assert.ok(team.includes('memberStatusChip(member)'))
// upgrade-seats: the server's own message (it says "processing" for a bank debit).
assert.ok(team.includes("setSuccess(data.message || `Added ${seats} user${seats === 1 ? '' : 's'}.`)"))
// The server always sends pending_invites / failed_invites as []: nothing rendered for them.
assert.ok(!team.includes('pending_invites') && !team.includes('failed_invites') && !team.includes('pending_payment'))
console.log('PASS firm sign-up paid_users + invite results')

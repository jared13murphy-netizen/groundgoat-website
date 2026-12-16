// paid_users at firm sign-up + the pending-payment member row.
// Run: node src/lib/firmSignupAndPending.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { firmPaidUsers, firmTotal, firmLines, type FirmPerUser } from './planSwitch.ts'
import { inviteStatus, memberStatusChip, inviteResultMessage, readPendingInvites, readFailedInvites, failedInviteLine } from './firmTeamBill.ts'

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

// Shapes exactly as backend firm_routes.invite_firm_member returns them.
const firstPending = inviteResultMessage('Ann', { id: null, pending_invite_id: 'p1', invite_status: 'pending_payment', charged_now: 0.0, charge_pending: 120.0 })
assert.ok(firstPending.startsWith('Ann will be added when your bank payment of $120 clears'))
const reInvite = inviteResultMessage('Ann', { id: null, pending_invite_id: 'p1', invite_status: 'pending_payment', charged_now: 0.0, charge_pending: 0.0, message: 'Ann is already invited...' })
assert.ok(reInvite.includes('already waiting for payment to clear'), 're-invite of a pending email')
assert.ok(/Nothing more was charged/.test(reInvite) && !/\$\d/.test(reInvite), 'no charge figure on a re-invite')
assert.ok(inviteResultMessage('Ann', { invite_status: 'pending_payment', pending_invite_id: 'p1' }).includes('already waiting'), 'no amounts at all + existing invite id')

// GET /api/firms/team pending_invites / failed_invites (backend field names).
const teamBody = {
  members: [],
  pending_invites: [
    { id: 'a', email: 'bo@x.com', first_name: 'Bo', last_name: 'Lee', invite_status: 'pending_payment', created_at: '2026-12-15T10:00:00Z' },
    { id: 'b', email: null }, 'junk', null,
  ],
  failed_invites: [
    { id: 'f', email: 'cy@x.com', first_name: null, last_name: null, invite_status: 'failed',
      message: 'cy@x.com could not be added: that email now belongs to another Ground Goat account.', resolved_at: '2026-12-15T11:00:00Z' },
    { id: 'g', email: 'dee@x.com', message: null },
  ],
}
assert.deepEqual(readPendingInvites(teamBody), [{ id: 'a', email: 'bo@x.com', name: 'Bo Lee', message: null, date: '2026-12-15T10:00:00Z' }])
const failed = readFailedInvites(teamBody)
assert.equal(failed.length, 2)
assert.equal(failedInviteLine(failed[0]), 'Could not add cy@x.com — cy@x.com could not be added: that email now belongs to another Ground Goat account.')
assert.equal(failedInviteLine(failed[1]), 'Could not add dee@x.com.')
for (const older of [{}, { members: [] }, null, undefined, { pending_invites: null, failed_invites: 'x' }]) {
  assert.deepEqual(readPendingInvites(older), [], 'older server: nothing')
  assert.deepEqual(readFailedInvites(older), [])
}

const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(team.includes('setPendingInvites(readPendingInvites(data))') && team.includes('setFailedInvites(readFailedInvites(data))'))
assert.ok(team.includes('{failedInviteLine(f)}') && team.indexOf('pending-invite') < team.indexOf('failed-invites'), 'failed list under the pending rows')
assert.ok(team.includes('inviteResultMessage(inviteForm.firstName, added)'))
assert.ok(team.includes('memberStatusChip(member)'))
assert.ok(team.includes("inviteStatus(member.invite_status) !== 'pending_payment'"), 'no resend while pending')
console.log('PASS firm sign-up paid_users + pending row')

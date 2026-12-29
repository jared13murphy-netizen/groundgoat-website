// Admin > Activity: every action the audit log holds reads correctly.
// Run: node src/lib/auditAction.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { auditActionLabel, auditSummary, privacyAskedFor, privacySentence } from './auditAction.ts'

assert.deepEqual(['I', 'U', 'D', 'V', 'X'].map(auditActionLabel), ['Created', 'Updated', 'Deleted', 'Viewed', 'Other'])

// Every (operation, table, note) the backend's user_interest.py writes.
const E = 'user_interest_events', O = 'user_interest_opt_outs', G = 'goat_search_log'
const WRITES: [string, string, string, string][] = [
  ['V', E, 'viewed the activity of 0 people: {"days": 90}', 'Viewed the activity of 0 people'],
  ['V', E, 'viewed the activity of 1 people: {"days": 90}', 'Viewed the activity of 1 person'],
  ['V', E, 'viewed the activity of 1000 people: {"days": 90, "action": "open"}', 'Viewed the activity of 1,000 people'],
  ['V', E, 'looked up for a privacy request', 'Looked up this person for a privacy request'],
  ['D', O, 'activity tracking turned on', 'Turned activity tracking on for this person'],
  ['I', O, 'activity tracking turned off', 'Turned activity tracking off for this person'],
  ['D', E, "1 activity records and 1 hourly feature counts deleted at the person's request", "Deleted 1 activity record and 1 hourly feature count at the person's request"],
  ['D', E, "1234 activity records and 0 hourly feature counts deleted at the person's request", "Deleted 1,234 activity records and 0 hourly feature counts at the person's request"],
  ['D', G, "1 Goat Search questions and answers deleted at the person's request", "Deleted 1 Goat Search question and its answer at the person's request"],
  ['D', G, "3 Goat Search questions and answers deleted at the person's request", "Deleted 3 Goat Search questions and their answers at the person's request"],
  ['V', E, "copy of the person's data made: 1 activity records, 1 Goat Search questions", "Made a copy of the person's data, with 1 activity record and 1 Goat Search question"],
  ['V', E, "copy of the person's data made: 20 activity records, 0 Goat Search questions", "Made a copy of the person's data, with 20 activity records and 0 Goat Search questions"],
]
for (const [operation, table_name, note, says] of WRITES) {
  assert.equal(privacySentence({ operation, table_name, note, source: 'admin privacy request' }), says)
}
assert.equal(privacySentence({ operation: 'D', table_name: O, note: 'something new: {"a": 1}', source: 'admin privacy request' }), 'Something new')

assert.equal(privacyAskedFor({ operation: 'V', table_name: E, note: WRITES[2][2], source: 'admin privacy request' }), 'days 90, action open')
assert.equal(privacyAskedFor({ operation: 'V', table_name: E, note: WRITES[3][2], source: 'admin privacy request' }), null)

// Every other row reads as before, note or not.
assert.equal(privacySentence({ operation: 'D', table_name: 'tracts', source: 'api', note: 'x' }), null)
assert.equal(privacySentence({ operation: 'V', table_name: E, source: 'admin privacy request' }), null)
assert.equal(auditSummary({ operation: 'V', table_name: E }), E)
assert.equal(auditSummary({ operation: 'D', table_name: 'tracts' }), 'deleted from tracts')
assert.equal(auditSummary({ operation: 'I', table_name: 'tracts' }), 'created in tracts')
assert.equal(auditSummary({ operation: 'U', table_name: 'tracts', changed_columns: ['a'] }), 'tracts.a')
assert.equal(auditSummary({ operation: 'U', table_name: 'tracts', changed_columns: ['a', 'b', 'c', 'd'] }), 'tracts · a, b, c +1 more')

const page = readFileSync(new URL('../app/admin/activity/page.tsx', import.meta.url), 'utf8')
for (const at of ['· {privacySentence(r)}</span>', '{privacySentence(r) || auditActionLabel(r.operation)}', '{privacySentence(s) || auditSummary(s)}']) assert.ok(page.includes(at), at)
assert.ok(page.includes('<option value="V">Viewed</option>'))
// Staff only: nothing is drawn or asked for until the account is known to be an admin.
assert.ok(page.includes("me.account_type !== 'groundgoat_admin') { router.push('/account'); return }"))
assert.ok(page.includes('allowed ? <AdminActivityPageInner /> : LOADING'))
console.log('auditAction ok')

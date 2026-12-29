// Admin > Activity: every action the audit log holds reads as a word.
// Run: node src/lib/auditAction.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { auditActionLabel, auditSummary } from './auditAction.ts'

assert.deepEqual(['I', 'U', 'D', 'V', 'X'].map(auditActionLabel), ['Created', 'Updated', 'Deleted', 'Viewed', 'Other'])

const row = { table_name: 'user_interest_events', changed_columns: [], source: 'admin privacy request' }
assert.equal(auditSummary({ ...row, operation: 'V', note: 'viewed the privacy settings of this account' }), 'the privacy settings of this account')
assert.equal(auditSummary({ ...row, operation: 'V', note: 'viewed the activity of 12 people: {"days": 90, "action": "open"}' }), 'the activity of 12 people')
assert.equal(auditSummary({ ...row, operation: 'V', note: null }), 'user_interest_events')
assert.equal(auditSummary({ ...row, operation: 'D', note: "5 activity records deleted at the person's request" }), "5 activity records deleted at the person's request")
// Every other row reads as before, note or not.
assert.equal(auditSummary({ operation: 'D', table_name: 'tracts', source: 'api', note: 'x' }), 'deleted from tracts')
assert.equal(auditSummary({ operation: 'I', table_name: 'tracts' }), 'created in tracts')
assert.equal(auditSummary({ operation: 'U', table_name: 'tracts', changed_columns: ['a'] }), 'tracts.a')
assert.equal(auditSummary({ operation: 'U', table_name: 'tracts', changed_columns: ['a', 'b', 'c', 'd'] }), 'tracts · a, b, c +1 more')

const page = readFileSync(new URL('../app/admin/activity/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('auditActionLabel(r.operation)') && page.includes('auditSummary(r)'))
console.log('auditAction ok')
